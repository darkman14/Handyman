using System.Reflection;
using System.Text.RegularExpressions;
using Handyman.Api.Cqrs;
using Handyman.Api.Data;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace Handyman.Api.Tests.Cqrs;

/// <summary>The CQRS architecture rules as plain reflection over a set of types, so the same rules can run on
/// the real API assembly and on synthetic types that must break them. Each rule returns violation messages.</summary>
public static class ArchitectureRules
{
    private const BindingFlags AllInstance =
        BindingFlags.Instance | BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.DeclaredOnly;

    private static IEnumerable<Type> Concrete(IEnumerable<Type> types) =>
        types.Where(t => t is { IsAbstract: false, IsInterface: false, IsGenericTypeDefinition: false });

    private static IEnumerable<Type> Implemented(Type type, Type openInterface) =>
        type.GetInterfaces().Where(i => i.IsGenericType && i.GetGenericTypeDefinition() == openInterface);

    public static IReadOnlyList<Type> CommandTypes(IEnumerable<Type> types) =>
        Concrete(types).Where(t => Implemented(t, typeof(ICommand<>)).Any()).ToList();

    public static IReadOnlyList<Type> QueryTypes(IEnumerable<Type> types) =>
        Concrete(types).Where(t => Implemented(t, typeof(IQuery<>)).Any()).ToList();

    /// <summary>Concrete handler classes (internal ones included, decorators and other open generics excluded).</summary>
    public static IReadOnlyList<Type> HandlerClasses(IEnumerable<Type> types) =>
        Concrete(types).Where(t => Implemented(t, typeof(ICommandHandler<,>)).Any()
                                   || Implemented(t, typeof(IQueryHandler<,>)).Any()).ToList();

    /// <summary>Every command and query type has exactly one handler, counted per handler interface
    /// (a class implementing two handler interfaces counts once for each of its commands).</summary>
    public static List<string> HandlerCountViolations(IEnumerable<Type> types)
    {
        var all = types.ToList();
        var handlers = HandlerClasses(all);
        var violations = new List<string>();

        void Check(IEnumerable<Type> requests, Type requestInterface, Type handlerInterface)
        {
            foreach (var request in requests)
            foreach (var result in Implemented(request, requestInterface).Select(i => i.GetGenericArguments()[0]))
            {
                var closed = handlerInterface.MakeGenericType(request, result);
                var found = handlers.Where(h => closed.IsAssignableFrom(h)).ToList();
                if (found.Count == 0)
                    violations.Add($"{request.FullName} has no handler");
                else if (found.Count > 1)
                    violations.Add($"{request.FullName} has {found.Count} handlers: {string.Join(", ", found.Select(f => f.FullName))}");
            }
        }

        Check(CommandTypes(all), typeof(ICommand<>), typeof(ICommandHandler<,>));
        Check(QueryTypes(all), typeof(IQuery<>), typeof(IQueryHandler<,>));
        return violations;
    }

    /// <summary>A command handler must not touch ReadDbContext; a query handler must not touch AppDbContext
    /// (constructor parameters and instance fields, also inside generic arguments such as Func or IDbContextFactory).
    /// A handler also must not take IServiceProvider or a plain DbContext (they hide which context is used), and the
    /// rule follows the constructor dependencies of concrete classes from the API assembly (helper services).</summary>
    public static List<string> ContextViolations(IEnumerable<Type> types)
    {
        var violations = new List<string>();
        foreach (var handler in HandlerClasses(types))
        {
            var isCommand = Implemented(handler, typeof(ICommandHandler<,>)).Any();
            var isQuery = Implemented(handler, typeof(IQueryHandler<,>)).Any();
            var all = AllDependencies(handler).ToList();

            if (isCommand && all.Any(d => Mentions(d, typeof(ReadDbContext))))
                violations.Add($"command handler {handler.FullName} depends on ReadDbContext");
            if (isQuery && all.Any(d => Mentions(d, typeof(AppDbContext))))
                violations.Add($"query handler {handler.FullName} depends on AppDbContext");
            if (all.Any(HidesContext))
                violations.Add($"handler {handler.FullName} (or a helper it follows) takes IServiceProvider, IServiceScopeFactory or a context other than AppDbContext/ReadDbContext; ask for AppDbContext (commands) or ReadDbContext (queries)");
        }
        return violations;
    }

    /// <summary>A way to get a context without naming it: a service provider, a scope factory, a plain DbContext or a DbContext subclass.</summary>
    private static bool HidesContext(Type dependency) => Flatten(dependency).Any(t =>
        t == typeof(IServiceScopeFactory)
        || typeof(IServiceProvider).IsAssignableFrom(t)
        || (typeof(DbContext).IsAssignableFrom(t) && t != typeof(AppDbContext) && t != typeof(ReadDbContext)));

    /// <summary>The handler's own dependencies plus, recursively, those of API-assembly classes it depends on.</summary>
    private static IEnumerable<Type> AllDependencies(Type handler)
    {
        var seen = new HashSet<Type> { handler };
        var queue = new Queue<Type>([handler]);
        while (queue.Count > 0)
        foreach (var dep in Dependencies(queue.Dequeue()))
        {
            yield return dep;
            foreach (var inner in Flatten(dep))
            {
                if (!(inner.Assembly == typeof(AppDbContext).Assembly || inner.Assembly == handler.Assembly)) continue;
                if (inner is { IsClass: true, IsAbstract: false })
                {
                    if (inner != typeof(AppDbContext) && inner != typeof(ReadDbContext) && seen.Add(inner)) queue.Enqueue(inner);
                }
                else if (inner.IsInterface && !inner.IsGenericTypeDefinition)
                {
                    // An interface hides its implementations: follow every concrete class that implements it.
                    foreach (var impl in Implementations(inner, handler.Assembly))
                        if (seen.Add(impl)) queue.Enqueue(impl);
                }
            }
        }
    }

    private static IEnumerable<Type> Implementations(Type contract, Assembly handlerAssembly) =>
        new[] { typeof(AppDbContext).Assembly, handlerAssembly }.Distinct()
            .SelectMany(a => a.GetTypes())
            .Where(t => t is { IsClass: true, IsAbstract: false, IsGenericTypeDefinition: false } && contract.IsAssignableFrom(t));

    private static IEnumerable<Type> Flatten(Type type)
    {
        yield return type;
        if (type.HasElementType)
            foreach (var t in Flatten(type.GetElementType()!)) yield return t;
        if (type.IsGenericType)
            foreach (var a in type.GetGenericArguments())
            foreach (var t in Flatten(a)) yield return t;
    }

    private static IEnumerable<Type> Dependencies(Type handler)
    {
        for (var t = handler; t is not null && t != typeof(object); t = t.BaseType)
        {
            foreach (var ctor in t.GetConstructors(AllInstance))
            foreach (var p in ctor.GetParameters())
                yield return p.ParameterType;
            foreach (var f in t.GetFields(AllInstance))
                yield return f.FieldType;
        }
    }

    private static bool Mentions(Type type, Type target)
    {
        if (type == target) return true;
        if (type.HasElementType && Mentions(type.GetElementType()!, target)) return true;
        return type.IsGenericType && type.GetGenericArguments().Any(a => Mentions(a, target));
    }

    // ---- no hand-made contexts (US-0015 limit 1) ----

    private static readonly Regex HandMade = new(@"\bnew\s+(AppDbContext|ReadDbContext)\s*\(", RegexOptions.Compiled);

    /// <summary>Source files (path -> text) that construct a database context themselves instead of getting it from DI.</summary>
    public static List<string> HandMadeContextViolations(IEnumerable<KeyValuePair<string, string>> sources)
    {
        var violations = new List<string>();
        foreach (var (path, text) in sources)
        {
            var lines = text.Split('\n');
            for (var i = 0; i < lines.Length; i++)
            {
                if (lines[i].TrimStart().StartsWith("//")) continue;
                if (HandMade.IsMatch(lines[i])) violations.Add($"{path}:{i + 1} constructs a database context directly");
            }
        }
        return violations;
    }
}
