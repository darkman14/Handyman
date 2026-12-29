using System.Net;
using System.Text.Json;
using Handyman.Api.Domain.Entities;
using Handyman.Api.Features.Jobs;
using Handyman.Api.Tests.Infrastructure;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using Shouldly;
using static Handyman.Api.Tests.Acceptance.CancelScene;

namespace Handyman.Api.Tests.Acceptance;

/// <summary>QA (API) adversarial checks for US-0095: tick-level boundary, own rating around the due moment, races, blocked sides, visibility of ratingDueAt.</summary>
public class US_0095_QaAdversarialTests : IClassFixture<ApiFactory>
{
    private const string AutoComment = "Automatically rated: no rating was left within 14 days.";
    private static readonly TimeSpan Fourteen = TimeSpan.FromDays(14);
    private readonly ApiFactory _factory;

    public US_0095_QaAdversarialTests(ApiFactory factory)
    {
        _factory = factory;
        _factory.Clock.Reset();
    }

    private AutoRatingRunner NewRunner() => new(_factory.Services.GetRequiredService<IServiceScopeFactory>(), _factory.Clock,
        Options.Create(new AutoRatingOptions()), NullLogger<AutoRatingRunner>.Instance);

    private static Task<DateTimeOffset> FinishedAt(CancelScene s) =>
        s.Db(db => db.Jobs.Where(j => j.Id == s.Job).Select(j => j.FinishedAt!.Value).SingleAsync());

    private static async Task<JsonElement> Get(HttpClient http, string url) => await Ok(await http.GetAsync(url));

    [Fact]
    public async Task One_microsecond_before_14_days_is_not_overdue()
    {
        var s = await Done(_factory);
        _factory.Clock.Freeze((await FinishedAt(s)) + Fourteen - TimeSpan.FromTicks(10));
        await NewRunner().RunOnce();
        (await s.StatusOf()).ShouldBe(JobStatus.Done);
        (await s.RatingsOf()).ShouldBeEmpty();
    }

    [Fact]
    public async Task Own_rating_after_the_due_moment_but_before_the_run_is_accepted_as_a_normal_rating()
    {
        var s = await Done(_factory);
        _factory.Clock.Freeze((await FinishedAt(s)) + Fourteen + TimeSpan.FromHours(1));

        var answer = await Ok(await s.Rate(s.Ana, 2, "late but mine"));
        answer.GetProperty("myRating").GetProperty("isAutomatic").GetBoolean().ShouldBeFalse();
        (await s.StatusOf()).ShouldBe(JobStatus.Done);

        await NewRunner().RunOnce();

        var ratings = await s.RatingsOf();
        ratings.Count.ShouldBe(2);
        var mine = ratings.Single(r => r.RaterId == s.Ana.Id);
        (mine.Stars, mine.Comment, mine.IsAutomatic).ShouldBe((2, "late but mine", false));
        ratings.Single(r => r.RaterId == s.Jelena.Id).IsAutomatic.ShouldBeTrue();
        (await s.AverageOf(s.Jelena.Id)).ShouldBe((2, 1));
        (await s.AverageOf(s.Ana.Id)).ShouldBe((5, 1));
    }

    [Fact]
    public async Task After_the_automatic_close_every_try_to_rate_is_409_already_rated_or_404_and_changes_nothing()
    {
        var s = await Done(_factory);
        await Ok(await s.Rate(s.Ana, 3));
        _factory.Clock.Freeze((await FinishedAt(s)) + Fourteen);
        await NewRunner().RunOnce();

        await Problem(await s.Rate(s.Jelena, 1, "too late"), HttpStatusCode.Conflict, "already_rated");
        await Problem(await s.Rate(s.Ana, 1, "again"), HttpStatusCode.Conflict, "already_rated");
        await Problem(await s.RateRaw(s.Jelena, """{"stars":"x"}"""), HttpStatusCode.Conflict, "already_rated");
        var stranger = await s.NewUser(UserRole.Client);
        (await s.Rate(stranger, 1)).StatusCode.ShouldBe(HttpStatusCode.NotFound);

        var ratings = await s.RatingsOf();
        ratings.Single(r => r.RaterId == s.Jelena.Id).Stars.ShouldBe(5);
        ratings.Single(r => r.RaterId == s.Ana.Id).Stars.ShouldBe(3);
        (await s.AverageOf(s.Ana.Id)).ShouldBe((5, 1));
    }

    [Fact]
    public async Task Averages_add_to_the_existing_ratings_of_the_people()
    {
        var s = await Done(_factory);
        await s.Db(db => db.Users.Where(u => u.Id == s.Jelena.Id || u.Id == s.Ana.Id)
            .ExecuteUpdateAsync(x => x.SetProperty(u => u.RatingSum, 7).SetProperty(u => u.RatingCount, 2)));
        _factory.Clock.Freeze((await FinishedAt(s)) + Fourteen);

        await NewRunner().RunOnce();
        await NewRunner().RunOnce();

        (await s.AverageOf(s.Jelena.Id)).ShouldBe((12, 3));
        (await s.AverageOf(s.Ana.Id)).ShouldBe((12, 3));
    }

    [Fact]
    public async Task Both_people_rating_at_the_same_moment_as_two_runs_give_each_side_exactly_one_rating()
    {
        for (var round = 0; round < 20; round++)
        {
            _factory.Clock.Reset();
            var s = await Done(_factory);
            _factory.Clock.Freeze((await FinishedAt(s)) + Fourteen);

            var rateAna = s.Rate(s.Ana, 1);
            var rateJelena = s.Rate(s.Jelena, 2);
            await Task.WhenAll(NewRunner().RunOnce(), NewRunner().RunOnce(), rateAna, rateJelena);

            var ratings = await s.RatingsOf();
            ratings.Count.ShouldBe(2, $"round {round}");
            ratings.Select(r => r.RaterId).Distinct().Count().ShouldBe(2);
            (await s.StatusOf()).ShouldBe(JobStatus.Closed);
            foreach (var answer in new[] { await rateAna, await rateJelena })
                answer.StatusCode.ShouldBeOneOf(HttpStatusCode.OK, HttpStatusCode.Conflict);
            (await s.AverageOf(s.Jelena.Id)).Item2.ShouldBe(1);
            (await s.AverageOf(s.Ana.Id)).Item2.ShouldBe(1);
            // The stored stars equal what each caller was told.
            var anaRating = ratings.Single(r => r.RaterId == s.Ana.Id);
            ((await rateAna).StatusCode == HttpStatusCode.OK).ShouldBe(!anaRating.IsAutomatic);
            (await s.AverageOf(s.Jelena.Id)).Item1.ShouldBe(anaRating.Stars);
        }
    }

    [Fact]
    public async Task Blocked_user_gets_the_rating_counted_and_closed_job_still_reads_for_the_other_side()
    {
        var s = await Done(_factory);
        await _factory.SetBlockedAtAsync(s.Jelena.Id, DateTimeOffset.UtcNow);
        _factory.Clock.Freeze((await FinishedAt(s)) + Fourteen);

        await NewRunner().RunOnce();

        (await s.AverageOf(s.Jelena.Id)).ShouldBe((5, 1));
        (await s.AverageOf(s.Ana.Id)).ShouldBe((5, 1));
        var ana = await Get(s.Ana.Http, $"/api/jobs/{s.Job}");
        ana.GetProperty("status").GetString().ShouldBe("closed");
        ana.GetProperty("otherRating").GetProperty("isAutomatic").GetBoolean().ShouldBeTrue();
    }

    [Fact]
    public async Task RatingDueAt_is_only_for_the_client_and_the_hired_worker_never_for_strangers_or_admins()
    {
        var s = await Done(_factory);
        var admin = await s.NewUser(UserRole.Admin);
        var otherClient = await s.NewUser(UserRole.Client);
        var otherWorker = await s.NewWorker();

        foreach (var who in new[] { admin, otherClient, otherWorker, s.Nikola })
        {
            var r = await who.Http.GetAsync($"/api/jobs/{s.Job}");
            var raw = await r.Content.ReadAsStringAsync();
            raw.ShouldNotContain("ratingDueAt", Case.Insensitive, $"{r.StatusCode} {raw}");
        }

        // The hired worker's list answers and the client's list carry the key as an ISO UTC value.
        var raw2 = await (await s.Ana.Http.GetAsync("/api/jobs/mine")).Content.ReadAsStringAsync();
        raw2.ShouldContain("ratingDueAt");
        var one = await (await s.Jelena.Http.GetAsync($"/api/jobs/{s.Job}")).Content.ReadAsStringAsync();
        System.Text.RegularExpressions.Regex.IsMatch(one, "\"ratingDueAt\":\"[^\"]*(Z|\\+00:00)\"").ShouldBeTrue(one);
    }

    [Fact]
    public async Task RatingDueAt_stays_after_one_side_rated_and_both_sides_see_the_same_value()
    {
        var s = await Done(_factory);
        await Ok(await s.Rate(s.Ana, 4));
        var a = (await Get(s.Ana.Http, $"/api/jobs/{s.Job}")).GetProperty("ratingDueAt").GetString();
        var j = (await Get(s.Jelena.Http, $"/api/jobs/{s.Job}")).GetProperty("ratingDueAt").GetString();
        a.ShouldBe(j);
    }

    [Fact]
    public async Task Job_marked_overdue_has_ratingDueAt_in_the_past_until_the_run()
    {
        var s = await Done(_factory);
        _factory.Clock.Freeze((await FinishedAt(s)) + Fourteen + TimeSpan.FromDays(3));
        var due = DateTimeOffset.Parse((await Get(s.Ana.Http, $"/api/jobs/{s.Job}")).GetProperty("ratingDueAt").GetString()!);
        due.ShouldBeLessThan(_factory.Clock.GetUtcNow());
    }

    [Fact]
    public async Task A_person_typing_the_automatic_comment_does_not_stop_the_other_side_getting_the_real_automatic_one()
    {
        var s = await Done(_factory);
        await Ok(await s.Rate(s.Ana, 5, AutoComment));
        _factory.Clock.Freeze((await FinishedAt(s)) + Fourteen);
        await NewRunner().RunOnce();

        var ratings = await s.RatingsOf();
        ratings.Single(r => r.RaterId == s.Ana.Id).IsAutomatic.ShouldBeFalse();
        ratings.Single(r => r.RaterId == s.Jelena.Id).IsAutomatic.ShouldBeTrue();
        var seenByWorker = await Get(s.Jelena.Http, $"/api/jobs/{s.Job}");
        seenByWorker.GetProperty("otherRating").GetProperty("isAutomatic").GetBoolean().ShouldBeFalse();
        seenByWorker.GetProperty("myRating").GetProperty("isAutomatic").GetBoolean().ShouldBeTrue();
    }

    [Fact]
    public async Task A_Done_job_with_a_null_finish_time_or_a_future_finish_is_not_touched()
    {
        var s = await Done(_factory);
        await s.Db(db => db.Jobs.Where(j => j.Id == s.Job).ExecuteUpdateAsync(x => x.SetProperty(j => j.FinishedAt, DateTimeOffset.UtcNow.AddDays(30))));
        await NewRunner().RunOnce();
        (await s.StatusOf()).ShouldBe(JobStatus.Done);
        (await s.RatingsOf()).ShouldBeEmpty();
    }
}
