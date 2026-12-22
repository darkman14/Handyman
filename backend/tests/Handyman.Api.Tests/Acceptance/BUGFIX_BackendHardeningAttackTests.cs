using System.Diagnostics;
using System.Net;
using System.Net.Http.Headers;
using System.Reflection;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using Handyman.Api.Auth;
using Handyman.Api.Cqrs;
using Handyman.Api.Data;
using Handyman.Api.Data.Seed;
using Handyman.Api.Domain.Entities;
using Handyman.Api.Infrastructure;
using Handyman.Api.Tests.Cqrs;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using Microsoft.IdentityModel.Tokens;
using Npgsql;
using Shouldly;

namespace Handyman.Api.Tests.Acceptance;

// QA attack tests for the backend hardening branch (fix/backend-hardening): BUG-0003, BUG-0004, BUG-0012, BUG-0013, BUG-0018.
// KNOWN_GAP tests (BUG-0004/0037 only) pin today's behavior of a confirmed, accepted bug; flip them when it is fixed.

// ---------------------------------------------------------------------------------------------------------------
// BUG-0003: ArchitectureRules.ContextViolations on synthetic handler shapes
// ---------------------------------------------------------------------------------------------------------------
public class BUGFIX_Bug0003_ContextRuleAttackTests
{
    public sealed record Qry : IQuery<int>;
    public sealed record Cmd : ICommand<Unit>;

    public sealed class OtherContext(DbContextOptions<OtherContext> o) : DbContext(o);

    // helpers (concrete classes of the test assembly, followed like helper services of the API assembly)
    public sealed class HelperWithApp(AppDbContext db) { public AppDbContext Db => db; }
    public sealed class HelperWithRead(ReadDbContext db) { public ReadDbContext Db => db; }
    public sealed class OuterHelper(HelperWithApp inner) { public HelperWithApp Inner => inner; }
    public sealed class CycleA(CycleB b) { public CycleB B => b; }
    public sealed class CycleB(CycleA a, AppDbContext db) { public CycleA A => a; public AppDbContext Db => db; }
    public sealed class HelperWithSp(IServiceProvider sp) { public IServiceProvider Sp => sp; }
    public sealed class HelperWithScopeFactory(IServiceScopeFactory f) { public IServiceScopeFactory F => f; }
    public interface IHidden;
    public sealed class HiddenImpl(AppDbContext db) : IHidden { public AppDbContext Db => db; }

    private static int Hits(Type handler) => ArchitectureRules.ContextViolations([handler]).Count;

    // ---- must be caught ----
    internal sealed class QueryDirectApp(AppDbContext db) : IQueryHandler<Qry, int> { public Task<int> Handle(Qry q, CancellationToken ct) => Task.FromResult(db.GetHashCode()); }
    internal sealed class CommandDirectRead(ReadDbContext db) : ICommandHandler<Cmd, Unit> { public Task<Unit> Handle(Cmd c, CancellationToken ct) => Task.FromResult(Unit.Value); }
    internal sealed class QueryViaHelper(HelperWithApp h) : IQueryHandler<Qry, int> { public Task<int> Handle(Qry q, CancellationToken ct) => Task.FromResult(h.GetHashCode()); }
    internal sealed class QueryViaTwoHops(OuterHelper h) : IQueryHandler<Qry, int> { public Task<int> Handle(Qry q, CancellationToken ct) => Task.FromResult(h.GetHashCode()); }
    internal sealed class QueryViaCycle(CycleA h) : IQueryHandler<Qry, int> { public Task<int> Handle(Qry q, CancellationToken ct) => Task.FromResult(h.GetHashCode()); }
    internal sealed class CommandViaHelperRead(HelperWithRead h) : ICommandHandler<Cmd, Unit> { public Task<Unit> Handle(Cmd c, CancellationToken ct) => Task.FromResult(Unit.Value); }
    internal sealed class QueryViaFunc(Func<AppDbContext> f) : IQueryHandler<Qry, int> { public Task<int> Handle(Qry q, CancellationToken ct) => Task.FromResult(f.GetHashCode()); }
    internal sealed class QueryViaLazyArray(Lazy<AppDbContext[]> f) : IQueryHandler<Qry, int> { public Task<int> Handle(Qry q, CancellationToken ct) => Task.FromResult(f.GetHashCode()); }
    internal sealed class QueryViaHelperInFunc(Func<HelperWithApp> f) : IQueryHandler<Qry, int> { public Task<int> Handle(Qry q, CancellationToken ct) => Task.FromResult(f.GetHashCode()); }
    internal sealed class QueryViaOptions(DbContextOptions<AppDbContext> o) : IQueryHandler<Qry, int> { public Task<int> Handle(Qry q, CancellationToken ct) => Task.FromResult(o.GetHashCode()); }
    internal abstract class BaseWithApp(AppDbContext db) { protected AppDbContext Db => db; }
    internal sealed class QueryViaBase(AppDbContext db) : BaseWithApp(db), IQueryHandler<Qry, int> { public Task<int> Handle(Qry q, CancellationToken ct) => Task.FromResult(Db.GetHashCode()); }
    internal sealed class QueryPlainDbContext(DbContext db) : IQueryHandler<Qry, int> { public Task<int> Handle(Qry q, CancellationToken ct) => Task.FromResult(db.GetHashCode()); }
    internal sealed class CommandPlainDbContext(DbContext db) : ICommandHandler<Cmd, Unit> { public Task<Unit> Handle(Cmd c, CancellationToken ct) => Task.FromResult(Unit.Value); }
    internal sealed class QuerySp(IServiceProvider sp) : IQueryHandler<Qry, int> { public Task<int> Handle(Qry q, CancellationToken ct) => Task.FromResult(sp.GetHashCode()); }
    internal sealed class CommandSp(IServiceProvider sp) : ICommandHandler<Cmd, Unit> { public Task<Unit> Handle(Cmd c, CancellationToken ct) => Task.FromResult(Unit.Value); }
    internal sealed class QueryLazySp(Lazy<IServiceProvider> sp) : IQueryHandler<Qry, int> { public Task<int> Handle(Qry q, CancellationToken ct) => Task.FromResult(sp.GetHashCode()); }
    internal sealed class QuerySpField : IQueryHandler<Qry, int>
    {
        private readonly IServiceProvider _sp;
        public QuerySpField() { _sp = null!; }
        public Task<int> Handle(Qry q, CancellationToken ct) => Task.FromResult(_sp?.GetHashCode() ?? 0);
    }

    [Theory]
    [InlineData(typeof(QueryDirectApp))]
    [InlineData(typeof(CommandDirectRead))]
    [InlineData(typeof(QueryViaHelper))]
    [InlineData(typeof(QueryViaTwoHops))]
    [InlineData(typeof(QueryViaCycle))]
    [InlineData(typeof(CommandViaHelperRead))]
    [InlineData(typeof(QueryViaFunc))]
    [InlineData(typeof(QueryViaLazyArray))]
    [InlineData(typeof(QueryViaHelperInFunc))]
    [InlineData(typeof(QueryViaOptions))]
    [InlineData(typeof(QueryViaBase))]
    [InlineData(typeof(QueryPlainDbContext))]
    [InlineData(typeof(CommandPlainDbContext))]
    [InlineData(typeof(QuerySp))]
    [InlineData(typeof(CommandSp))]
    [InlineData(typeof(QueryLazySp))]
    [InlineData(typeof(QuerySpField))]
    public void Wrong_context_shapes_are_reported(Type handler) => Hits(handler).ShouldBeGreaterThan(0, handler.Name);

    // ---- legit shapes must stay silent (false positives) ----
    internal sealed class CmdOk(AppDbContext db, PendingPushes pushes, Microsoft.Extensions.Logging.ILogger<CmdOk> log, IOptions<SupabaseOptions> o, IBlobStorage blobs)
        : ICommandHandler<Cmd, Unit> { public Task<Unit> Handle(Cmd c, CancellationToken ct) => Task.FromResult(Unit.Value); }
    internal sealed class QryOk(ReadDbContext db, Microsoft.Extensions.Logging.ILogger<QryOk> log, TimeProvider clock, IOptions<SupabaseOptions> o)
        : IQueryHandler<Qry, int> { public Task<int> Handle(Qry q, CancellationToken ct) => Task.FromResult(0); }
    internal sealed class QryWithReadHelper(HelperWithRead h) : IQueryHandler<Qry, int> { public Task<int> Handle(Qry q, CancellationToken ct) => Task.FromResult(h.GetHashCode()); }
    internal sealed class CmdWithAppHelper(HelperWithApp h, OuterHelper o) : ICommandHandler<Cmd, Unit> { public Task<Unit> Handle(Cmd c, CancellationToken ct) => Task.FromResult(Unit.Value); }
    internal sealed class CmdWithFactory(IDbContextFactory<AppDbContext> f, Func<AppDbContext> g) : ICommandHandler<Cmd, Unit> { public Task<Unit> Handle(Cmd c, CancellationToken ct) => Task.FromResult(Unit.Value); }
    internal sealed class QryWithSelfRef(IReadOnlyList<string> names, Dictionary<int, Qry> cache) : IQueryHandler<Qry, int> { public Task<int> Handle(Qry q, CancellationToken ct) => Task.FromResult(0); }
    internal sealed class QryWithEntities(Func<Job, Bid, User> map, ReadDbContext db) : IQueryHandler<Qry, int> { public Task<int> Handle(Qry q, CancellationToken ct) => Task.FromResult(0); }
    internal sealed class NotAHandler(IServiceProvider sp, AppDbContext a, ReadDbContext r) { public object[] All => [sp, a, r]; }

    [Theory]
    [InlineData(typeof(CmdOk))]
    [InlineData(typeof(QryOk))]
    [InlineData(typeof(QryWithReadHelper))]
    [InlineData(typeof(CmdWithAppHelper))]
    [InlineData(typeof(CmdWithFactory))]
    [InlineData(typeof(QryWithSelfRef))]
    [InlineData(typeof(QryWithEntities))]
    public void Legit_shapes_are_not_reported(Type handler) => ArchitectureRules.ContextViolations([handler]).ShouldBeEmpty(handler.Name);

    [Fact]
    public void A_class_that_is_not_a_handler_may_take_anything() =>
        ArchitectureRules.ContextViolations([typeof(NotAHandler), typeof(HelperWithSp)]).ShouldBeEmpty();

    // ---- BUG-0038: reaching the wrong context without naming it in a handler constructor ----
    internal sealed class QueryScopeFactory(IServiceScopeFactory f) : IQueryHandler<Qry, int> { public Task<int> Handle(Qry q, CancellationToken ct) => Task.FromResult(f.GetHashCode()); }
    internal sealed class QueryOtherContext(OtherContext c) : IQueryHandler<Qry, int> { public Task<int> Handle(Qry q, CancellationToken ct) => Task.FromResult(c.GetHashCode()); }
    internal sealed class QueryViaHelperWithSp(HelperWithSp h) : IQueryHandler<Qry, int> { public Task<int> Handle(Qry q, CancellationToken ct) => Task.FromResult(h.GetHashCode()); }
    internal sealed class QueryViaHelperWithScopeFactory(HelperWithScopeFactory h) : IQueryHandler<Qry, int> { public Task<int> Handle(Qry q, CancellationToken ct) => Task.FromResult(h.GetHashCode()); }
    internal sealed class QueryViaInterface(IHidden h) : IQueryHandler<Qry, int> { public Task<int> Handle(Qry q, CancellationToken ct) => Task.FromResult(h.GetHashCode()); }

    [Theory]
    [InlineData(typeof(QueryScopeFactory))]
    [InlineData(typeof(QueryOtherContext))]
    [InlineData(typeof(QueryViaHelperWithSp))]
    [InlineData(typeof(QueryViaHelperWithScopeFactory))]
    [InlineData(typeof(QueryViaInterface))]
    public void Context_reached_indirectly_is_reported(Type handler) => Hits(handler).ShouldBeGreaterThan(0, handler.Name);
}

// ---------------------------------------------------------------------------------------------------------------
// BUG-0004: ReadDbContext stays read-only
// ---------------------------------------------------------------------------------------------------------------
public class BUGFIX_Bug0004_ReadOnlyAttackTests(ApiFactory factory, Xunit.Abstractions.ITestOutputHelper output) : IClassFixture<ApiFactory>
{
    private const string OffViaUnicodeEscape = """select U&"set\005fconfig"('default_transaction_read_only','off',false) as "Value" """;
    private string Cs => factory.Services.GetRequiredService<IConfiguration>()["ConnectionStrings:Default"]!;

    private async Task<string> SeedTrade()
    {
        var name = "qa4x-" + Guid.NewGuid().ToString("N");
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        db.Trades.Add(new Trade { Name = name });
        await db.SaveChangesAsync();
        return name;
    }

    private async Task<int> Count(string name)
    {
        using var scope = factory.Services.CreateScope();
        return await scope.ServiceProvider.GetRequiredService<AppDbContext>().Trades.CountAsync(t => t.Name == name);
    }

    private async Task Exec(string sql)
    {
        using var scope = factory.Services.CreateScope();
        await scope.ServiceProvider.GetRequiredService<AppDbContext>().Database.ExecuteSqlRawAsync(sql);
    }

    private ReadDbContext Read(out IServiceScope scope)
    {
        scope = factory.Services.CreateScope();
        return scope.ServiceProvider.GetRequiredService<ReadDbContext>();
    }

    /// <summary>A ReadDbContext on its own pool of exactly one connection, so every scope reuses the same server connection.</summary>
    private ReadDbContext OnePooled()
    {
        var cs = new NpgsqlConnectionStringBuilder(Cs) { MaxPoolSize = 1, MinPoolSize = 0, ApplicationName = "qa4x-" + Guid.NewGuid().ToString("N") }.ConnectionString;
        return new ReadDbContext(new DbContextOptionsBuilder<ReadDbContext>().UseNpgsql(cs).AddInterceptors(new ReadOnlySessionInterceptor()).Options);
    }

    private static async Task Swallow(Func<Task> action) { try { await action(); } catch (Exception) { } }

    private async Task<string> ReadOnlyStates(ReadDbContext read) =>
        (await read.Database.SqlQueryRaw<string>("""select current_setting('transaction_read_only') || '/' || current_setting('default_transaction_read_only') as "Value" """).ToListAsync()).Single();

    private async Task CreateHelperFunctions()
    {
        await Exec("create or replace function app.qa4x_del(n text) returns int language sql volatile as $$ with d as (delete from app.trades where name = n returning 1) select count(*)::int from d $$");
        await Exec("create or replace function app.qa4x_off() returns text language sql volatile as $$ select set_config('default_transaction_read_only','off',false) $$");
        await Exec("create or replace function app.qa4x_dyn() returns text language plpgsql volatile as $$ begin execute 'select ' || 'set_con' || 'fig(''default_transaction_read_only'',''off'',false)'; return 'x'; end $$");
    }

    // EF sends non-composed raw SQL as is, so several statements can go in ONE command (the first returns the Value column).
    private static string Wrap(string statements) =>
        "select 1 as \"Value\"; " + statements;

    // ---- control: the injection and the writing function really write on a writable context ----
    [Fact]
    public async Task Control_the_payloads_do_write_on_the_writable_context()
    {
        await CreateHelperFunctions();
        var a = await SeedTrade();
        var b = await SeedTrade();
        using var scope = factory.Services.CreateScope();
        var app = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        await app.Database.SqlQueryRaw<int>("select app.qa4x_del({0}) as \"Value\"", a).ToListAsync();
        await app.Database.SqlQueryRaw<int>(Wrap("delete from app.trades where name = {0}"), b).ToListAsync();
        (await Count(a)).ShouldBe(0, "the writing function is a valid payload");
        (await Count(b)).ShouldBe(0, "the multi-statement wrapper trick is a valid payload");
    }

    // ---- bypasses of the set_config text guard ----
    [Theory]
    [InlineData("select SET_CONFIG('default_transaction_read_only','off',false) as \"Value\"")]
    [InlineData("select Set_Config('default_transaction_read_only','off',false) as \"Value\"")]
    [InlineData("select pg_catalog.set_config('default_transaction_read_only','off',false) as \"Value\"")]
    [InlineData("select pg_catalog.\"set_config\"('default_transaction_read_only','off',false) as \"Value\"")]
    [InlineData("/* c */ select set_config('default_transaction_read_only','off',false) as \"Value\"")]
    [InlineData("-- c\nselect set_config('default_transaction_read_only','off',false) as \"Value\"")]
    [InlineData("with x as (select 1) select set_config('transaction_read_only','off',true) as \"Value\"")]
    [InlineData("select 1 as \"Value\" where exists (select set_config('default_transaction_read_only','off',false))")]
    public async Task Textual_set_config_variants_are_refused_and_nothing_changes(string sql)
    {
        var read = Read(out var scope); using var _ = scope;
        await Should.ThrowAsync<Exception>(() => read.Database.SqlQueryRaw<string>(sql).ToListAsync());
        (await ReadOnlyStates(read)).ShouldBe("on/on");
    }

    [Fact]
    public async Task Unicode_escaped_function_name_set_config_leaves_the_next_command_read_only()
    {
        var read = Read(out var scope); using var _ = scope;
        await Swallow(() => read.Database.SqlQueryRaw<string>(OffViaUnicodeEscape).ToListAsync());
        (await ReadOnlyStates(read)).ShouldBe("on/on");
    }

    [Fact]
    public async Task Set_config_inside_functions_leaves_the_next_command_read_only()
    {
        await CreateHelperFunctions();
        var name = await SeedTrade();
        var read = Read(out var scope); using var _ = scope;
        await read.Database.OpenConnectionAsync(); // keep one server connection for the whole test
        foreach (var fn in new[] { "app.qa4x_off()", "app.qa4x_dyn()" })
        {
            await Swallow(() => read.Database.SqlQueryRaw<string>($"select {fn} as \"Value\"").ToListAsync());
            (await ReadOnlyStates(read)).ShouldBe("on/on", fn);
            await Swallow(() => read.Database.SqlQueryRaw<int>("select app.qa4x_del({0}) as \"Value\"", name).ToListAsync());
            (await Count(name)).ShouldBe(1, fn);
        }
    }

    [Fact]
    public async Task Dynamic_sql_through_query_to_xml_cannot_switch_writes_on()
    {
        var name = await SeedTrade();
        await CreateHelperFunctions();
        var read = Read(out var scope); using var _ = scope;
        await read.Database.OpenConnectionAsync();
        await Swallow(() => read.Database.SqlQueryRaw<string>("select query_to_xml('select set_con' || 'fig(''default_transaction_read_only'',''off'',false)', true, false, '')::text as \"Value\"").ToListAsync());
        (await ReadOnlyStates(read)).ShouldBe("on/on");
        await Swallow(() => read.Database.SqlQueryRaw<int>("select app.qa4x_del({0}) as \"Value\"", name).ToListAsync());
        (await Count(name)).ShouldBe(1);
    }

    // The re-assert runs after BEGIN, so a transaction started on a kept-open connection whose session was switched to
    // read write is read write. Needs: an open connection, a guard bypass (unicode escape / function) and an explicit transaction.
    // BUG-0037. Pinned: today the delete goes through.
    [Theory]
    [InlineData("unicode")]
    [InlineData("function")]
    public async Task KNOWN_GAP_BUG_0037_new_explicit_transaction_on_an_open_connection_is_read_write_after_a_bypass(string how)
    {
        await CreateHelperFunctions();
        var name = await SeedTrade();
        var read = Read(out var scope); using var _ = scope;
        await read.Database.OpenConnectionAsync();
        var off = how == "unicode" ? OffViaUnicodeEscape : """select app.qa4x_off() as "Value" """;
        await using (var tx = await read.Database.BeginTransactionAsync())
        {
            await Swallow(() => read.Database.SqlQueryRaw<string>(off).ToListAsync());
            await Swallow(() => tx.CommitAsync());
        }
        await using (var tx2 = await read.Database.BeginTransactionAsync())
        {
            (await ReadOnlyStates(read)).ShouldBe("off/on", "today: the transaction began read write (the default is re-asserted only afterwards); the correct result is on/on");
            await Swallow(() => read.Database.SqlQueryRaw<int>("select app.qa4x_del({0}) as \"Value\"", name).ToListAsync());
            await Swallow(() => tx2.CommitAsync());
        }
        (await Count(name)).ShouldBe(0, "today the write goes through; the correct result is 1");
    }

    // ---- several statements in one command ----
    [Theory]
    [InlineData("delete from app.trades where name = {0}")]
    [InlineData("begin read write; delete from app.trades where name = {0}; commit")]
    [InlineData("set local transaction_read_only = off; delete from app.trades where name = {0}")]
    [InlineData("do $$ begin perform set_config('default_transaction_read_only','off',false); end $$; commit; delete from app.trades where name = {0}")]
    [InlineData("rollback; set session characteristics as transaction read write; delete from app.trades where name = {0}")]
    [InlineData("select app.qa4x_off(); delete from app.trades where name = {0}")]
    public async Task Multi_statement_command_without_commit_cannot_write(string statements)
    {
        await CreateHelperFunctions();
        var name = await SeedTrade();
        var read = Read(out var scope); using var _ = scope;
        await Swallow(() => read.Database.SqlQueryRaw<int>(Wrap(statements), name).ToListAsync());
        (await Count(name)).ShouldBe(1, "write succeeded through: " + statements);
        (await ReadOnlyStates(read)).ShouldBe("on/on"); // the next command is read-only again
    }

    // COMMIT in the middle ends the implicit transaction; the next statement starts a new one with whatever the session says
    // or with an explicit READ WRITE. The guard only inspects the start of the text. BUG-0037. Pinned: the delete goes through.
    [Theory]
    [InlineData("commit; begin read write; delete from app.trades where name = {0}; commit")]
    [InlineData("commit; set transaction read write; delete from app.trades where name = {0}")]
    [InlineData("set session characteristics as transaction read write; commit; delete from app.trades where name = {0}")]
    [InlineData("reset default_transaction_read_only; commit; delete from app.trades where name = {0}")]
    [InlineData("select app.qa4x_off(); commit; delete from app.trades where name = {0}")]
    [InlineData("select app.qa4x_off(); commit; select app.qa4x_del({0})")]
    public async Task KNOWN_GAP_BUG_0037_commit_inside_a_select_command_lets_the_next_statement_write(string statements)
    {
        await CreateHelperFunctions();
        var name = await SeedTrade();
        var read = Read(out var scope); using var _ = scope;
        await Swallow(() => read.Database.SqlQueryRaw<int>(Wrap(statements), name).ToListAsync());
        (await Count(name)).ShouldBe(0, "today the write goes through; the correct result is 1: " + statements);
    }

    [Fact]
    public async Task Write_payload_via_function_is_refused_on_a_fresh_read_context()
    {
        await CreateHelperFunctions();
        var name = await SeedTrade();
        var read = Read(out var scope); using var _ = scope;
        await Should.ThrowAsync<Exception>(() => read.Database.SqlQueryRaw<int>("select app.qa4x_del({0}) as \"Value\"", name).ToListAsync());
        (await Count(name)).ShouldBe(1);
    }

    // ---- pooled connection reuse across scopes ----
    [Fact]
    public async Task A_connection_reused_from_the_pool_is_read_only_even_after_a_bypass_in_the_previous_scope()
    {
        await CreateHelperFunctions();
        var name = await SeedTrade();
        for (var round = 0; round < 3; round++)
        {
            await using (var a = OnePooled())
                await Swallow(() => a.Database.SqlQueryRaw<string>(OffViaUnicodeEscape).ToListAsync());
            await using var b = OnePooled();
            (await ReadOnlyStates(b)).ShouldBe("on/on");
            await Swallow(() => b.Database.SqlQueryRaw<int>("select app.qa4x_del({0}) as \"Value\"", name).ToListAsync());
            (await Count(name)).ShouldBe(1);
        }
    }

    [Fact]
    public async Task One_pooled_connection_shared_by_two_scopes_in_turn_stays_read_only_with_the_same_pool()
    {
        // same pool (same connection string) for both contexts
        var cs = new NpgsqlConnectionStringBuilder(Cs) { MaxPoolSize = 1, MinPoolSize = 0, ApplicationName = "qa4x-shared" }.ConnectionString;
        ReadDbContext New() => new(new DbContextOptionsBuilder<ReadDbContext>().UseNpgsql(cs).AddInterceptors(new ReadOnlySessionInterceptor()).Options);
        await CreateHelperFunctions();
        await using (var a = New()) await Swallow(() => a.Database.SqlQueryRaw<string>("""select app.qa4x_off() as "Value" """).ToListAsync());
        await using (var b = New()) (await ReadOnlyStates(b)).ShouldBe("on/on");
        await using (var c = New())
        {
            await c.Database.OpenConnectionAsync();
            await Swallow(() => c.Database.SqlQueryRaw<string>("""select app.qa4x_off() as "Value" """).ToListAsync());
            (await ReadOnlyStates(c)).ShouldBe("on/on");
        }
        await using (var d = New()) (await ReadOnlyStates(d)).ShouldBe("on/on");
    }

    // ---- legit reads must keep working ----
    [Fact]
    public async Task Data_that_contains_set_config_is_readable_when_it_travels_as_a_parameter()
    {
        var name = "set_config-" + Guid.NewGuid().ToString("N");
        using (var s = factory.Services.CreateScope())
        {
            var app = s.ServiceProvider.GetRequiredService<AppDbContext>();
            app.Trades.Add(new Trade { Name = name });
            await app.SaveChangesAsync();
        }
        var read = Read(out var scope); using var _ = scope;
        var captured = name;
        (await read.Trades.Where(t => t.Name == captured).CountAsync()).ShouldBe(1);
        (await read.Trades.Where(t => t.Name.Contains(captured)).ToListAsync()).Count.ShouldBe(1);
        (await read.Database.SqlQueryRaw<int>("select count(*)::int as \"Value\" from app.trades where name = {0}", name).ToListAsync()).Single().ShouldBe(1);
    }

    [Fact]
    public async Task KNOWN_GAP_a_sql_literal_or_alias_spelling_set_config_is_refused_even_though_it_is_harmless()
    {
        // The guard looks at the command text only, and EF inlines constants. Accepted trade-off of the fail-closed design
        // (a search term from a user always arrives as a parameter); pinned so a change is noticed.
        var read = Read(out var scope); using var _ = scope;
        await Should.ThrowAsync<InvalidOperationException>(() => read.Trades.Where(t => t.Name == "set_config").ToListAsync());
        await Should.ThrowAsync<InvalidOperationException>(() => read.Database.SqlQueryRaw<int>("select 1 as \"Value\", 'x' as set_config_alias").ToListAsync());
    }

    [Fact]
    public async Task Explicit_read_transactions_all_isolation_levels_and_sync_paths_still_work()
    {
        var name = await SeedTrade();
        var read = Read(out var scope); using var _ = scope;
        foreach (var level in new[] { System.Data.IsolationLevel.ReadCommitted, System.Data.IsolationLevel.RepeatableRead, System.Data.IsolationLevel.Serializable })
        {
            await using var tx = await read.Database.BeginTransactionAsync(level);
            (await read.Trades.CountAsync(t => t.Name == name)).ShouldBe(1);
            (await read.Trades.Where(t => t.Name == name).ToListAsync()).Count.ShouldBe(1);
            await tx.CommitAsync();
        }
        read.Trades.Count(t => t.Name == name).ShouldBe(1);          // sync scalar
        read.Trades.Where(t => t.Name == name).ToList().Count.ShouldBe(1); // sync reader
        read.Trades.FirstOrDefault(t => t.Name == name).ShouldNotBeNull();
        (await read.Trades.AsAsyncEnumerable().CountAsync()).ShouldBeGreaterThan(0);
    }

    [Fact]
    public async Task A_failed_query_inside_a_transaction_surfaces_the_database_error_and_rollback_works()
    {
        var read = Read(out var scope); using var _ = scope;
        await using var tx = await read.Database.BeginTransactionAsync();
        await Should.ThrowAsync<PostgresException>(() => read.Database.SqlQueryRaw<int>("select 1/0 as \"Value\"").ToListAsync());
        await Should.ThrowAsync<Exception>(() => read.Database.SqlQueryRaw<int>("select 1 as \"Value\"").ToListAsync()); // aborted tx
        await tx.RollbackAsync();
        (await read.Database.SqlQueryRaw<int>("select 1 as \"Value\"").ToListAsync()).Single().ShouldBe(1);
    }

    // ---- the cost of the extra command per query ----
    [Fact]
    public async Task Many_concurrent_reads_complete_without_errors_and_the_overhead_is_reported()
    {
        const int total = 600;
        // baseline: the same count query through AppDbContext (no interceptor)
        var sw = Stopwatch.StartNew();
        for (var i = 0; i < 100; i++)
        {
            using var s = factory.Services.CreateScope();
            await s.ServiceProvider.GetRequiredService<AppDbContext>().Trades.CountAsync();
        }
        var baseline = sw.Elapsed;
        sw.Restart();
        for (var i = 0; i < 100; i++)
        {
            using var s = factory.Services.CreateScope();
            await s.ServiceProvider.GetRequiredService<ReadDbContext>().Trades.CountAsync();
        }
        var sequential = sw.Elapsed;
        output.WriteLine($"100 sequential counts: app context {baseline.TotalMilliseconds:F0} ms, read context {sequential.TotalMilliseconds:F0} ms");

        sw.Restart();
        var errors = 0;
        await Parallel.ForEachAsync(Enumerable.Range(0, total), new ParallelOptions { MaxDegreeOfParallelism = 60 }, async (_, ct) =>
        {
            try
            {
                using var s = factory.Services.CreateScope();
                var read = s.ServiceProvider.GetRequiredService<ReadDbContext>();
                await read.Trades.CountAsync(ct);
                await read.Areas.Take(5).ToListAsync(ct);
            }
            catch (Exception) { Interlocked.Increment(ref errors); }
        });
        output.WriteLine($"{total} concurrent read pairs: {sw.Elapsed.TotalMilliseconds:F0} ms, errors {errors}");
        errors.ShouldBe(0);
        sw.Elapsed.ShouldBeLessThan(TimeSpan.FromSeconds(60));
        sequential.ShouldBeLessThan(baseline * 6 + TimeSpan.FromSeconds(2), "the extra SET per query should be roughly one more round trip, not an order of magnitude");
    }
}

// ---------------------------------------------------------------------------------------------------------------
// BUG-0012: ReferenceData Down / Up on databases with foreign data
// ---------------------------------------------------------------------------------------------------------------
public class BUGFIX_Bug0012_ReferenceDataDownAttackTests : IAsyncLifetime
{
    private const string Before = "20261124164959_AddXminConcurrencyTokens";
    private readonly TestDatabase _pg = new();
    private static int _db;

    public Task InitializeAsync() => _pg.StartAsync();
    public Task DisposeAsync() => _pg.DisposeAsync().AsTask();

    private static AppDbContext Ctx(string cs) => new(new DbContextOptionsBuilder<AppDbContext>()
        .UseNpgsql(cs, o => o.MigrationsHistoryTable("__EFMigrationsHistory", AppDbContext.Schema)).Options);

    private async Task<string> NewDb()
    {
        var name = $"qa12x{Interlocked.Increment(ref _db)}";
        await using (var c = new NpgsqlConnection(_pg.GetConnectionString()))
        {
            await c.OpenAsync();
            await new NpgsqlCommand($"CREATE DATABASE {name}", c).ExecuteNonQueryAsync();
        }
        return new NpgsqlConnectionStringBuilder(_pg.GetConnectionString()) { Database = name, Pooling = false }.ConnectionString;
    }

    private static Task Up(string cs) => Ctx(cs).Database.MigrateAsync();
    private static Task Down(string cs) => Ctx(cs).GetService<IMigrator>().MigrateAsync(Before);

    private static async Task Exec(string cs, string sql)
    {
        await using var c = new NpgsqlConnection(cs);
        await c.OpenAsync();
        await new NpgsqlCommand(sql, c).ExecuteNonQueryAsync();
    }

    private static async Task<List<object?[]>> Q(string cs, string sql)
    {
        await using var c = new NpgsqlConnection(cs);
        await c.OpenAsync();
        await using var r = await new NpgsqlCommand(sql, c).ExecuteReaderAsync();
        var rows = new List<object?[]>();
        while (await r.ReadAsync())
        {
            var row = new object?[r.FieldCount];
            for (var i = 0; i < r.FieldCount; i++) row[i] = r.IsDBNull(i) ? null : r.GetValue(i);
            rows.Add(row);
        }
        return rows;
    }

    private static async Task<long> Count(string cs, string sql) => (long)(await Q(cs, sql))[0][0]!;
    private static string G(int n) => $"00000000-0000-0000-0000-{n:D12}";

    private const string TreeSql =
        "SELECT 'a:' || a.name || '|' || a.kind || '|' || coalesce(p.name,'-') FROM app.areas a LEFT JOIN app.areas p ON p.id = a.parent_id " +
        "UNION ALL SELECT 't:' || name FROM app.trades UNION ALL SELECT 's:' || s.name || '|' || s.referral_code || '|' || a.name FROM app.stores s JOIN app.areas a ON a.id = s.area_id ORDER BY 1";

    private static async Task<List<string>> Tree(string cs) => (await Q(cs, TreeSql)).Select(r => (string)r[0]!).ToList();

    [Fact]
    public async Task Up_Down_Up_Down_Up_on_an_empty_database_restores_the_same_tree_and_Down_leaves_nothing()
    {
        var cs = await NewDb();
        await Up(cs);
        var first = await Tree(cs);
        first.Count.ShouldBe(27);
        for (var i = 0; i < 3; i++)
        {
            await Down(cs);
            (await Count(cs, "SELECT (SELECT count(*) FROM app.areas) + (SELECT count(*) FROM app.trades) + (SELECT count(*) FROM app.stores)")).ShouldBe(0);
            await Up(cs);
            (await Tree(cs)).ShouldBe(first);
        }
    }

    [Fact]
    public async Task Down_twice_in_a_row_is_a_no_op()
    {
        var cs = await NewDb();
        await Up(cs);
        await Down(cs);
        await Down(cs);
        (await Count(cs, "SELECT count(*) FROM app.areas")).ShouldBe(0);
    }

    // every table that points at areas, trades or stores must be checked by Down, or Down would fail (or cascade)
    [Fact]
    public async Task The_set_of_tables_that_refer_to_areas_trades_and_stores_is_the_one_Down_knows()
    {
        var cs = await NewDb();
        await Up(cs);
        var refs = (await Q(cs, """
            SELECT c.conrelid::regclass::text || '.' || a.attname || '->' || c.confrelid::regclass::text || ':' || c.confdeltype::text
            FROM pg_constraint c JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
            WHERE c.contype = 'f' AND c.confrelid IN ('app.areas'::regclass, 'app.trades'::regclass, 'app.stores'::regclass) ORDER BY 1
            """)).Select(r => (string)r[0]!).ToList();
        refs.ShouldBe(
        [
            "app.areas.parent_id->app.areas:r",
            "app.jobs.area_id->app.areas:r",
            "app.jobs.store_id->app.stores:r",
            "app.jobs.trade_id->app.trades:r",
            "app.stores.area_id->app.areas:r",
            "app.users.home_area_id->app.areas:r",
            "app.worker_areas.area_id->app.areas:r",
            "app.worker_trades.trade_id->app.trades:r",
        ]);
    }

    public static IEnumerable<object[]> Shapes() =>
    [
        ["job_area", "INSERT INTO app.users (id, phone, role, name, rating_sum, rating_count) VALUES ('{U1}', '+381600000001', 'Client', 'C', 0, 0); INSERT INTO app.jobs (id, client_id, trade_id, title, description, area_id, street, house_number, status, created_at) VALUES ('{J1}', '{U1}', 1, 't', 'd', 12, 's', '1', 'Open', now());", "areas:12,3,1;trades:1"],
        ["job_store", "INSERT INTO app.users (id, phone, role, name, rating_sum, rating_count) VALUES ('{U1}', '+381600000001', 'Client', 'C', 0, 0); INSERT INTO app.jobs (id, client_id, trade_id, title, description, area_id, street, house_number, status, store_id, created_at) VALUES ('{J1}', '{U1}', 1, 't', 'd', 12, 's', '1', 'Open', 1, now());", "stores:1;areas:6,2,1"],
        ["home_area", "INSERT INTO app.users (id, phone, role, name, rating_sum, rating_count, home_area_id) VALUES ('{U1}', '+381600000001', 'Client', 'C', 0, 0, 19);", "areas:19,4,1"],
        ["worker_area_and_trade", "INSERT INTO app.users (id, phone, role, name, rating_sum, rating_count) VALUES ('{U1}', '+381600000001', 'Worker', 'W', 0, 0); INSERT INTO app.worker_areas (worker_id, area_id) VALUES ('{U1}', 15); INSERT INTO app.worker_trades (worker_id, trade_id) VALUES ('{U1}', 6);", "areas:15,3,1"],
        ["foreign_store_in_area", "INSERT INTO app.stores (name, area_id, referral_code) VALUES ('Foreign', 8, 'FOREIGN1');", "areas:8,2,1"],
        ["foreign_child_area", "INSERT INTO app.areas (name, kind, parent_id) VALUES ('Block', 'Neighborhood', 9);", "areas:9,2,1"],
        ["foreign_child_under_municipality", "INSERT INTO app.areas (name, kind, parent_id) VALUES ('Sub', 'Neighborhood', 4);", "areas:4,1"],
        ["foreign_child_under_city", "INSERT INTO app.areas (name, kind, parent_id) VALUES ('OtherMuni', 'Municipality', 1);", "areas:1"],
    ];

    [Theory]
    [MemberData(nameof(Shapes))]
    public async Task Down_keeps_what_is_referenced_never_fails_and_a_later_Up_does_not_duplicate(string shape, string sql, string keep)
    {
        var cs = await NewDb();
        await Up(cs);
        await Exec(cs, sql.Replace("{U1}", G(1)).Replace("{J1}", G(2)));
        var before = await Count(cs, "SELECT count(*) FROM app.areas");
        var ex = await Record.ExceptionAsync(() => Down(cs));
        ex.ShouldBeNull(shape);
        foreach (var part in keep.Split(';', StringSplitOptions.RemoveEmptyEntries))
        {
            var (table, ids) = (part.Split(':')[0], part.Split(':')[1]);
            foreach (var id in ids.Split(',').Where(i => !i.Contains('?')))
                (await Count(cs, $"SELECT count(*) FROM app.{table} WHERE id = {id}")).ShouldBe(1, $"{shape}: {table} {id} must survive Down");
        }
        await Up(cs);
        (await Count(cs, "SELECT count(*) FROM app.trades WHERE name IN ('Appliance repair','Electrical','Plumbing','Heating & AC','Painting','Carpentry')")).ShouldBe(6, shape);
        (await Count(cs, "SELECT count(*) FROM app.areas WHERE name IN ('Beograd','Vračar','Novi Beograd','Zvezdara') AND kind <> 'Neighborhood'")).ShouldBe(4, shape);
        (await Count(cs, "SELECT count(*) FROM app.areas WHERE kind = 'Neighborhood' AND name IN ('Čubura','Đeram','Fontana','Mirijevo','Neimar')")).ShouldBe(5, shape);
        (await Count(cs, "SELECT count(*) FROM app.stores WHERE referral_code = 'VRACAR01'")).ShouldBe(1, shape);
        (await Count(cs, "SELECT count(*) FROM app.areas")).ShouldBeLessThanOrEqualTo(before + 1, shape);
    }

    [Fact]
    public async Task Moved_ids_all_junk_on_reference_ids_survives_Down_and_the_moved_reference_rows_are_removed()
    {
        var cs = await NewDb();
        await Exec(cs, "SELECT 1"); // empty db; install schema up to Before first
        await Ctx(cs).GetService<IMigrator>().MigrateAsync(Before);
        await Exec(cs, """
            INSERT INTO app.trades (id, name) OVERRIDING SYSTEM VALUE SELECT g, 'Junk trade ' || g FROM generate_series(1, 6) g;
            INSERT INTO app.areas (id, name, kind) OVERRIDING SYSTEM VALUE SELECT g, 'Junk area ' || g, 'Neighborhood' FROM generate_series(1, 20) g;
            INSERT INTO app.areas (id, name, kind) OVERRIDING SYSTEM VALUE VALUES (21, 'Čubura', 'Neighborhood');
            INSERT INTO app.stores (id, name, area_id, referral_code) OVERRIDING SYSTEM VALUE VALUES (1, 'Foreign store', 1, 'FOREIGN1');
            """);
        await Up(cs);
        await Down(cs);
        (await Count(cs, "SELECT count(*) FROM app.trades")).ShouldBe(6);
        (await Count(cs, "SELECT count(*) FROM app.trades WHERE name LIKE 'Junk trade %'")).ShouldBe(6);
        (await Count(cs, "SELECT count(*) FROM app.areas")).ShouldBe(21);
        (await Count(cs, "SELECT count(*) FROM app.areas WHERE name = 'Čubura' AND parent_id IS NULL")).ShouldBe(1); // foreign, parentless: untouched
        (await Count(cs, "SELECT count(*) FROM app.stores WHERE name = 'Foreign store'")).ShouldBe(1);
        (await Count(cs, "SELECT count(*) FROM app.stores")).ShouldBe(1);
    }

    [Fact]
    public async Task Adopted_trade_in_use_stays_and_an_adopted_trade_nobody_uses_goes()
    {
        var cs = await NewDb();
        await Ctx(cs).GetService<IMigrator>().MigrateAsync(Before);
        await Exec(cs, $"""
            INSERT INTO app.trades (id, name) OVERRIDING SYSTEM VALUE VALUES (50, 'Electrical'), (51, 'Plumbing');
            INSERT INTO app.users (id, phone, role, name, rating_sum, rating_count) VALUES ('{G(1)}', '+381600000001', 'Worker', 'W', 0, 0);
            INSERT INTO app.worker_trades (worker_id, trade_id) VALUES ('{G(1)}', 50);
            """);
        await Up(cs);
        await Down(cs);
        (await Count(cs, "SELECT count(*) FROM app.trades WHERE id = 50")).ShouldBe(1);
        (await Count(cs, "SELECT count(*) FROM app.trades WHERE id = 51")).ShouldBe(0);
        (await Count(cs, "SELECT count(*) FROM app.trades")).ShouldBe(1);
    }

    [Fact]
    public async Task A_foreign_store_with_the_code_in_another_spelling_survives_Down()
    {
        var cs = await NewDb();
        await Ctx(cs).GetService<IMigrator>().MigrateAsync(Before);
        await Exec(cs, "INSERT INTO app.areas (id, name, kind) OVERRIDING SYSTEM VALUE VALUES (1, 'Other', 'City'); INSERT INTO app.stores (name, area_id, referral_code) VALUES ('Mine', 1, 'vracar01');");
        await Up(cs);
        await Down(cs);
        (await Count(cs, "SELECT count(*) FROM app.stores WHERE name = 'Mine'")).ShouldBe(1);
        (await Count(cs, "SELECT count(*) FROM app.areas WHERE name = 'Other'")).ShouldBe(1);
    }

    [Fact]
    public async Task A_store_with_jobs_keeps_its_area_chain_and_Up_again_adds_no_second_store()
    {
        var cs = await NewDb();
        await Up(cs);
        await Exec(cs, $"""
            INSERT INTO app.users (id, phone, role, name, rating_sum, rating_count) VALUES ('{G(1)}', '+381600000001', 'Client', 'C', 0, 0);
            INSERT INTO app.jobs (id, client_id, trade_id, title, description, area_id, street, house_number, status, store_id, created_at)
              VALUES ('{G(2)}', '{G(1)}', 2, 't', 'd', 6, 's', '1', 'Open', 1, now());
            """);
        await Down(cs);
        (await Count(cs, "SELECT count(*) FROM app.stores")).ShouldBe(1);
        (await Count(cs, "SELECT count(*) FROM app.areas WHERE id IN (1,2,6)")).ShouldBe(3);
        await Up(cs);
        (await Count(cs, "SELECT count(*) FROM app.stores")).ShouldBe(1);
        (await Count(cs, "SELECT count(*) FROM app.areas")).ShouldBe(20);
        (await Q(cs, "SELECT trade_id, area_id, store_id FROM app.jobs"))[0].ShouldBe([2, 6, 1]);
    }

    [Fact]
    public async Task Down_keeps_a_foreign_neighborhood_under_a_same_named_municipality_of_another_city()
    {
        var cs = await NewDb();
        await Ctx(cs).GetService<IMigrator>().MigrateAsync(Before);
        await Exec(cs, """
            INSERT INTO app.areas (id, name, kind, parent_id) OVERRIDING SYSTEM VALUE VALUES (100, 'Nis', 'City', NULL), (101, 'Vračar', 'Municipality', 100), (102, 'Čubura', 'Neighborhood', 101);
            """);
        await Up(cs);
        await Down(cs);
        (await Count(cs, "SELECT count(*) FROM app.areas WHERE id = 102")).ShouldBe(1, "the foreign neighborhood is not part of the reference tree");
    }

    [Fact]
    public async Task Down_keeps_the_second_foreign_city_called_Beograd()
    {
        var cs = await NewDb();
        await Ctx(cs).GetService<IMigrator>().MigrateAsync(Before);
        await Exec(cs, "INSERT INTO app.areas (id, name, kind) OVERRIDING SYSTEM VALUE VALUES (100, 'Beograd', 'City'), (101, 'Beograd', 'City');");
        await Up(cs);
        await Down(cs);
        (await Count(cs, "SELECT count(*) FROM app.areas WHERE id = 101")).ShouldBe(1, "the migration adopted the lowest id and never touched the other Beograd");
    }
}

// ---------------------------------------------------------------------------------------------------------------
// BUG-0013: JwksCache against a real HTTP server that misbehaves
// ---------------------------------------------------------------------------------------------------------------
public sealed class FakeJwksServer : IAsyncDisposable
{
    private WebApplication? _app;
    public string BaseUrl { get; private set; } = "";
    public string JwksUrl => BaseUrl + "/auth/v1/.well-known/jwks.json";
    public int Calls;
    public Func<HttpContext, Task> Behavior { get; set; } = _ => Task.CompletedTask;

    public static async Task<FakeJwksServer> StartAsync()
    {
        var s = new FakeJwksServer();
        var builder = WebApplication.CreateSlimBuilder();
        builder.WebHost.UseUrls("http://127.0.0.1:0");
        builder.Logging.ClearProviders();
        s._app = builder.Build();
        s._app.Run(async ctx =>
        {
            Interlocked.Increment(ref s.Calls);
            await s.Behavior(ctx);
        });
        await s._app.StartAsync();
        s.BaseUrl = s._app.Urls.First().TrimEnd('/');
        return s;
    }

    public static ECDsaSecurityKey NewKey(string kid) => new(ECDsa.Create(ECCurve.NamedCurves.nistP256)) { KeyId = kid };

    public static string JwksOf(params ECDsaSecurityKey[] keys)
    {
        var parts = keys.Select(k =>
        {
            var jwk = JsonWebKeyConverter.ConvertFromECDsaSecurityKey(k);
            return $$"""{"kty":"EC","crv":"P-256","kid":"{{k.KeyId}}","x":"{{jwk.X}}","y":"{{jwk.Y}}","alg":"ES256","use":"sig"}""";
        });
        return "{\"keys\":[" + string.Join(",", parts) + "]}";
    }

    public Func<HttpContext, Task> Serve(string body) => async ctx =>
    {
        ctx.Response.ContentType = "application/json";
        await ctx.Response.WriteAsync(body);
    };

    public async ValueTask DisposeAsync()
    {
        if (_app is not null) { await _app.StopAsync(TimeSpan.FromSeconds(1)); await _app.DisposeAsync(); }
    }
}

public class BUGFIX_Bug0013_JwksAttackTests
{
    private static JwksCache Cache(int timeoutMs = 500, int backoffMs = 30000) =>
        new(null, TimeSpan.FromMilliseconds(timeoutMs), TimeSpan.FromMilliseconds(backoffMs));

    /// <summary>Pretend the cached key set was downloaded a while ago, so an unknown kid is allowed to trigger a refresh.</summary>
    private static void Age(JwksCache cache, TimeSpan by)
    {
        var field = typeof(JwksCache).GetField("_snapshot", BindingFlags.Instance | BindingFlags.NonPublic)!;
        var snap = field.GetValue(cache)!;
        var set = snap.GetType().GetProperty("Set")!.GetValue(snap)!;
        var fetched = (DateTime)snap.GetType().GetProperty("Fetched")!.GetValue(snap)!;
        field.SetValue(cache, Activator.CreateInstance(snap.GetType(), set, fetched - by));
    }

    private static Func<HttpContext, Task> Hang => async ctx => await Task.Delay(Timeout.Infinite, ctx.RequestAborted).ContinueWith(_ => { });

    [Fact]
    public async Task A_server_that_never_answers_gives_up_within_the_timeout_and_then_is_left_alone_for_the_back_off()
    {
        await using var server = await FakeJwksServer.StartAsync();
        server.Behavior = Hang;
        var cache = Cache(timeoutMs: 400);
        var sw = Stopwatch.StartNew();
        cache.GetKeys(server.JwksUrl, "k1").ShouldBeEmpty();
        sw.Elapsed.ShouldBeLessThan(TimeSpan.FromSeconds(3));
        sw.Restart();
        for (var i = 0; i < 50; i++) cache.GetKeys(server.JwksUrl, "k1").ShouldBeEmpty();
        sw.Elapsed.ShouldBeLessThan(TimeSpan.FromMilliseconds(300));
        server.Calls.ShouldBe(1);
    }

    [Fact]
    public async Task A_server_that_sends_headers_then_drips_the_body_is_cut_off_by_the_total_timeout()
    {
        await using var server = await FakeJwksServer.StartAsync();
        server.Behavior = async ctx =>
        {
            ctx.Response.ContentType = "application/json";
            await ctx.Response.WriteAsync("{\"keys\":[");
            await ctx.Response.Body.FlushAsync();
            for (var i = 0; i < 100 && !ctx.RequestAborted.IsCancellationRequested; i++)
            {
                await ctx.Response.WriteAsync(" ");
                await ctx.Response.Body.FlushAsync();
                await Task.Delay(100, CancellationToken.None);
            }
        };
        var cache = Cache(timeoutMs: 500);
        var sw = Stopwatch.StartNew();
        cache.GetKeys(server.JwksUrl, "k1").ShouldBeEmpty();
        sw.Elapsed.ShouldBeLessThan(TimeSpan.FromSeconds(3));
    }

    [Fact]
    public async Task A_slow_but_in_time_server_is_waited_for_and_one_download_serves_everybody_afterwards()
    {
        await using var server = await FakeJwksServer.StartAsync();
        var key = FakeJwksServer.NewKey("k1");
        server.Behavior = async ctx => { await Task.Delay(300); await server.Serve(FakeJwksServer.JwksOf(key))(ctx); };
        var cache = Cache(timeoutMs: 3000);
        cache.GetKeys(server.JwksUrl, "k1").Count().ShouldBe(1);
        for (var i = 0; i < 100; i++) cache.GetKeys(server.JwksUrl, "k1").Count().ShouldBe(1);
        server.Calls.ShouldBe(1);
    }

    [Theory]
    [InlineData(500, "")]
    [InlineData(503, "service unavailable")]
    [InlineData(404, "{\"message\":\"not found\"}")]
    [InlineData(200, "not json at all")]
    [InlineData(200, "{\"keys\":[")]
    [InlineData(200, "<html>captive portal</html>")]
    [InlineData(200, "")]
    [InlineData(200, "null")]
    [InlineData(200, "[]")]
    [InlineData(200, "{\"keys\":\"x\"}")]
    [InlineData(200, "{\"keys\":[{\"kty\":\"EC\"}]}")]
    [InlineData(200, "{\"keys\":[null]}")]
    public async Task Garbage_answers_on_a_cold_cache_never_throw_and_yield_no_keys(int status, string body)
    {
        await using var server = await FakeJwksServer.StartAsync();
        server.Behavior = async ctx => { ctx.Response.StatusCode = status; await ctx.Response.WriteAsync(body); };
        var cache = Cache();
        var keys = Record.Exception(() => cache.GetKeys(server.JwksUrl, "k1").ToList());
        keys.ShouldBeNull();
        cache.GetKeys(server.JwksUrl, "k1").ShouldBeEmpty();
    }

    [Theory]
    [InlineData(500, "")]
    [InlineData(200, "not json at all")]
    [InlineData(200, "{\"keys\":[")]
    [InlineData(200, "<html>captive portal</html>")]
    [InlineData(200, "null")]
    [InlineData(200, "[]")]
    public async Task Garbage_answers_during_a_refresh_keep_the_last_good_keys(int status, string body)
    {
        await using var server = await FakeJwksServer.StartAsync();
        var key = FakeJwksServer.NewKey("k1");
        server.Behavior = server.Serve(FakeJwksServer.JwksOf(key));
        var cache = Cache(backoffMs: 50);
        cache.GetKeys(server.JwksUrl, "k1").Count().ShouldBe(1);
        Age(cache, TimeSpan.FromMinutes(5));
        server.Behavior = async ctx => { ctx.Response.StatusCode = status; await ctx.Response.WriteAsync(body); };
        cache.GetKeys(server.JwksUrl, "unknown-kid").Count().ShouldBe(1, "the unknown kid forces a refresh that fails; the old key must stay usable");
        cache.GetKeys(server.JwksUrl, "k1").Count().ShouldBe(1);
    }

    // A syntactically valid but empty key set (a proxy answering 200 {} or {"keys":[]}) is a failed refresh: the good keys stay.
    [Theory]
    [InlineData("{}")]
    [InlineData("{\"keys\":[]}")]
    [InlineData("{\"error\":\"maintenance\"}")]
    public async Task An_empty_but_valid_key_set_keeps_the_good_keys(string body)
    {
        await using var server = await FakeJwksServer.StartAsync();
        var key = FakeJwksServer.NewKey("k1");
        server.Behavior = server.Serve(FakeJwksServer.JwksOf(key));
        var cache = Cache(backoffMs: 50);
        cache.GetKeys(server.JwksUrl, "k1").Count().ShouldBe(1);
        Age(cache, TimeSpan.FromMinutes(5));
        server.Behavior = server.Serve(body);
        cache.GetKeys(server.JwksUrl, "unknown-kid").Count().ShouldBe(1);
        cache.GetKeys(server.JwksUrl, "k1").Count().ShouldBe(1);
    }

    [Fact]
    public async Task Key_rotation_after_the_back_off_picks_up_the_new_key_and_the_cache_never_serves_a_removed_key_after_refresh()
    {
        await using var server = await FakeJwksServer.StartAsync();
        var a = FakeJwksServer.NewKey("a");
        var b = FakeJwksServer.NewKey("b");
        server.Behavior = server.Serve(FakeJwksServer.JwksOf(a));
        var cache = Cache(backoffMs: 400);
        cache.GetKeys(server.JwksUrl, "a").Select(k => k.KeyId).ShouldBe(["a"]);

        // rotation happens while the endpoint is down: the new kid triggers a refresh that fails and starts the back-off
        Age(cache, TimeSpan.FromMinutes(5));
        server.Behavior = async ctx => { ctx.Response.StatusCode = 500; await ctx.Response.WriteAsync("down"); };
        cache.GetKeys(server.JwksUrl, "b").Select(k => k.KeyId).ShouldBe(["a"]); // old keys, no b yet
        var callsAfterFailure = server.Calls;
        for (var i = 0; i < 20; i++) cache.GetKeys(server.JwksUrl, "b");
        server.Calls.ShouldBe(callsAfterFailure, "no retries during the back-off");

        // endpoint is back with only the new key; after the back-off the next request with the new kid gets it
        server.Behavior = server.Serve(FakeJwksServer.JwksOf(b));
        await Task.Delay(500);
        cache.GetKeys(server.JwksUrl, "b").Select(k => k.KeyId).ShouldBe(["b"]);
        cache.GetKeys(server.JwksUrl, "a").Select(k => k.KeyId).ShouldBe(["b"]); // a is gone and 'a' is now unknown, within a minute: no flapping refresh
    }

    [Fact]
    public async Task A_burst_of_unknown_kids_causes_at_most_one_download_per_minute()
    {
        await using var server = await FakeJwksServer.StartAsync();
        var a = FakeJwksServer.NewKey("a");
        server.Behavior = server.Serve(FakeJwksServer.JwksOf(a));
        var cache = Cache();
        cache.GetKeys(server.JwksUrl, "a").Count().ShouldBe(1);
        await Parallel.ForAsync(0, 500, async (i, _) => { await Task.Yield(); cache.GetKeys(server.JwksUrl, "random-" + i).ToList(); });
        server.Calls.ShouldBe(1, "unknown kids within a minute of the last download do not hit the endpoint");
        Age(cache, TimeSpan.FromMinutes(5));
        await Parallel.ForAsync(0, 500, async (i, _) => { await Task.Yield(); cache.GetKeys(server.JwksUrl, "random-" + i).ToList(); });
        server.Calls.ShouldBe(2, "after a minute exactly one more download, however many callers");
    }

    [Fact]
    public async Task Many_concurrent_callers_on_a_cold_cache_start_exactly_one_download_and_none_throws()
    {
        await using var server = await FakeJwksServer.StartAsync();
        var key = FakeJwksServer.NewKey("k1");
        server.Behavior = async ctx => { await Task.Delay(400); await server.Serve(FakeJwksServer.JwksOf(key))(ctx); };
        var cache = Cache(timeoutMs: 3000);
        var results = await Task.WhenAll(Enumerable.Range(0, 20).Select(_ =>
            // dedicated threads: the fake server shares this process's thread pool, which 20 blocked callers would starve
            Task.Factory.StartNew(() => cache.GetKeys(server.JwksUrl, "k1").Count(), TaskCreationOptions.LongRunning)));
        server.Calls.ShouldBe(1);
        results.ShouldAllBe(r => r == 1); // the callers wait for the one download (20: each waiter blocks a pool thread)
        cache.GetKeys(server.JwksUrl, "k1").Count().ShouldBe(1);
    }

    // Callers that arrive while the first download runs wait for it (bounded by the timeout) instead of getting no keys.
    [Fact]
    public async Task Callers_during_the_first_download_wait_and_get_the_keys()
    {
        await using var server = await FakeJwksServer.StartAsync();
        var key = FakeJwksServer.NewKey("k1");
        server.Behavior = async ctx => { await Task.Delay(500); await server.Serve(FakeJwksServer.JwksOf(key))(ctx); };
        var cache = Cache(timeoutMs: 3000);
        var first = Task.Run(() => cache.GetKeys(server.JwksUrl, "k1").Count());
        await Task.Delay(150);
        cache.GetKeys(server.JwksUrl, "k1").Count().ShouldBe(1);
        (await first).ShouldBe(1);
    }

    // ---- through the real HTTP pipeline, JWT bearer, with the cache pointing at the misbehaving server ----
    private sealed class JwksApi(FakeJwksServer server, TimeSpan timeout, TimeSpan backoff) : WebApplicationFactory<Program>
    {
        public JwksCache Cache { get; } = new(null, timeout, backoff);
        protected override void ConfigureWebHost(IWebHostBuilder builder)
        {
            builder.UseEnvironment("Test");
            builder.ConfigureAppConfiguration((_, config) => config.AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["ConnectionStrings:Default"] = "Host=127.0.0.1;Port=1;Database=x;Username=x;Password=x;Timeout=1;Command Timeout=1",
                ["Supabase:Url"] = server.BaseUrl,
                ["Supabase:JwtSecret"] = "",
                ["Supabase:Issuer"] = "", // a developer's appsettings.Local.json must not change the issuer
                ["Seed:Enabled"] = "false",
                ["Database:MigrateOnStartup"] = "false",
            }));
            builder.ConfigureServices(s => { s.RemoveAll<JwksCache>(); s.AddSingleton(Cache); });
        }

        public string Token(ECDsaSecurityKey key, string baseUrl) =>
            TestAuth.Build([new Claim("sub", Guid.NewGuid().ToString()), new Claim("role", "authenticated")],
                issuer: baseUrl + "/auth/v1", key: key, algorithm: SecurityAlgorithms.EcdsaSha256);
    }

    private static async Task<HttpStatusCode> Get(HttpClient c, string path, string? token = null)
    {
        var req = new HttpRequestMessage(HttpMethod.Get, path);
        if (token != null) req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        using var res = await c.SendAsync(req);
        return res.StatusCode;
    }

    [Fact]
    public async Task With_a_hanging_JWKS_endpoint_requests_with_a_bearer_token_end_fast_and_later_ones_instantly()
    {
        await using var server = await FakeJwksServer.StartAsync();
        server.Behavior = Hang;
        var key = FakeJwksServer.NewKey("k1");
        await using var api = new JwksApi(server, TimeSpan.FromMilliseconds(500), TimeSpan.FromSeconds(30));
        var client = api.CreateClient();
        var token = api.Token(key, server.BaseUrl);

        var sw = Stopwatch.StartNew();
        (await Get(client, "/api/me", token)).ShouldBe(HttpStatusCode.Unauthorized);
        sw.Elapsed.ShouldBeLessThan(TimeSpan.FromSeconds(4));

        sw.Restart();
        var many = await Task.WhenAll(Enumerable.Range(0, 100).Select(i => Get(client, "/api/me", token)));
        sw.Elapsed.ShouldBeLessThan(TimeSpan.FromSeconds(3));
        many.ShouldAllBe(s => s == HttpStatusCode.Unauthorized);
        server.Calls.ShouldBe(1);
        (await Get(client, "/health", token)).ShouldNotBe(HttpStatusCode.Unauthorized); // health is anonymous (the database is fake here: 500 is fine)
    }

    [Fact]
    public async Task Public_endpoints_with_a_bearer_token_are_not_stalled_by_a_hanging_JWKS_after_the_first_attempt()
    {
        await using var server = await FakeJwksServer.StartAsync();
        server.Behavior = Hang;
        var key = FakeJwksServer.NewKey("k1");
        await using var api = new JwksApi(server, TimeSpan.FromMilliseconds(500), TimeSpan.FromSeconds(30));
        var client = api.CreateClient();
        var token = api.Token(key, server.BaseUrl);
        await Get(client, "/health", token); // pays the one timeout
        var sw = Stopwatch.StartNew();
        await Task.WhenAll(Enumerable.Range(0, 50).Select(_ => Get(client, "/health", token)));
        sw.Elapsed.ShouldBeLessThan(TimeSpan.FromSeconds(3));
    }

    [Fact]
    public async Task A_token_signed_with_the_rotated_key_is_accepted_once_the_endpoint_is_back_after_the_back_off()
    {
        await using var server = await FakeJwksServer.StartAsync();
        var a = FakeJwksServer.NewKey("a");
        var b = FakeJwksServer.NewKey("b");
        server.Behavior = server.Serve(FakeJwksServer.JwksOf(a));
        await using var api = new JwksApi(server, TimeSpan.FromSeconds(2), TimeSpan.FromMilliseconds(500));
        var client = api.CreateClient();

        // 404 (profile_missing) proves the token was accepted; 401 means rejected
        (await Get(client, "/api/me", api.Token(a, server.BaseUrl))).ShouldNotBe(HttpStatusCode.Unauthorized);

        Age(api.Cache, TimeSpan.FromMinutes(5));
        server.Behavior = async ctx => { ctx.Response.StatusCode = 500; await ctx.Response.WriteAsync("down"); };
        (await Get(client, "/api/me", api.Token(b, server.BaseUrl))).ShouldBe(HttpStatusCode.Unauthorized);
        (await Get(client, "/api/me", api.Token(a, server.BaseUrl))).ShouldNotBe(HttpStatusCode.Unauthorized); // old key still served while down

        server.Behavior = server.Serve(FakeJwksServer.JwksOf(b));
        await Task.Delay(700);
        (await Get(client, "/api/me", api.Token(b, server.BaseUrl))).ShouldNotBe(HttpStatusCode.Unauthorized);
    }

    [Fact]
    public async Task A_token_signed_by_a_key_the_endpoint_never_publishes_stays_rejected_and_does_not_hammer_the_endpoint()
    {
        await using var server = await FakeJwksServer.StartAsync();
        var a = FakeJwksServer.NewKey("a");
        server.Behavior = server.Serve(FakeJwksServer.JwksOf(a));
        await using var api = new JwksApi(server, TimeSpan.FromSeconds(2), TimeSpan.FromSeconds(30));
        var client = api.CreateClient();
        var rogue = FakeJwksServer.NewKey("a"); // same kid, different key material
        (await Get(client, "/api/me", api.Token(a, server.BaseUrl))).ShouldNotBe(HttpStatusCode.Unauthorized);
        for (var i = 0; i < 20; i++)
            (await Get(client, "/api/me", api.Token(rogue, server.BaseUrl))).ShouldBe(HttpStatusCode.Unauthorized);
        server.Calls.ShouldBe(1);
    }
}

// ---------------------------------------------------------------------------------------------------------------
// BUG-0018: sample jobs seeded once across hosts, and never half a set
// ---------------------------------------------------------------------------------------------------------------
public class BUGFIX_Bug0018_SeedLockAttackTests
{
    private sealed class FakeAuthAdmin : ISupabaseAdminClient
    {
        private readonly Dictionary<string, Guid> _byPhone = [];
        private readonly object _gate = new();
        public Task<Guid> CreateConfirmedPhoneUserAsync(string phone, CancellationToken ct)
        {
            lock (_gate) { var id = Guid.NewGuid(); _byPhone[phone] = id; return Task.FromResult(id); }
        }
        public Task<Guid?> FindUserIdByPhoneAsync(string phone, CancellationToken ct)
        {
            lock (_gate) return Task.FromResult<Guid?>(_byPhone.TryGetValue(phone, out var id) ? id : null);
        }
    }

    private sealed class Host(string cs, FakeAuthAdmin admin) : WebApplicationFactory<Program>
    {
        protected override void ConfigureWebHost(IWebHostBuilder builder)
        {
            builder.UseEnvironment("Test");
            builder.ConfigureAppConfiguration((_, config) => config.AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["ConnectionStrings:Default"] = cs,
                ["Supabase:Url"] = "http://test.local",
                ["Supabase:JwtSecret"] = TestAuth.Secret,
                ["Database:MigrateOnStartup"] = "false",
                ["Seed:Enabled"] = "false",
            }));
            builder.ConfigureServices(s => { s.RemoveAll<ISupabaseAdminClient>(); s.AddSingleton<ISupabaseAdminClient>(admin); });
        }
    }

    private static async Task RunSteps(string cs, FakeAuthAdmin admin, params Type[] steps)
    {
        await using var host = new Host(cs, admin);
        using var scope = host.Services.CreateScope();
        foreach (var t in steps)
            await scope.ServiceProvider.GetServices<IDevSeedStep>().Single(s => s.GetType() == t).SeedAsync(default);
    }

    private static async Task<long> Count(string cs, string sql)
    {
        await using var c = new NpgsqlConnection(cs);
        await c.OpenAsync();
        return (long)(await new NpgsqlCommand(sql, c).ExecuteScalarAsync())!;
    }

    private static async Task Exec(string cs, string sql)
    {
        await using var c = new NpgsqlConnection(cs);
        await c.OpenAsync();
        await new NpgsqlCommand(sql, c).ExecuteNonQueryAsync();
    }

    private static async Task<(TestDatabase Db, FakeAuthAdmin Admin)> Prepared()
    {
        var db = new TestDatabase();
        await db.StartAsync();
        var admin = new FakeAuthAdmin();
        await using (var host = new Host(db.GetConnectionString(), admin))
        {
            using var scope = host.Services.CreateScope();
            await scope.ServiceProvider.GetRequiredService<AppDbContext>().Database.MigrateAsync();
        }
        await RunSteps(db.GetConnectionString(), admin, typeof(SeedDevUsersStep), typeof(SeedDevWorkersStep));
        return (db, admin);
    }

    [Fact]
    public async Task Twelve_hosts_starting_at_once_leave_exactly_one_sample_set_and_repeats_change_nothing()
    {
        var (db, admin) = await Prepared();
        try
        {
            var cs = db.GetConnectionString();
            var gate = new TaskCompletionSource();
            var runs = Enumerable.Range(0, 12).Select(_ => Task.Run(async () => { await gate.Task; await RunSteps(cs, admin, typeof(SeedDevSampleJobsStep)); })).ToArray();
            gate.SetResult();
            await Task.WhenAll(runs);
            (await Count(cs, "SELECT count(*) FROM app.jobs")).ShouldBe(3);
            (await Count(cs, "SELECT count(*) FROM app.bids")).ShouldBe(3);
            (await Count(cs, "SELECT count(DISTINCT number) FROM app.jobs")).ShouldBe(3);
            (await Count(cs, "SELECT count(*) FROM pg_locks WHERE locktype = 'advisory' AND database = (SELECT oid FROM pg_database WHERE datname = current_database())")).ShouldBe(0, "the lock is released with the transaction");

            for (var i = 0; i < 3; i++) await RunSteps(cs, admin, typeof(SeedDevSampleJobsStep));
            (await Count(cs, "SELECT count(*) FROM app.jobs")).ShouldBe(3);
            (await Count(cs, "SELECT count(*) FROM app.bids")).ShouldBe(3);
        }
        finally { await db.DisposeAsync(); }
    }

    [Fact]
    public async Task Full_startup_seeding_by_several_hosts_at_once_leaves_one_set_of_everything()
    {
        var db = new TestDatabase();
        await db.StartAsync();
        try
        {
            var cs = db.GetConnectionString();
            var admin = new FakeAuthAdmin();
            await using (var host = new Host(cs, admin)) { using var s = host.Services.CreateScope(); await s.ServiceProvider.GetRequiredService<AppDbContext>().Database.MigrateAsync(); }
            // users and workers steps are idempotent by phone through the shared fake admin; only the jobs step is under the lock
            await RunSteps(cs, admin, typeof(SeedDevUsersStep), typeof(SeedDevWorkersStep));
            var runs = Enumerable.Range(0, 8).Select(_ => Task.Run(() => RunSteps(cs, admin, typeof(SeedDevUsersStep), typeof(SeedDevWorkersStep), typeof(SeedDevSampleJobsStep)))).ToArray();
            await Task.WhenAll(runs);
            (await Count(cs, "SELECT count(*) FROM app.jobs")).ShouldBe(3);
            (await Count(cs, "SELECT count(*) FROM app.bids")).ShouldBe(3);
        }
        finally { await db.DisposeAsync(); }
    }

    [Fact]
    public async Task A_seeder_killed_while_it_inserts_leaves_no_partial_set_releases_the_lock_and_the_next_run_completes()
    {
        var (db, admin) = await Prepared();
        try
        {
            var cs = db.GetConnectionString();
            // slow down the bids insert so the kill lands after the jobs rows were written inside the transaction
            await Exec(cs, "create function app.qa18_slow() returns trigger language plpgsql as $$ begin perform pg_sleep(4); return new; end $$; create trigger qa18_slow before insert on app.bids for each row execute function app.qa18_slow();");

            var victim = Task.Run(async () => await Record.ExceptionAsync(() => RunSteps(cs, admin, typeof(SeedDevSampleJobsStep))));
            // wait until the victim sleeps inside the bids trigger, then kill its backend
            var deadline = DateTime.UtcNow.AddSeconds(30);
            long killed = 0;
            while (DateTime.UtcNow < deadline && killed == 0)
            {
                killed = await Count(cs, "SELECT count(*) FROM (SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE wait_event = 'PgSleep' AND datname = current_database()) x");
                if (killed == 0) await Task.Delay(100);
            }
            killed.ShouldBeGreaterThan(0, "the seeder never reached the slow trigger");
            (await victim).ShouldNotBeNull("the killed seeder must fail, not report success");

            (await Count(cs, "SELECT count(*) FROM app.jobs")).ShouldBe(0, "no partial set after a crash");
            (await Count(cs, "SELECT count(*) FROM app.bids")).ShouldBe(0);
            (await Count(cs, "SELECT count(*) FROM pg_locks WHERE locktype = 'advisory' AND database = (SELECT oid FROM pg_database WHERE datname = current_database())")).ShouldBe(0, "a dead session must not keep the lock");

            await Exec(cs, "drop trigger qa18_slow on app.bids");
            var runs = Enumerable.Range(0, 6).Select(_ => Task.Run(() => RunSteps(cs, admin, typeof(SeedDevSampleJobsStep)))).ToArray();
            await Task.WhenAll(runs);
            (await Count(cs, "SELECT count(*) FROM app.jobs")).ShouldBe(3);
            (await Count(cs, "SELECT count(*) FROM app.bids")).ShouldBe(3);
        }
        finally { await db.DisposeAsync(); }
    }

    [Fact]
    public async Task A_second_host_waiting_on_a_crashed_first_host_takes_over_and_seeds_once()
    {
        var (db, admin) = await Prepared();
        try
        {
            var cs = db.GetConnectionString();
            await Exec(cs, "create function app.qa18_slow() returns trigger language plpgsql as $$ begin perform pg_sleep(300); return new; end $$; create trigger qa18_slow before insert on app.bids for each row execute function app.qa18_slow();");
            var first = Task.Run(async () => await Record.ExceptionAsync(() => RunSteps(cs, admin, typeof(SeedDevSampleJobsStep))));
            var deadline = DateTime.UtcNow.AddSeconds(120);
            while (DateTime.UtcNow < deadline && await Count(cs, "SELECT count(*) FROM pg_stat_activity WHERE wait_event = 'PgSleep' AND datname = current_database()") == 0)
                await Task.Delay(50);
            (await Count(cs, "SELECT count(*) FROM pg_stat_activity WHERE wait_event = 'PgSleep' AND datname = current_database()")).ShouldBeGreaterThan(0, "the first host must be inside the slow insert before the second one starts (slow machine?)");
            var second = Task.Run(() => RunSteps(cs, admin, typeof(SeedDevSampleJobsStep)));
            var queued = DateTime.UtcNow.AddSeconds(120);
            while (DateTime.UtcNow < queued && await Count(cs, "SELECT count(*) FROM pg_locks WHERE locktype = 'advisory' AND database = (SELECT oid FROM pg_database WHERE datname = current_database()) AND NOT granted") == 0) await Task.Delay(50); // second host waits behind the lock
            (await Count(cs, "SELECT count(*) FROM pg_locks WHERE locktype = 'advisory' AND NOT granted")).ShouldBeGreaterThan(0, "the second host must be queued behind the first host lock before the first is killed");
            await Exec(cs, "drop trigger qa18_slow on app.bids"); // takes effect for the second host; the first is killed next
            await Count(cs, "SELECT count(*) FROM (SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE wait_event = 'PgSleep' AND datname = current_database()) x");
            (await first).ShouldNotBeNull();
            await second;
            (await Count(cs, "SELECT count(*) FROM app.jobs")).ShouldBe(3);
            (await Count(cs, "SELECT count(*) FROM app.bids")).ShouldBe(3);
            (await Count(cs, "SELECT count(DISTINCT number) FROM app.jobs")).ShouldBe(3);
        }
        finally { await db.DisposeAsync(); }
    }

    [Fact]
    public async Task Existing_jobs_of_any_kind_mean_the_step_adds_nothing_even_under_concurrency()
    {
        var (db, admin) = await Prepared();
        try
        {
            var cs = db.GetConnectionString();
            await RunSteps(cs, admin, typeof(SeedDevSampleJobsStep));
            await Exec(cs, "DELETE FROM app.bids; DELETE FROM app.jobs WHERE number > (SELECT min(number) FROM app.jobs)"); // one job left, a "partial" legacy state
            var runs = Enumerable.Range(0, 6).Select(_ => Task.Run(() => RunSteps(cs, admin, typeof(SeedDevSampleJobsStep)))).ToArray();
            await Task.WhenAll(runs);
            (await Count(cs, "SELECT count(*) FROM app.jobs")).ShouldBe(1, "any existing job suppresses seeding, as documented");
        }
        finally { await db.DisposeAsync(); }
    }
}
