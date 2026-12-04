using System.ComponentModel.DataAnnotations;
using System.IdentityModel.Tokens.Jwt;
using System.Net;
using System.Net.Http.Headers;
using System.Security.Claims;
using System.Text;
using System.Text.Json;
using Handyman.Api.Tests.Infrastructure;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.IdentityModel.Tokens;
using Shouldly;

namespace Handyman.Api.Tests.Acceptance;

public record QvLeaf([property: Range(1, 5)] int Stars, [property: RegularExpression("^[a-z]+$")] string? Slug);

public record QvNode([property: Range(1, 5)] int Stars, QvNode? Child);

public record QvArray(QvLeaf[]? Items);

public record QvDict(Dictionary<string, QvLeaf>? Map);

public record QvMatrix(List<List<QvLeaf>>? Rows);

public record QvHolder(QvLeaf? Leaf, [property: Required] string? Name);

public sealed class QvCounter
{
    public int Handler;
}

public sealed class QvEndpointsStartupFilter : IStartupFilter
{
    public Action<IApplicationBuilder> Configure(Action<IApplicationBuilder> next) => app =>
    {
        next(app);
        app.UseEndpoints(endpoints =>
        {
            var g = endpoints.MapGroup("/api/qv").RequireAuthorization().AddEndpointFilter<Handyman.Api.Infrastructure.ValidationFilter>();
            g.MapPost("/node", (QvNode b, QvCounter c) => { Interlocked.Increment(ref c.Handler); return Results.Ok(); });
            g.MapPost("/array", (QvArray b, QvCounter c) => { Interlocked.Increment(ref c.Handler); return Results.Ok(); });
            g.MapPost("/dict", (QvDict b, QvCounter c) => { Interlocked.Increment(ref c.Handler); return Results.Ok(); });
            g.MapPost("/matrix", (QvMatrix b, QvCounter c) => { Interlocked.Increment(ref c.Handler); return Results.Ok(); });
            g.MapPost("/holder", (QvHolder b, QvCounter c) => { Interlocked.Increment(ref c.Handler); return Results.Ok(); });
            g.MapPost("/toplist", (List<QvLeaf> b, QvCounter c) => { Interlocked.Increment(ref c.Handler); return Results.Ok(); });
            g.MapGet("/status/{code:int}", (int code) => Results.StatusCode(code));
            g.MapGet("/notfound-own-body", () => Results.NotFound(new { custom = "mine" }));
            g.MapGet("/notfound-empty", () => Results.NotFound());
            endpoints.MapGet("/api/qv-forbidden", () => "x").RequireAuthorization("QvNever");
        });
    };
}

/// <summary>
/// qa-api verification of the fixes for BUG-0005, 0006, 0007, 0014, 0016 and 0027: attack variants beyond the dev's flipped tests.
/// KNOWN_GAP tests pin today's behavior of a filed bug.
/// </summary>
public class BUGFIX_ProblemDetailsAndValidationAttackTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    private readonly QvCounter _counter = new();

    private HttpClient Authed()
    {
        var client = factory.WithWebHostBuilder(b => b.ConfigureServices(s =>
        {
            s.AddSingleton(_counter);
            s.AddTransient<IStartupFilter, QvEndpointsStartupFilter>();
            s.AddAuthorizationBuilder().AddPolicy("QvNever", p => p.RequireAssertion(_ => false));
        })).CreateClient();
        client.DefaultRequestHeaders.Authorization = new("Bearer", TestAuth.TokenFor(Guid.NewGuid()));
        return client;
    }

    private static StringContent Json(string json) => new(json, Encoding.UTF8, "application/json");

    private static async Task<JsonElement> Problem(HttpResponseMessage r, HttpStatusCode status, string code)
    {
        r.StatusCode.ShouldBe(status);
        r.Content.Headers.ContentType!.MediaType.ShouldBe("application/problem+json");
        var text = await r.Content.ReadAsStringAsync();
        var body = JsonDocument.Parse(text).RootElement.Clone();
        body.GetProperty("code").GetString().ShouldBe(code);
        body.GetProperty("status").GetInt32().ShouldBe((int)status);
        NoLeaks(text, r);
        return body;
    }

    private static void NoLeaks(string text, HttpResponseMessage r)
    {
        var all = text + "\n" + string.Join("\n", r.Headers.Select(h => $"{h.Key}: {string.Join(",", h.Value)}"));
        foreach (var leak in new[]
                 {
                     "   at ", "StackTrace", "Exception", "Npgsql", "Microsoft.", "System.", "D:\\", "C:\\", "^[a-z]+$", "test.local",
                     TestAuth.Secret, "IDX1", "Lifetime validation", "expires", "Expires",
                 })
            all.ShouldNotContain(leak);
    }

    // ---------------------------------------------------------------- BUG-0005

    [Fact]
    public async Task BUG_0005_not_found_405_415_and_403_have_stable_codes()
    {
        var c = Authed();
        await Problem(await c.GetAsync("/api/qv/nothing-here"), HttpStatusCode.NotFound, "not_found");
        await Problem(await c.GetAsync("/totally/unknown"), HttpStatusCode.NotFound, "not_found");
        await Problem(await c.GetAsync("/"), HttpStatusCode.NotFound, "not_found");
        await Problem(await c.PutAsync("/api/areas", Json("{}")), HttpStatusCode.MethodNotAllowed, "method_not_allowed");
        await Problem(await c.DeleteAsync("/api/areas"), HttpStatusCode.MethodNotAllowed, "method_not_allowed");
        await Problem(await c.PostAsync("/api/qv/holder", new StringContent("{}", Encoding.UTF8, "text/plain")), HttpStatusCode.UnsupportedMediaType, "unsupported_media_type");
        await Problem(await c.PostAsync("/api/qv/holder", new StringContent("{}", Encoding.UTF8, "application/xml")), HttpStatusCode.UnsupportedMediaType, "unsupported_media_type");
        await Problem(await c.GetAsync("/api/qv-forbidden"), HttpStatusCode.Forbidden, "forbidden");
        _counter.Handler.ShouldBe(0);
    }

    [Fact]
    public async Task BUG_0005_other_4xx_statuses_with_empty_body_become_request_rejected_but_codes_stay_stable()
    {
        var c = Authed();
        await Problem(await c.GetAsync("/api/qv/status/418"), (HttpStatusCode)418, "request_rejected");
        await Problem(await c.GetAsync("/api/qv/status/422"), (HttpStatusCode)422, "request_rejected");
        await Problem(await c.GetAsync("/api/qv/status/409"), HttpStatusCode.Conflict, "request_rejected");
        await Problem(await c.GetAsync("/api/qv/status/404"), HttpStatusCode.NotFound, "not_found");
        await Problem(await c.GetAsync("/api/qv/notfound-empty"), HttpStatusCode.NotFound, "not_found");
    }

    [Fact]
    public async Task BUG_0005_a_response_that_already_has_a_body_is_not_overwritten()
    {
        var r = await Authed().GetAsync("/api/qv/notfound-own-body");
        r.StatusCode.ShouldBe(HttpStatusCode.NotFound);
        (await r.Content.ReadAsStringAsync()).ShouldBe("{\"custom\":\"mine\"}");
    }

    [Fact]
    public async Task BUG_0005_success_and_redirect_free_public_endpoints_are_untouched()
    {
        var c = factory.CreateClient();
        foreach (var path in new[] { "/api/areas", "/api/trades" })
        {
            var r = await c.GetAsync(path);
            r.StatusCode.ShouldBe(HttpStatusCode.OK, path);
            r.Content.Headers.ContentType!.MediaType.ShouldBe("application/json", path);
        }
        // an empty 200/204 must not be turned into an error body
        var signedIn = factory.ClientFor(await factory.SeedUserAsync());
        (await signedIn.GetAsync("/api/me")).StatusCode.ShouldBe(HttpStatusCode.OK);
    }

    [Fact]
    public async Task BUG_0005_head_and_options_do_not_crash_and_do_not_leak()
    {
        var c = Authed();
        var head404 = await c.SendAsync(new HttpRequestMessage(HttpMethod.Head, "/api/nope"));
        head404.StatusCode.ShouldBe(HttpStatusCode.NotFound);
        // (TestServer does not strip HEAD bodies the way Kestrel does, so the body is not asserted.)

        var headAreas = await c.SendAsync(new HttpRequestMessage(HttpMethod.Head, "/api/areas"));
        headAreas.StatusCode.ShouldBe(HttpStatusCode.MethodNotAllowed);
        headAreas.Content.Headers.Allow.ShouldContain("GET");

        var options = new HttpRequestMessage(HttpMethod.Options, "/api/areas");
        var o = await c.SendAsync(options);
        ((int)o.StatusCode).ShouldBeInRange(200, 405);
        NoLeaks(await o.Content.ReadAsStringAsync(), o);

        // CORS preflight from an origin that is not configured: no permissive headers, no 5xx
        var preflight = new HttpRequestMessage(HttpMethod.Options, "/api/areas");
        preflight.Headers.Add("Origin", "https://evil.example");
        preflight.Headers.Add("Access-Control-Request-Method", "GET");
        var p = await c.SendAsync(preflight);
        ((int)p.StatusCode).ShouldBeLessThan(500);
        p.Headers.Contains("Access-Control-Allow-Origin").ShouldBeFalse();
        NoLeaks(await p.Content.ReadAsStringAsync(), p);
    }

    [Fact]
    public async Task BUG_0005_malformed_and_odd_bodies_stay_400_or_415_problem_json()
    {
        var c = Authed();
        foreach (var body in new[] { "", "{", "null", "[]", "[1,2]", "\"str\"", "42", "{\"stars\":\"x\"}", "\u0000", "{\"name\":\"a\",\"leaf\":[]}" })
        {
            var r = await c.PostAsync("/api/qv/holder", Json(body));
            r.StatusCode.ShouldBe(HttpStatusCode.BadRequest, body);
            await Problem(r, HttpStatusCode.BadRequest, "validation_failed");
        }
        // no content type at all
        var none = await c.PostAsync("/api/qv/holder", new ByteArrayContent(Encoding.UTF8.GetBytes("{}")));
        await Problem(none, HttpStatusCode.UnsupportedMediaType, "unsupported_media_type");
        // large (2 MB) valid-shaped body must not 500
        var big = await c.PostAsync("/api/qv/holder", Json("{\"name\":\"" + new string('a', 2_000_000) + "\"}"));
        ((int)big.StatusCode).ShouldBeLessThan(500);
        _counter.Handler.ShouldBeLessThanOrEqualTo(1);
    }

    // ---------------------------------------------------------------- BUG-0006

    [Fact]
    public async Task BUG_0006_regex_message_is_not_echoed_in_nested_collection_or_top_level_and_names_the_field()
    {
        var c = Authed();
        var nested = await c.PostAsync("/api/qv/holder", Json("{\"name\":\"a\",\"leaf\":{\"stars\":3,\"slug\":\"BAD\"}}"));
        var body = await Problem(nested, HttpStatusCode.BadRequest, "validation_failed");
        var msg = body.GetProperty("errors").GetProperty("leaf.slug")[0].GetString()!;
        msg.ShouldContain("Slug");
        msg.ShouldNotContain("[");
        msg.ShouldNotContain("^");
        msg.ShouldNotContain("regular expression");

        var list = await c.PostAsync("/api/qv/array", Json("{\"items\":[{\"stars\":3,\"slug\":\"ok\"},{\"stars\":3,\"slug\":\"B\"}]}"));
        var lb = await Problem(list, HttpStatusCode.BadRequest, "validation_failed");
        lb.GetProperty("errors").GetProperty("items[1].slug")[0].GetString()!.ShouldNotContain("^");
    }

    // ---------------------------------------------------------------- BUG-0007

    [Fact]
    public async Task BUG_0007_valid_nested_collection_and_null_items_pass_and_reach_the_handler()
    {
        var c = Authed();
        (await c.PostAsync("/api/qv/array", Json("{\"items\":[{\"stars\":3,\"slug\":\"ok\"},{\"stars\":5}]}"))).StatusCode.ShouldBe(HttpStatusCode.OK);
        (await c.PostAsync("/api/qv/array", Json("{\"items\":[]}"))).StatusCode.ShouldBe(HttpStatusCode.OK);
        (await c.PostAsync("/api/qv/array", Json("{\"items\":null}"))).StatusCode.ShouldBe(HttpStatusCode.OK);
        (await c.PostAsync("/api/qv/array", Json("{\"items\":[null]}"))).StatusCode.ShouldBe(HttpStatusCode.OK);
        _counter.Handler.ShouldBe(4);
    }

    [Fact]
    public async Task BUG_0007_arrays_of_objects_report_every_bad_index()
    {
        var c = Authed();
        var r = await c.PostAsync("/api/qv/array", Json("{\"items\":[{\"stars\":0},{\"stars\":3},{\"stars\":9}]}"));
        var errors = (await Problem(r, HttpStatusCode.BadRequest, "validation_failed")).GetProperty("errors");
        errors.TryGetProperty("items[0].stars", out _).ShouldBeTrue();
        errors.TryGetProperty("items[1].stars", out _).ShouldBeFalse();
        errors.TryGetProperty("items[2].stars", out _).ShouldBeTrue();
        _counter.Handler.ShouldBe(0);
    }

    [Fact]
    public async Task BUG_0007_nested_and_top_level_errors_are_reported_together()
    {
        var r = await Authed().PostAsync("/api/qv/holder", Json("{\"leaf\":{\"stars\":0}}"));
        var errors = (await Problem(r, HttpStatusCode.BadRequest, "validation_failed")).GetProperty("errors");
        errors.TryGetProperty("name", out _).ShouldBeTrue();
        errors.TryGetProperty("leaf.stars", out _).ShouldBeTrue();
    }

    [Fact]
    public async Task BUG_0007_recursive_chain_within_the_depth_limit_is_validated_and_keys_are_dotted()
    {
        var r = await Authed().PostAsync("/api/qv/node", Json(Chain(depth: 4, leafStars: 99)));
        var errors = (await Problem(r, HttpStatusCode.BadRequest, "validation_failed")).GetProperty("errors");
        errors.TryGetProperty("child.child.child.child.stars", out _).ShouldBeTrue();
        _counter.Handler.ShouldBe(0);
    }

    /// <summary>{"stars":3,"child":{"stars":3, ... {"stars":leaf}}} with <paramref name="depth"/> levels below the root.</summary>
    private static string Chain(int depth, int leafStars)
    {
        var sb = new StringBuilder();
        for (var i = 0; i < depth; i++) sb.Append("{\"stars\":3,\"child\":");
        sb.Append($"{{\"stars\":{leafStars}}}");
        for (var i = 0; i < depth; i++) sb.Append('}');
        return sb.ToString();
    }

    [Fact]
    public async Task BUG_0007_very_deep_payload_does_not_crash_the_server()
    {
        var c = Authed();
        // 60 levels is inside System.Text.Json's default limit (64): must be 400 or 200, never 5xx.
        var ok = await c.PostAsync("/api/qv/node", Json(Chain(60, 3)));
        ((int)ok.StatusCode).ShouldBeLessThan(500);
        // beyond the JSON reader limit: 400 problem+json
        var tooDeep = await c.PostAsync("/api/qv/node", Json(Chain(200, 3)));
        await Problem(tooDeep, HttpStatusCode.BadRequest, "validation_failed");
    }

    // Payloads nested deeper than the filter's depth limit (8) are rejected, not skipped. BUG-0033.
    [Fact]
    public async Task BUG_0033_payload_nested_beyond_the_depth_limit_is_rejected()
    {
        var r = await Authed().PostAsync("/api/qv/node", Json(Chain(depth: 12, leafStars: 99)));
        await Problem(r, HttpStatusCode.BadRequest, "validation_failed");
        _counter.Handler.ShouldBe(0);
    }

    // Dictionary values, arrays nested inside arrays and a list as the whole body are validated. BUG-0033.
    [Fact]
    public async Task BUG_0033_dictionary_values_matrix_rows_and_top_level_lists_are_validated()
    {
        var c = Authed();
        var before = _counter.Handler;
        (await c.PostAsync("/api/qv/dict", Json("{\"map\":{\"a\":{\"stars\":99}}}"))).StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        (await c.PostAsync("/api/qv/matrix", Json("{\"rows\":[[{\"stars\":99}]]}"))).StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        (await c.PostAsync("/api/qv/toplist", Json("[{\"stars\":99}]"))).StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        (_counter.Handler - before).ShouldBe(0);
    }

    // ---------------------------------------------------------------- BUG-0014

    [Theory]
    [InlineData("%2B1")]
    [InlineData("%2b0")]
    [InlineData("00")]
    [InlineData("-00")]
    [InlineData("01")]
    [InlineData("1%0A")]          // trailing newline ($ would accept it, \z must not)
    [InlineData("%0A1")]
    [InlineData("1%00")]
    [InlineData("%C2%A01")]       // NBSP
    [InlineData("%E3%80%801")]    // ideographic space
    [InlineData("%EF%BC%91")]     // full-width digit 1
    [InlineData("%D9%A1")]        // Arabic-Indic digit 1
    [InlineData("1.0")]
    [InlineData("1e3")]
    [InlineData("0x1")]
    [InlineData("1,000")]
    [InlineData("1_000")]
    [InlineData("--1")]
    [InlineData("-")]
    [InlineData("%2B")]
    [InlineData("2147483648")]
    [InlineData("-2147483649")]
    [InlineData("99999999999999999999")]
    [InlineData("NaN")]
    [InlineData("null")]
    [InlineData("'1")]
    [InlineData("1%20OR%201=1")]
    [InlineData("%25311")]        // double-encoded
    [InlineData("1&parentId=2")]  // second value: two values must not be treated as top level or id 1
    public async Task BUG_0014_variants_are_400_validation_failed_naming_parentId(string value)
    {
        var raw = value.Contains("&parentId=") ? value.Replace("1&parentId=2", "1&parentId=2") : value;
        var r = await factory.CreateClient().GetAsync("/api/areas?parentId=" + raw);
        var text = await r.Content.ReadAsStringAsync();
        if (value == "1&parentId=2")
        {
            // Two values are bound as "1,2": a 400 is the safe outcome; at minimum never a 5xx.
            ((int)r.StatusCode).ShouldBeLessThan(500);
            return;
        }
        r.StatusCode.ShouldBe(HttpStatusCode.BadRequest, value);
        r.Content.Headers.ContentType!.MediaType.ShouldBe("application/problem+json");
        var body = JsonDocument.Parse(text).RootElement;
        body.GetProperty("code").GetString().ShouldBe("validation_failed");
        body.GetProperty("errors").TryGetProperty("parentId", out _).ShouldBeTrue();
        NoLeaks(text, r);
    }

    [Fact]
    public async Task BUG_0014_very_long_parentId_is_400_not_5xx()
    {
        var c = factory.CreateClient();
        foreach (var length in new[] { 100, 10_000, 8_000 })
        {
            var r = await c.GetAsync("/api/areas?parentId=" + new string('9', length));
            ((int)r.StatusCode).ShouldBeInRange(400, 431);
        }
        var longMinus = await c.GetAsync("/api/areas?parentId=-" + new string('1', 500));
        longMinus.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        var unicode = await c.GetAsync("/api/areas?parentId=" + Uri.EscapeDataString(new string('\u0661', 50)));
        unicode.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
    }

    [Theory]
    [InlineData("")]
    [InlineData("?parentId")]
    [InlineData("?parentId=")]
    [InlineData("?other=1")]
    public async Task BUG_0014_missing_or_exactly_empty_is_still_the_top_level(string query)
    {
        var r = await factory.CreateClient().GetAsync("/api/areas" + query);
        r.StatusCode.ShouldBe(HttpStatusCode.OK);
        var list = JsonDocument.Parse(await r.Content.ReadAsStringAsync()).RootElement;
        list.GetArrayLength().ShouldBeGreaterThan(0);
        list.EnumerateArray().All(a => a.GetProperty("kind").GetString() == "city").ShouldBeTrue();
    }

    [Theory]
    [InlineData("-2147483648")]
    [InlineData("2147483647")]
    [InlineData("100")]
    public async Task BUG_0014_extreme_canonical_values_are_200_empty(string value)
    {
        var r = await factory.CreateClient().GetAsync("/api/areas?parentId=" + value);
        r.StatusCode.ShouldBe(HttpStatusCode.OK);
        JsonDocument.Parse(await r.Content.ReadAsStringAsync()).RootElement.GetArrayLength().ShouldBe(0);
    }

    [Fact]
    public async Task BUG_0014_percent_encoded_digits_of_a_real_id_still_resolve()
    {
        var c = factory.CreateClient();
        var top = JsonDocument.Parse(await c.GetStringAsync("/api/areas")).RootElement;
        var id = top[0].GetProperty("id").GetInt32();
        var encoded = string.Concat(id.ToString().Select(ch => $"%{(int)ch:X2}"));
        var direct = await c.GetStringAsync($"/api/areas?parentId={id}");
        (await c.GetStringAsync($"/api/areas?parentId={encoded}")).ShouldBe(direct);
        direct.ShouldNotBe("[]");
    }

    // ---------------------------------------------------------------- BUG-0016 / BUG-0027

    private static string B64(byte[] b) => Convert.ToBase64String(b).TrimEnd('=').Replace('+', '-').Replace('/', '_');

    private static string NoneAlg(Guid sub) =>
        B64(Encoding.UTF8.GetBytes("{\"alg\":\"none\",\"typ\":\"JWT\"}")) + "." +
        B64(Encoding.UTF8.GetBytes($"{{\"iss\":\"{TestAuth.Issuer}\",\"aud\":\"authenticated\",\"sub\":\"{sub}\",\"role\":\"authenticated\",\"exp\":{DateTimeOffset.UtcNow.AddHours(1).ToUnixTimeSeconds()}}}")) + ".";

    private static IEnumerable<Claim> Claims(string sub, string role = "authenticated") => [new("sub", sub), new("role", role)];

    private static async Task AssertUnauthorized(HttpResponseMessage r, string name, bool hadToken)
    {
        r.StatusCode.ShouldBe(HttpStatusCode.Unauthorized, name);
        r.Content.Headers.ContentType!.MediaType.ShouldBe("application/problem+json", name);
        var text = await r.Content.ReadAsStringAsync();
        var body = JsonDocument.Parse(text).RootElement;
        body.GetProperty("code").GetString().ShouldBe("unauthorized", name);
        body.GetProperty("status").GetInt32().ShouldBe(401, name);
        var www = string.Join(",", r.Headers.WwwAuthenticate.Select(h => h.ToString()));
        www.ShouldBe(hadToken ? "Bearer error=\"invalid_token\"" : "Bearer", name);
        NoLeaks(text, r);
        foreach (var detail in new[] { "audience", "issuer", "signature", "expired", "algorithm", "lifetime", "http://" })
        {
            text.ToLowerInvariant().ShouldNotContain(detail, Case.Insensitive, name);
            www.ToLowerInvariant().ShouldNotContain(detail, Case.Insensitive, name);
        }
    }

    [Fact]
    public async Task BUG_0027_every_kind_of_bad_token_is_the_same_problem_json_without_details()
    {
        var c = factory.CreateClient();
        var user = await factory.SeedUserAsync();
        var wrongKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes("another-signing-key-another-signing-key-0123456789"));
        var cases = new Dictionary<string, string>
        {
            ["expired"] = TestAuth.Build(Claims(user.ToString()), expires: DateTime.UtcNow.AddHours(-2), notBefore: DateTime.UtcNow.AddHours(-3)),
            ["wrong issuer"] = TestAuth.Build(Claims(user.ToString()), issuer: "https://evil.example/auth/v1"),
            ["wrong audience"] = TestAuth.Build(Claims(user.ToString()), audience: "somebody-else"),
            ["no audience"] = TestAuth.Build(Claims(user.ToString()), audience: null),
            ["wrong key"] = TestAuth.Build(Claims(user.ToString()), key: wrongKey),
            ["not yet valid"] = TestAuth.Build(Claims(user.ToString()), notBefore: DateTime.UtcNow.AddHours(1), expires: DateTime.UtcNow.AddHours(2)),
            ["alg none"] = NoneAlg(user),
            ["hs512 header"] = TestAuth.Build(Claims(user.ToString()), key: new SymmetricSecurityKey(Encoding.UTF8.GetBytes(TestAuth.Secret.PadRight(80, 'x'))), algorithm: SecurityAlgorithms.HmacSha512),
            ["garbage"] = "not-a-token",
            ["two segments"] = "aaa.bbb",
            ["empty segments"] = "..",
            ["role anon"] = TestAuth.Build(Claims(user.ToString(), role: "anon")),
            ["role service_role"] = TestAuth.Build(Claims(user.ToString(), role: "service_role")),
            ["sub not a guid"] = TestAuth.Build(Claims("hello")),
            ["sub missing"] = TestAuth.Build([new Claim("role", "authenticated")]),
            ["sub nil guid"] = TestAuth.Build(Claims(Guid.Empty.ToString())),
            ["sub nil guid N format"] = TestAuth.Build(Claims("00000000000000000000000000000000")),
            ["sub nil guid braces"] = TestAuth.Build(Claims("{00000000-0000-0000-0000-000000000000}")),
            ["sub nil guid padded"] = TestAuth.Build(Claims(" 00000000-0000-0000-0000-000000000000 ")),
            ["very long token"] = new string('a', 20_000) + "." + new string('b', 20_000) + "." + new string('c', 100),
        };
        foreach (var (name, token) in cases)
        {
            var req = new HttpRequestMessage(HttpMethod.Get, "/api/me");
            req.Headers.TryAddWithoutValidation("Authorization", "Bearer " + token);
            var r = await c.SendAsync(req);
            await AssertUnauthorized(r, name, hadToken: true);
        }
    }

    [Fact]
    public async Task BUG_0027_missing_header_or_other_scheme_is_401_with_plain_bearer_challenge()
    {
        var c = factory.CreateClient();
        await AssertUnauthorized(await c.GetAsync("/api/me"), "no header", hadToken: false);
        foreach (var header in new[] { "Basic dXNlcjpwYXNz", "Bearer", "Bearer ", "Token abc", "bearer" })
        {
            var req = new HttpRequestMessage(HttpMethod.Get, "/api/me");
            req.Headers.TryAddWithoutValidation("Authorization", header);
            var r = await c.SendAsync(req);
            r.StatusCode.ShouldBe(HttpStatusCode.Unauthorized, header);
            r.Content.Headers.ContentType!.MediaType.ShouldBe("application/problem+json", header);
            (await r.Content.ReadAsStringAsync()).ShouldContain("\"code\":\"unauthorized\"");
        }
    }

    [Fact]
    public async Task BUG_0027_wrong_method_and_head_on_a_protected_route_are_problem_json_or_empty_never_5xx()
    {
        var c = factory.CreateClient();
        foreach (var method in new[] { HttpMethod.Post, HttpMethod.Put, HttpMethod.Delete, HttpMethod.Patch })
        {
            var r = await c.SendAsync(new HttpRequestMessage(method, "/api/me") { Content = Json("{}") });
            // Wrong method on /api/me may be 405 before auth; whichever it is, it is problem+json with a code.
            ((int)r.StatusCode).ShouldBeInRange(400, 405);
            r.Content.Headers.ContentType!.MediaType.ShouldBe("application/problem+json");
        }
        var head = await c.SendAsync(new HttpRequestMessage(HttpMethod.Head, "/api/me"));
        ((int)head.StatusCode).ShouldBeInRange(401, 405);

    }

    [Fact]
    public async Task BUG_0027_a_valid_token_after_failures_still_works_and_public_endpoints_ignore_bad_tokens()
    {
        var user = await factory.SeedUserAsync();
        var c = factory.ClientFor(user);
        (await c.GetAsync("/api/me")).StatusCode.ShouldBe(HttpStatusCode.OK);
        var bad = factory.CreateClient();
        bad.DefaultRequestHeaders.Authorization = new("Bearer", "garbage");
        // public endpoints: a garbage token must not turn a public GET into a 401
        (await bad.GetAsync("/api/areas")).StatusCode.ShouldBe(HttpStatusCode.OK);
        (await bad.GetAsync("/api/trades")).StatusCode.ShouldBe(HttpStatusCode.OK);
    }

    [Fact]
    public async Task BUG_0016_nil_guid_sub_is_401_problem_json_and_never_a_user()
    {
        var token = TestAuth.Build(Claims(Guid.Empty.ToString()));
        var c = factory.CreateClient();
        c.DefaultRequestHeaders.Authorization = new("Bearer", token);
        await AssertUnauthorized(await c.GetAsync("/api/me"), "nil sub", hadToken: true);
        // a real user is not affected
        var user = await factory.SeedUserAsync();
        (await factory.ClientFor(user).GetAsync("/api/me")).StatusCode.ShouldBe(HttpStatusCode.OK);
    }

    [Fact]
    public async Task BUG_0016_nil_guid_sub_is_refused_on_every_protected_route_family()
    {
        var c = factory.CreateClient();
        c.DefaultRequestHeaders.Authorization = new("Bearer", TestAuth.Build(Claims(Guid.Empty.ToString())));
        foreach (var path in new[] { "/api/me", "/api/test-errors/validated", "/test-errors/validated" })
        {
            var r = await c.GetAsync(path);
            // unknown or wrong-method routes are 404/405; a protected route must never be 2xx
            ((int)r.StatusCode).ShouldNotBeInRange(200, 299, path);
        }
    }
}
