using System.Net;
using System.Text.Json;
using System.Text.RegularExpressions;
using Handyman.Api.Data;
using Handyman.Api.Data.Seed;
using Handyman.Api.Domain.Entities;
using Handyman.Api.Tests.Infrastructure;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Shouldly;

namespace Handyman.Api.Tests.Acceptance;

/// <summary>US-0021 API side: a signed-in caller with no app.users row gets 404 profile_missing and nothing is created.</summary>
public class US_0021_NewUserGoesToOnboardingTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    private static async Task<string?> CodeOf(HttpResponseMessage response)
    {
        response.Content.Headers.ContentType!.MediaType.ShouldBe("application/problem+json");
        using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        return doc.RootElement.TryGetProperty("code", out var c) ? c.GetString() : null;
    }

    private async Task<int> UserCountAsync()
    {
        using var scope = factory.Services.CreateScope();
        return await scope.ServiceProvider.GetRequiredService<AppDbContext>().Users.CountAsync();
    }

    [Fact]
    public async Task Ac1_ac2_me_for_a_caller_without_profile_is_404_profile_missing_problem_json()
    {
        var client = factory.ClientFor(Guid.NewGuid());

        var response = await client.GetAsync("/api/me");

        response.StatusCode.ShouldBe(HttpStatusCode.NotFound);
        (await CodeOf(response)).ShouldBe("profile_missing");
    }

    [Fact]
    public async Task Ac1_repeated_me_calls_stay_404_and_create_no_profile()
    {
        var id = Guid.NewGuid();
        var client = factory.ClientFor(id);
        var before = await UserCountAsync();

        for (var i = 0; i < 3; i++)
        {
            var response = await client.GetAsync("/api/me");
            response.StatusCode.ShouldBe(HttpStatusCode.NotFound);
            (await CodeOf(response)).ShouldBe("profile_missing");
        }

        (await UserCountAsync()).ShouldBe(before);
        using var scope = factory.Services.CreateScope();
        (await scope.ServiceProvider.GetRequiredService<AppDbContext>().Users.AnyAsync(u => u.Id == id)).ShouldBeFalse();
    }

    [Fact]
    public async Task Ac3_nothing_is_saved_for_a_caller_who_only_loaded_me_and_left()
    {
        var before = await UserCountAsync();
        await factory.ClientFor(Guid.NewGuid()).GetAsync("/api/me");
        (await UserCountAsync()).ShouldBe(before);
    }

    [Fact]
    public async Task Ac4_caller_with_a_profile_gets_200()
    {
        var (id, client) = await factory.SignedInUserAsync();

        var response = await client.GetAsync("/api/me");

        response.StatusCode.ShouldBe(HttpStatusCode.OK);
        using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        doc.RootElement.GetProperty("id").GetGuid().ShouldBe(id);
    }

    [Fact]
    public async Task Ac4_profile_created_while_onboarding_is_open_makes_me_return_200_afterwards()
    {
        var id = Guid.NewGuid();
        var client = factory.ClientFor(id);
        (await client.GetAsync("/api/me")).StatusCode.ShouldBe(HttpStatusCode.NotFound);

        await factory.SeedUserAsync(id);

        (await client.GetAsync("/api/me")).StatusCode.ShouldBe(HttpStatusCode.OK);
    }

    [Fact]
    public async Task Ac5_blocked_user_gets_403_user_blocked_not_profile_missing_and_can_be_unblocked()
    {
        var (id, client) = await factory.SignedInUserAsync(blockedAt: DateTimeOffset.UtcNow.AddDays(-1));

        var blocked = await client.GetAsync("/api/me");
        blocked.StatusCode.ShouldBe(HttpStatusCode.Forbidden);
        (await CodeOf(blocked)).ShouldBe("user_blocked");

        await factory.SetBlockedAtAsync(id, null);
        (await client.GetAsync("/api/me")).StatusCode.ShouldBe(HttpStatusCode.OK);
    }

    [Fact]
    public async Task Ac5_missing_token_is_401_not_profile_missing()
    {
        var response = await factory.CreateClient().GetAsync("/api/me");
        response.StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
        (await CodeOf(response)).ShouldNotBe("profile_missing");
    }

    [Fact]
    public void Prerequisite_no_profile_numbers_are_not_seeded_and_are_in_the_otp_allow_list()
    {
        var seeded = DevUsers.All.Select(u => DevUsers.NormalizePhone(u.Phone)).ToList();
        foreach (var phone in new[] { "+381600000301", "+381600000302", "+381600000303" })
        {
            DevUsers.NoProfileTestPhones.ShouldContain(phone);
            seeded.ShouldNotContain(phone);
        }
        DevUsers.NoProfileTestPhones.Count.ShouldBe(3);

        var dir = new DirectoryInfo(AppContext.BaseDirectory);
        while (dir is not null && !File.Exists(Path.Combine(dir.FullName, "supabase", "config.toml"))) dir = dir.Parent;
        var toml = File.ReadAllText(Path.Combine(dir!.FullName, "supabase", "config.toml"));
        foreach (var digits in new[] { "381600000301", "381600000302", "381600000303" })
            Regex.IsMatch(toml, $@"(?m)^\s*{digits}\s*=\s*""123456""").ShouldBeTrue(digits);
    }
}
