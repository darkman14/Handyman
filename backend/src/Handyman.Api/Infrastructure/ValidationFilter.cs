using System.ComponentModel.DataAnnotations;
using System.Reflection;
using System.Text.Json;

namespace Handyman.Api.Infrastructure;

/// <summary>
/// Endpoint-level validation with data annotations, so handlers only ever see valid input.
/// Checks the properties of body/complex arguments and the attributes on the handler's own parameters
/// (e.g. <c>[Range(1, 50)] int page</c>). Failure: 400 problem details, code <c>validation_failed</c>,
/// <c>errors</c> = { field: [messages] }. Nested objects and collections of objects are walked (keys like <c>inner.stars</c>); a default [RegularExpression] message is replaced so the pattern is not echoed.
/// Added once to the <c>/api</c> group in Program.cs. Reflection (not the .NET 10 source-generated AddValidation) on purpose:
/// it does not depend on which assembly the request type lives in.
/// </summary>
public sealed class ValidationFilter : IEndpointFilter
{
    public async ValueTask<object?> InvokeAsync(EndpointFilterInvocationContext context, EndpointFilterDelegate next)
    {
        var errors = new Dictionary<string, List<string>>();
        var parameters = context.HttpContext.GetEndpoint()?.Metadata.GetMetadata<MethodInfo>()?.GetParameters() ?? [];

        for (var i = 0; i < context.Arguments.Count; i++)
        {
            var argument = context.Arguments[i];
            if (argument is null) continue;
            var parameter = i < parameters.Length ? parameters[i] : null;

            if (parameter is not null)
                ValidateParameter(parameter, argument, errors);
            if (IsRequestObject(argument))
                ValidateObject(argument, errors);
            else if (argument is System.Collections.IEnumerable and not string)
                Walk(argument, "", errors); // list or dictionary as the whole body
        }

        if (errors.Count == 0)
            return await next(context);

        var problem = ApiExceptionHandler.ProblemFor(StatusCodes.Status400BadRequest, ApiExceptionHandler.ValidationFailed,
            "Validation failed", "One or more fields are invalid.");
        problem.Extensions["errors"] = errors.ToDictionary(e => e.Key, e => e.Value.ToArray());
        return Results.Json(problem, statusCode: StatusCodes.Status400BadRequest, contentType: "application/problem+json");
    }

    private static bool IsRequestObject(object argument)
    {
        var type = argument.GetType();
        return type.IsClass && type != typeof(string)
            && !typeof(HttpContext).IsAssignableFrom(type)
            && !type.Namespace!.StartsWith("System", StringComparison.Ordinal)
            && !type.Namespace.StartsWith("Microsoft", StringComparison.Ordinal)
            && !type.Namespace.StartsWith("Handyman.Api.Data", StringComparison.Ordinal);
    }

    private static void ValidateParameter(ParameterInfo parameter, object value, Dictionary<string, List<string>> errors)
    {
        var attributes = parameter.GetCustomAttributes<ValidationAttribute>().ToList();
        if (attributes.Count == 0) return;
        var name = parameter.Name ?? "value";
        var results = new List<ValidationResult>();
        Validator.TryValidateValue(value, new ValidationContext(value) { MemberName = name, DisplayName = name }, results, attributes);
        foreach (var result in results)
            Add(errors, name, result.ErrorMessage);
    }

    private const int MaxDepth = 8;

    /// <summary>Validates the object and, recursively, nested objects and collections of objects (keys like <c>inner.stars</c>, <c>items[0].stars</c>).</summary>
    private static void ValidateObject(object value, Dictionary<string, List<string>> errors, string prefix = "", HashSet<object>? seen = null, int depth = 0)
    {
        seen ??= new HashSet<object>(ReferenceEqualityComparer.Instance);
        if (depth > MaxDepth)
        {
            // Safer than silently skipping: payloads nested beyond the limit are rejected.
            Add(errors, prefix.TrimEnd('.'), "Nested too deeply.");
            return;
        }
        if (!seen.Add(value)) return;

        var results = new List<ValidationResult>();
        Validator.TryValidateObject(value, new ValidationContext(value), results, validateAllProperties: true);
        foreach (var result in results)
        {
            var members = result.MemberNames.Any() ? result.MemberNames : [""];
            foreach (var member in members)
            {
                var key = member.Length == 0 ? prefix.TrimEnd('.') : prefix + JsonNamingPolicy.CamelCase.ConvertName(member);
                Add(errors, key, SafeMessage(value.GetType(), member, result.ErrorMessage));
            }
        }

        foreach (var property in value.GetType().GetProperties(BindingFlags.Public | BindingFlags.Instance))
        {
            if (property.GetIndexParameters().Length > 0 || !property.CanRead) continue;
            var child = property.GetValue(value);
            if (child is null) continue;
            Walk(child, prefix + JsonNamingPolicy.CamelCase.ConvertName(property.Name), errors, seen, depth + 1);
        }
    }

    /// <summary>Walks a value: request objects, dictionary values (<c>map[key]</c>) and lists, including lists of lists (<c>items[0][1]</c>).</summary>
    private static void Walk(object value, string path, Dictionary<string, List<string>> errors, HashSet<object>? seen = null, int depth = 0)
    {
        if (value is string) return;
        seen ??= new HashSet<object>(ReferenceEqualityComparer.Instance);
        if (value is System.Collections.IDictionary dictionary)
        {
            if (depth > MaxDepth) { Add(errors, path, "Nested too deeply."); return; }
            foreach (System.Collections.DictionaryEntry entry in dictionary)
                if (entry.Value is not null)
                    Walk(entry.Value, $"{path}[{entry.Key}]", errors, seen, depth + 1);
        }
        else if (value is System.Collections.IEnumerable items)
        {
            if (depth > MaxDepth) { Add(errors, path, "Nested too deeply."); return; }
            var index = 0;
            foreach (var item in items)
            {
                if (item is not null)
                    Walk(item, $"{path}[{index}]", errors, seen, depth + 1);
                index++;
            }
        }
        else if (IsRequestObject(value))
            ValidateObject(value, errors, path.Length == 0 ? "" : path + ".", seen, depth);
    }

    /// <summary>The default [RegularExpression] message contains the pattern; never send server-side patterns to the client.</summary>
    private static string? SafeMessage(Type type, string member, string? message)
    {
        var attribute = type.GetProperty(member)?.GetCustomAttribute<RegularExpressionAttribute>();
        if (attribute is { ErrorMessage: null, ErrorMessageResourceName: null } && message == attribute.FormatErrorMessage(member))
            return $"The field {member} is not in the expected format.";
        return message;
    }

    private static void Add(Dictionary<string, List<string>> errors, string field, string? message)
    {
        if (!errors.TryGetValue(field, out var list)) errors[field] = list = [];
        list.Add(message ?? "Invalid value.");
    }
}
