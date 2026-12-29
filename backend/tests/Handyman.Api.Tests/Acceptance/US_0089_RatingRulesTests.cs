using System.Net;
using System.Text.Json;
using Handyman.Api.Domain.Entities;
using Handyman.Api.Tests.Infrastructure;
using Microsoft.EntityFrameworkCore;
using Shouldly;
using static Handyman.Api.Tests.Acceptance.CancelScene;

namespace Handyman.Api.Tests.Acceptance;

/// <summary>US-0089: caller, job, state and body rules for POST /api/jobs/{id}/rating. Every test builds its own data.</summary>
public class US_0089_RatingRulesTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    private static async Task<JsonElement> Field(HttpResponseMessage r, string field)
    {
        var raw = await r.Content.ReadAsStringAsync();
        r.StatusCode.ShouldBe(HttpStatusCode.BadRequest, raw);
        var body = JsonDocument.Parse(raw).RootElement;
        body.GetProperty("code").GetString().ShouldBe("validation_failed");
        body.GetProperty("errors").TryGetProperty(field, out var messages).ShouldBeTrue(raw);
        return messages;
    }

    // ---- AC1 ----

    [Fact]
    public async Task AC1_No_token_is_401()
    {
        var s = await CancelScene.Done(factory);
        var response = await factory.CreateClient().PostAsync($"/api/jobs/{s.Job}/rating", new StringContent("{}", System.Text.Encoding.UTF8, "application/json"));
        response.StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
    }

    [Fact]
    public async Task AC1_Blocked_caller_gets_403_user_blocked_even_with_a_bad_body()
    {
        var s = await CancelScene.Done(factory);
        await factory.SetBlockedAtAsync(s.Ana.Id, DateTimeOffset.UtcNow);
        await Problem(await s.RateRaw(s.Ana, """{"stars":99}"""), HttpStatusCode.Forbidden, "user_blocked");
        (await s.RatingsOf()).ShouldBeEmpty();
    }

    [Fact]
    public async Task AC1_No_profile_gets_404_profile_missing_even_with_a_bad_body()
    {
        var s = await CancelScene.Done(factory);
        var ghost = new Actor(Guid.NewGuid(), factory.ClientFor(Guid.NewGuid()), "");
        await Problem(await s.RateRaw(ghost, """{"stars":"x"}"""), HttpStatusCode.NotFound, "profile_missing");
    }

    [Fact]
    public async Task AC1_Admin_gets_403_not_allowed_even_with_a_bad_body()
    {
        var s = await CancelScene.Done(factory);
        var admin = await s.NewUser(UserRole.Admin);
        await Problem(await s.RateRaw(admin, """{"stars":0}"""), HttpStatusCode.Forbidden, "not_allowed");
        (await s.RatingsOf()).ShouldBeEmpty();
    }

    // ---- AC2 ----

    [Theory]
    [InlineData("""{"comment":"x"}""")]
    [InlineData("""{"stars":null}""")]
    [InlineData("""{"stars":0}""")]
    [InlineData("""{"stars":6}""")]
    [InlineData("""{"stars":-1}""")]
    [InlineData("""{"stars":4.5}""")]
    [InlineData("""{"stars":4.0}""")]
    [InlineData("""{"stars":"4"}""")]
    [InlineData("""{"stars":"abc"}""")]
    [InlineData("""{"stars":true}""")]
    [InlineData("""{"stars":[4]}""")]
    [InlineData("""{"stars":99999999999999999999}""")]
    public async Task AC2_Bad_stars_are_400_validation_failed_naming_stars_and_nothing_is_stored(string body)
    {
        var s = await CancelScene.Done(factory);
        await Field(await s.RateRaw(s.Ana, body), "stars");
        (await s.RatingsOf()).ShouldBeEmpty();
        (await s.StatusOf()).ShouldBe(JobStatus.Done);
    }

    [Theory]
    [InlineData("""{"stars":4,"comment":5}""")]
    [InlineData("""{"stars":4,"comment":true}""")]
    [InlineData("""{"stars":4,"comment":["a"]}""")]
    [InlineData("""{"stars":4,"comment":{"a":1}}""")]
    public async Task AC2_A_comment_of_the_wrong_type_is_400_naming_comment(string body)
    {
        var s = await CancelScene.Done(factory);
        await Field(await s.RateRaw(s.Ana, body), "comment");
        (await s.RatingsOf()).ShouldBeEmpty();
    }

    [Fact]
    public async Task AC2_A_body_that_is_not_an_object_or_not_json_is_400_never_500()
    {
        var s = await CancelScene.Done(factory);
        foreach (var raw in new[] { "[]", "4", "\"x\"", "null", "{", "" })
        {
            var response = await s.RateRaw(s.Ana, raw);
            response.StatusCode.ShouldBe(HttpStatusCode.BadRequest, raw);
        }
        (await s.RatingsOf()).ShouldBeEmpty();
    }

    [Fact]
    public async Task AC2_A_comment_of_exactly_500_characters_is_stored_and_501_is_refused()
    {
        var s = await CancelScene.Done(factory);
        await Field(await s.Rate(s.Ana, 4, new string('a', 501)), "comment");
        (await s.RatingsOf()).ShouldBeEmpty();

        await Ok(await s.Rate(s.Ana, 4, new string('a', 500)));
        (await s.RatingsOf()).Single().Comment!.Length.ShouldBe(500);
    }

    [Fact]
    public async Task AC2_The_comment_is_trimmed_before_counting_and_emoji_count_as_one_character()
    {
        var s = await CancelScene.Done(factory);
        await Ok(await s.Rate(s.Ana, 4, "  " + new string('a', 500) + "  "));
        (await s.RatingsOf()).Single().Comment.ShouldBe(new string('a', 500));

        var t = await CancelScene.Done(factory);
        var emoji = string.Concat(Enumerable.Repeat("\U0001F44D", 500)); // 500 characters, 1000 UTF-16 units
        await Ok(await t.Rate(t.Ana, 5, emoji));
        (await t.RatingsOf()).Single().Comment.ShouldBe(emoji);
    }

    [Theory]
    [InlineData("""{"stars":4}""")]
    [InlineData("""{"stars":4,"comment":null}""")]
    [InlineData("""{"stars":4,"comment":""}""")]
    [InlineData("""{"stars":4,"comment":"   \n\t "}""")]
    public async Task AC2_A_missing_null_or_blank_comment_is_stored_as_no_comment(string body)
    {
        var s = await CancelScene.Done(factory);
        var job = await Ok(await s.RateRaw(s.Ana, body));
        job.GetProperty("myRating").GetProperty("comment").ValueKind.ShouldBe(JsonValueKind.Null);
        (await s.RatingsOf()).Single().Comment.ShouldBeNull();
    }

    [Fact]
    public async Task AC2_A_NUL_character_is_refused_with_400_naming_comment_not_500()
    {
        var s = await CancelScene.Done(factory);
        await Field(await s.RateRaw(s.Ana, """{"stars":4,"comment":"a\u0000b"}"""), "comment");
        await Field(await s.RateRaw(s.Ana, """{"stars":4,"comment":"\u0001"}"""), "comment");
        (await s.RatingsOf()).ShouldBeEmpty();
    }

    [Fact]
    public async Task AC2_Line_breaks_tabs_and_invisible_characters_are_kept_and_the_stars_integer_form_is_stored()
    {
        var s = await CancelScene.Done(factory);
        var text = "line one\nline two\ttab\u200bzero width";
        await Ok(await s.Rate(s.Ana, 1, text));
        (await s.RatingsOf()).Single().Comment.ShouldBe(text);
    }

    [Fact]
    public async Task AC2_Extra_body_fields_are_ignored_and_a_wrongly_cased_name_still_binds()
    {
        var s = await CancelScene.Done(factory);
        await Ok(await s.RateRaw(s.Jelena, """{"Stars":2,"isAutomatic":true,"createdAt":"2020-01-01T00:00:00Z","unknown":{"x":1}}"""));
        var stored = (await s.RatingsOf()).Single();
        stored.Stars.ShouldBe(2);
        stored.IsAutomatic.ShouldBeFalse();
        stored.CreatedAt.ShouldBeGreaterThan(DateTimeOffset.UtcNow.AddMinutes(-5));
    }

    // ---- AC3 ----

    [Fact]
    public async Task AC3_Unknown_job_another_clients_job_and_non_hired_workers_get_404_job_not_found()
    {
        var s = await CancelScene.Done(factory);
        var otherClient = await s.NewUser(UserRole.Client);
        var noBid = await s.NewWorker();

        await Problem(await s.RateRaw(s.Ana, """{"stars":5}""", Guid.NewGuid()), HttpStatusCode.NotFound, "job_not_found");
        await Problem(await s.Rate(otherClient, 5), HttpStatusCode.NotFound, "job_not_found");
        await Problem(await s.Rate(s.Nikola, 5), HttpStatusCode.NotFound, "job_not_found"); // rejected bidder
        await Problem(await s.Rate(noBid, 5), HttpStatusCode.NotFound, "job_not_found");
        (await s.RatingsOf()).ShouldBeEmpty();
    }

    [Fact]
    public async Task AC3_A_withdrawn_bidder_cannot_rate()
    {
        var s = await CancelScene.Done(factory);
        await s.Db(db => db.Bids.Where(b => b.Id == s.NikolaBid).ExecuteUpdateAsync(x => x.SetProperty(b => b.Status, BidStatus.Withdrawn)));
        await Problem(await s.Rate(s.Nikola, 5), HttpStatusCode.NotFound, "job_not_found");
        (await s.RatingsOf()).ShouldBeEmpty();
    }

    [Fact]
    public async Task AC3_A_bad_body_from_a_stranger_is_still_404_not_400()
    {
        var s = await CancelScene.Done(factory);
        await Problem(await s.RateRaw(s.Nikola, """{"stars":0}"""), HttpStatusCode.NotFound, "job_not_found");
    }

    // ---- AC4 ----

    [Theory]
    [InlineData(JobStatus.Open)]
    [InlineData(JobStatus.Assigned)]
    [InlineData(JobStatus.Cancelled)]
    public async Task AC4_Client_of_a_job_that_is_not_done_gets_409_job_not_done(JobStatus status)
    {
        var s = await Hired(factory);
        await s.SetStatus(status);
        await Problem(await s.Rate(s.Ana, 5), HttpStatusCode.Conflict, "job_not_done");
        (await s.RatingsOf()).ShouldBeEmpty();
    }

    [Theory]
    [InlineData(JobStatus.Assigned)]
    [InlineData(JobStatus.Cancelled)]
    public async Task AC4_Hired_worker_of_a_job_that_is_not_done_gets_409_job_not_done(JobStatus status)
    {
        var s = await Hired(factory);
        await s.SetStatus(status);
        await Problem(await s.Rate(s.Jelena, 5), HttpStatusCode.Conflict, "job_not_done");
        (await s.RatingsOf()).ShouldBeEmpty();
    }

    [Fact]
    public async Task AC4_A_bad_body_on_a_job_that_is_not_done_is_409_first()
    {
        var s = await Hired(factory);
        await Problem(await s.RateRaw(s.Ana, """{"stars":0}"""), HttpStatusCode.Conflict, "job_not_done");
    }

    // ---- AC5 ----

    [Fact]
    public async Task AC5_After_the_job_closed_either_side_rating_again_is_409_already_rated()
    {
        var s = await CancelScene.Done(factory);
        await Ok(await s.Rate(s.Ana, 5, "keep"));
        await Ok(await s.Rate(s.Jelena, 4));
        (await s.StatusOf()).ShouldBe(JobStatus.Closed);

        await Problem(await s.Rate(s.Ana, 1, "change"), HttpStatusCode.Conflict, "already_rated");
        await Problem(await s.Rate(s.Jelena, 1), HttpStatusCode.Conflict, "already_rated");

        var stored = await s.RatingsOf();
        stored.Count.ShouldBe(2);
        stored.Single(r => r.RaterId == s.Ana.Id).Comment.ShouldBe("keep");
        (await s.AverageOf(s.Jelena.Id)).ShouldBe((5, 1));
    }

    [Fact]
    public async Task AC5_Already_rated_wins_over_a_bad_body()
    {
        var s = await CancelScene.Done(factory);
        await Ok(await s.Rate(s.Ana, 5));
        await Problem(await s.RateRaw(s.Ana, """{"stars":0}"""), HttpStatusCode.Conflict, "already_rated");
    }

    [Fact]
    public async Task AC5_Two_identical_requests_at_once_store_one_rating_one_200_one_409()
    {
        for (var i = 0; i < 20; i++)
        {
            var s = await CancelScene.Done(factory);
            var who = i % 2 == 0 ? s.Ana : s.Jelena;
            var results = await Task.WhenAll(s.Rate(who, 4, "same"), s.Rate(who, 4, "same"));

            results.Count(r => r.StatusCode == HttpStatusCode.OK).ShouldBe(1);
            await Problem(results.Single(r => r.StatusCode != HttpStatusCode.OK), HttpStatusCode.Conflict, "already_rated");
            (await s.RatingsOf()).Count.ShouldBe(1);
            (await s.StatusOf()).ShouldBe(JobStatus.Done);
        }
    }

    // ---- Edge cases from the story ----

    [Fact]
    public async Task A_hired_worker_who_is_pending_approval_again_can_still_rate()
    {
        var s = await CancelScene.Done(factory);
        await s.Revoke(s.Jelena.Id);
        var job = await Ok(await s.Rate(s.Jelena, 5));
        job.GetProperty("myRating").GetProperty("stars").GetInt32().ShouldBe(5);
    }

    [Fact]
    public async Task A_client_who_owes_several_ratings_can_give_any_of_them_first_and_the_gate_clears_per_rating()
    {
        var s = await CancelScene.Done(factory);
        var second = await s.ExtraDoneJob(s.Ana, s.Jelena);

        await Ok(await s.RateRaw(s.Ana, """{"stars":5}""", second)); // the newer one first
        await Ok(await s.Rate(s.Ana, 4));

        (await s.RatingsOf(second)).Single().RaterId.ShouldBe(s.Ana.Id);
        (await s.RatingsOf()).Single().RaterId.ShouldBe(s.Ana.Id);
    }

    [Fact]
    public async Task The_rating_gate_clears_when_I_rated_even_if_the_other_side_has_not()
    {
        var s = await CancelScene.Done(factory);
        var post = new { tradeId = s.W.Trade, areaId = s.W.Hood };
        // Gate is on while Done and unrated: creating a request is refused with rating_pending.
        var blocked = await s.Ana.Http.PostAsJsonAsyncCompat("/api/jobs", new
        {
            title = "Another repair", description = "Needs fixing soon.", tradeId = post.tradeId, areaId = post.areaId,
            street = "Bežanijska kosa", houseNumber = "1",
        });
        await Problem(blocked, HttpStatusCode.Conflict, "rating_pending");

        await Ok(await s.Rate(s.Ana, 5));
        (await s.StatusOf()).ShouldBe(JobStatus.Done); // the other side has not rated

        var allowed = await s.Ana.Http.PostAsJsonAsyncCompat("/api/jobs", new
        {
            title = "Another repair", description = "Needs fixing soon.", tradeId = post.tradeId, areaId = post.areaId,
            street = "Bežanijska kosa", houseNumber = "1",
        });
        allowed.StatusCode.ShouldNotBe(HttpStatusCode.Conflict, await allowed.Content.ReadAsStringAsync());
    }
}

internal static class HttpJson
{
    public static Task<HttpResponseMessage> PostAsJsonAsyncCompat(this HttpClient http, string url, object body) =>
        http.PostAsync(url, new StringContent(JsonSerializer.Serialize(body), System.Text.Encoding.UTF8, "application/json"));
}
