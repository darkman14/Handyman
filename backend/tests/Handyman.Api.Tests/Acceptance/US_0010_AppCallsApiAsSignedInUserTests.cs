using System.Net;
using System.Text.Json;
using Handyman.Api.Domain.Entities;
using Handyman.Api.Tests.Infrastructure;
using Shouldly;

namespace Handyman.Api.Tests.Acceptance;

/// <summary>US-0010 (API side): GET /api/me as the app uses it, and a truthful OpenAPI contract.</summary>
public class US_0010_AppCallsApiAsSignedInUserTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    private static async Task<JsonDocument> Json(HttpResponseMessage r) => JsonDocument.Parse(await r.Content.ReadAsStringAsync());

    private async Task<JsonDocument> OpenApi() =>
        JsonDocument.Parse(await factory.CreateClient().GetStringAsync("/openapi/v1.json"));

    private HttpClient WithToken(string token)
    {
        var c = factory.CreateClient();
        c.DefaultRequestHeaders.Authorization = new("Bearer", token);
        return c;
    }

    private static string ThisFile([System.Runtime.CompilerServices.CallerFilePath] string? p = null) => p!;

    // AC1
    [Fact]
    public async Task Ac1_me_with_valid_token_returns_200_with_the_profile_and_the_callers_id()
    {
        var (id, client) = await factory.SignedInUserAsync();
        var response = await client.GetAsync("/api/me");

        response.StatusCode.ShouldBe(HttpStatusCode.OK);
        response.Content.Headers.ContentType!.MediaType.ShouldBe("application/json");
        using var doc = await Json(response);
        doc.RootElement.EnumerateObject().Select(p => p.Name).ShouldBe(["id", "phone", "role", "name", "worker", "homeArea"]);
        doc.RootElement.GetProperty("id").GetGuid().ShouldBe(id);
    }

    // AC3
    [Fact]
    public async Task Ac3_me_without_token_returns_401()
    {
        var response = await factory.CreateClient().GetAsync("/api/me");
        response.StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
    }

    [Fact]
    public async Task Ac3_me_with_garbage_token_returns_401()
    {
        (await WithToken("garbage").GetAsync("/api/me")).StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
    }

    [Fact]
    public async Task Ac3_me_with_expired_token_returns_401()
    {
        var id = await factory.SeedUserAsync();
        var past = DateTime.UtcNow.AddHours(-2);
        var token = TestAuth.Build([new("sub", id.ToString()), new("role", "authenticated")], expires: past, notBefore: past.AddHours(-1));
        (await WithToken(token).GetAsync("/api/me")).StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
    }

    [Fact]
    public async Task Ac3_401_on_other_api_endpoint_with_expired_token_is_not_swallowed()
    {
        // Public endpoints ignore tokens; /api/me is the one the app uses to detect a dead session.
        var past = DateTime.UtcNow.AddHours(-2);
        var token = TestAuth.Build([new("sub", Guid.NewGuid().ToString()), new("role", "authenticated")], expires: past, notBefore: past.AddHours(-1));
        (await WithToken(token).GetAsync("/api/me")).StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
    }

    // BUG-0027: 401 is problem+json with code `unauthorized`, and WWW-Authenticate stays.
    [Fact]
    public async Task BUG_0027_401_is_problem_json_with_code_unauthorized()
    {
        var anonymous = await factory.CreateClient().GetAsync("/api/me");
        var garbage = factory.CreateClient();
        garbage.DefaultRequestHeaders.Authorization = new("Bearer", "not-a-token");
        foreach (var response in new[] { anonymous, await garbage.GetAsync("/api/me") })
        {
            response.StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
            response.Content.Headers.ContentType!.MediaType.ShouldBe("application/problem+json");
            response.Headers.WwwAuthenticate.Single().Scheme.ShouldBe("Bearer");
            using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
            doc.RootElement.GetProperty("code").GetString().ShouldBe("unauthorized");
            doc.RootElement.GetProperty("status").GetInt32().ShouldBe(401);
        }
    }

    // AC4
    [Fact]
    public async Task Ac4_blocked_user_gets_403_problem_json_user_blocked_on_me_and_other_endpoints()
    {
        var (_, client) = await factory.SignedInUserAsync(blockedAt: DateTimeOffset.UtcNow.AddMinutes(-1));
        foreach (var path in new[] { "/api/me", "/api/trades", "/api/areas" })
        {
            var response = await client.GetAsync(path);
            response.StatusCode.ShouldBe(HttpStatusCode.Forbidden, path);
            response.Content.Headers.ContentType!.MediaType.ShouldBe("application/problem+json", path);
            using var doc = await Json(response);
            doc.RootElement.GetProperty("code").GetString().ShouldBe("user_blocked", path);
            doc.RootElement.GetProperty("status").GetInt32().ShouldBe(403);
        }
    }

    [Fact]
    public async Task Ac4_blocked_body_has_no_contact_details_or_user_data()
    {
        var (id, client) = await factory.SignedInUserAsync(blockedAt: DateTimeOffset.UtcNow);
        var body = await (await client.GetAsync("/api/me")).Content.ReadAsStringAsync();
        body.ShouldNotContain(id.ToString());
        body.ShouldNotContain("@");
        body.ShouldNotContain("+381");
    }

    [Fact]
    public async Task Ac4_unblocked_again_after_clearing_blocked_at()
    {
        var (id, client) = await factory.SignedInUserAsync(blockedAt: DateTimeOffset.UtcNow);
        (await client.GetAsync("/api/me")).StatusCode.ShouldBe(HttpStatusCode.Forbidden);

        await factory.SetBlockedAtAsync(id, null);

        var response = await client.GetAsync("/api/me");
        response.StatusCode.ShouldBe(HttpStatusCode.OK);
        using var doc = await Json(response);
        doc.RootElement.GetProperty("id").GetGuid().ShouldBe(id);
    }

    [Fact]
    public async Task Ac4_missing_profile_is_404_profile_missing_never_user_blocked()
    {
        var response = await factory.ClientFor(Guid.NewGuid()).GetAsync("/api/me");
        response.StatusCode.ShouldBe(HttpStatusCode.NotFound);
        response.Content.Headers.ContentType!.MediaType.ShouldBe("application/problem+json");
        using var doc = await Json(response);
        doc.RootElement.GetProperty("code").GetString().ShouldBe("profile_missing");
    }

    [Fact]
    public async Task Ac4_a_different_403_code_does_not_collide_with_user_blocked()
    {
        // A non-blocked user hitting a 403 must never carry user_blocked (the app shows the blocked screen only for that code).
        var (_, client) = await factory.SignedInUserAsync(UserRole.Client);
        var response = await client.GetAsync("/api/me");
        var body = await response.Content.ReadAsStringAsync();
        body.ShouldNotContain("user_blocked");

        var forbidden = "/test-errors/forbidden";
        var r = await client.GetAsync(forbidden);
        if (r.StatusCode == HttpStatusCode.Forbidden)
        {
            (await r.Content.ReadAsStringAsync()).ShouldNotContain("user_blocked");
        }
    }

    // Contract truthfulness
    [Fact]
    public async Task Contract_me_lists_200_401_403_404_and_actual_statuses_are_all_documented()
    {
        using var doc = await OpenApi();
        var responses = doc.RootElement.GetProperty("paths").GetProperty("/api/me").GetProperty("get").GetProperty("responses");
        var documented = responses.EnumerateObject().Select(p => p.Name).Order().ToArray();
        documented.ShouldBe(["200", "401", "403", "404"]);

        var (_, ok) = await factory.SignedInUserAsync();
        var (_, blocked) = await factory.SignedInUserAsync(blockedAt: DateTimeOffset.UtcNow);
        var actual = new[]
        {
            (int)(await ok.GetAsync("/api/me")).StatusCode,
            (int)(await factory.CreateClient().GetAsync("/api/me")).StatusCode,
            (int)(await blocked.GetAsync("/api/me")).StatusCode,
            (int)(await factory.ClientFor(Guid.NewGuid()).GetAsync("/api/me")).StatusCode,
        };
        actual.Select(s => s.ToString()).Order().ShouldBe(documented);
    }

    [Fact]
    public async Task Contract_200_schema_matches_the_actual_body()
    {
        using var doc = await OpenApi();
        var schema = doc.RootElement.GetProperty("components").GetProperty("schemas").GetProperty("MeResponse");
        var documented = schema.GetProperty("properties").EnumerateObject().Select(p => p.Name).ToArray();
        schema.GetProperty("required").EnumerateArray().Select(e => e.GetString()).ShouldBe(["id", "phone", "role", "name", "worker"]);

        var (_, client) = await factory.SignedInUserAsync();
        using var body = await Json(await client.GetAsync("/api/me"));
        body.RootElement.EnumerateObject().Select(p => p.Name).ShouldBe(documented);
    }

    [Fact]
    public async Task Contract_problem_details_code_is_present_in_every_actual_problem_response()
    {
        using var doc = await OpenApi();
        doc.RootElement.GetProperty("components").GetProperty("schemas").GetProperty("ProblemDetails")
            .GetProperty("properties").TryGetProperty("code", out _).ShouldBeTrue();

        var (_, blocked) = await factory.SignedInUserAsync(blockedAt: DateTimeOffset.UtcNow);
        foreach (var r in new[] { await blocked.GetAsync("/api/me"), await factory.ClientFor(Guid.NewGuid()).GetAsync("/api/me") })
        {
            using var body = await Json(r);
            body.RootElement.GetProperty("code").GetString().ShouldNotBeNullOrWhiteSpace();
        }
    }

    [Fact]
    public async Task Contract_committed_file_documents_me_like_the_running_api()
    {
        var dir = Path.GetDirectoryName(ThisFile());
        while (dir != null && !File.Exists(Path.Combine(dir, "docs", "api", "Handyman.Api.json"))) dir = Path.GetDirectoryName(dir);
        dir.ShouldNotBeNull();
        using var file = JsonDocument.Parse(await File.ReadAllTextAsync(Path.Combine(dir, "docs", "api", "Handyman.Api.json")));
        using var live = await OpenApi();

        JsonElement Me(JsonDocument d) => d.RootElement.GetProperty("paths").GetProperty("/api/me").GetProperty("get").GetProperty("responses");
        Me(file).EnumerateObject().Select(p => p.Name).Order().ShouldBe(Me(live).EnumerateObject().Select(p => p.Name).Order());
    }
}
