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

/// <summary>US-0095: a missing rating is given automatically 14 days after the job became Done. Time is moved with the test clock; nothing waits.</summary>
public class US_0095_AutomaticRatingTests : IClassFixture<ApiFactory>
{
    private const string AutoComment = "Automatically rated: no rating was left within 14 days.";
    private static readonly TimeSpan Fourteen = TimeSpan.FromDays(14);

    private readonly ApiFactory _factory;
    private AutoRatingRunner Runner => _factory.Services.GetRequiredService<AutoRatingRunner>();

    public US_0095_AutomaticRatingTests(ApiFactory factory)
    {
        _factory = factory;
        _factory.Clock.Reset();
    }

    private AutoRatingRunner NewRunner(int batchSize = 100) => new(
        _factory.Services.GetRequiredService<IServiceScopeFactory>(), _factory.Clock,
        Options.Create(new AutoRatingOptions { BatchSize = batchSize }), NullLogger<AutoRatingRunner>.Instance);

    private static Task<DateTimeOffset> FinishedAt(CancelScene s, Guid? job = null) =>
        s.Db(db => db.Jobs.Where(j => j.Id == (job ?? s.Job)).Select(j => j.FinishedAt!.Value).SingleAsync());

    /// <summary>Moves the API clock to the job's finish time plus the given extra time on top of 14 days.</summary>
    private async Task MoveToDue(CancelScene s, TimeSpan extra = default, Guid? job = null) =>
        _factory.Clock.Freeze(await FinishedAt(s, job) + Fourteen + extra);

    private static async Task<JsonElement> GetJson(HttpClient http, string url) => await Ok(await http.GetAsync(url));

    // ---- AC1 ----

    [Fact]
    public async Task AC1_The_missing_rating_is_created_automatically_and_the_existing_one_is_unchanged()
    {
        var s = await Done(_factory);
        await Ok(await s.Rate(s.Jelena, 2, "Late client"));
        var jelenasBefore = (await s.RatingsOf()).Single();
        await MoveToDue(s);

        await Runner.RunOnce();

        var ratings = await s.RatingsOf();
        ratings.Count.ShouldBe(2);
        var auto = ratings.Single(r => r.RaterId == s.Ana.Id);
        auto.RateeId.ShouldBe(s.Jelena.Id);
        auto.Stars.ShouldBe(5);
        auto.Comment.ShouldBe(AutoComment);
        auto.IsAutomatic.ShouldBeTrue();
        var kept = ratings.Single(r => r.RaterId == s.Jelena.Id);
        (kept.Stars, kept.Comment, kept.IsAutomatic, kept.CreatedAt).ShouldBe((2, "Late client", false, jelenasBefore.CreatedAt));
        (await s.StatusOf()).ShouldBe(JobStatus.Closed);
    }

    [Fact]
    public async Task AC1_The_worker_side_missing_is_created_too()
    {
        var s = await Done(_factory);
        await Ok(await s.Rate(s.Ana, 3));
        await MoveToDue(s);

        await Runner.RunOnce();

        var auto = (await s.RatingsOf()).Single(r => r.RaterId == s.Jelena.Id);
        (auto.RateeId, auto.Stars, auto.IsAutomatic, auto.Comment).ShouldBe((s.Ana.Id, 5, true, AutoComment));
    }

    [Fact]
    public async Task AC1_Neither_rated_creates_both()
    {
        var s = await Done(_factory);
        await MoveToDue(s);

        await Runner.RunOnce();

        var ratings = await s.RatingsOf();
        ratings.Count.ShouldBe(2);
        ratings.ShouldAllBe(r => r.Stars == 5 && r.IsAutomatic && r.Comment == AutoComment);
        ratings.Select(r => r.RaterId).ShouldBe([s.Ana.Id, s.Jelena.Id], ignoreOrder: true);
        (await s.StatusOf()).ShouldBe(JobStatus.Closed);
    }

    [Fact]
    public async Task AC1_Exactly_14_days_is_overdue_and_one_second_before_is_not()
    {
        var s = await Done(_factory);
        await MoveToDue(s, TimeSpan.FromSeconds(-1));
        await Runner.RunOnce();
        (await s.StatusOf()).ShouldBe(JobStatus.Done);
        (await s.RatingsOf()).ShouldBeEmpty();

        await MoveToDue(s);
        await Runner.RunOnce();
        (await s.StatusOf()).ShouldBe(JobStatus.Closed);
    }

    [Fact]
    public async Task AC1_A_job_done_for_less_than_14_days_is_not_touched()
    {
        var s = await Done(_factory);
        await Ok(await s.Rate(s.Ana, 4));
        _factory.Clock.Freeze((await FinishedAt(s)).AddDays(10));

        await Runner.RunOnce();

        (await s.StatusOf()).ShouldBe(JobStatus.Done);
        (await s.RatingsOf()).Count.ShouldBe(1);
    }

    [Fact]
    public async Task AC1_Assigned_Closed_and_Cancelled_jobs_are_never_touched()
    {
        var assigned = await Hired(_factory);
        var cancelled = await Hired(_factory);
        await Ok(await cancelled.Cancel(cancelled.Ana));
        var closed = await Done(_factory);
        await Ok(await closed.Rate(closed.Ana, 1));
        await Ok(await closed.Rate(closed.Jelena, 1));
        var closedAt = await closed.Db(db => db.Jobs.Where(j => j.Id == closed.Job).Select(j => j.ClosedAt).SingleAsync());
        _factory.Clock.Freeze(DateTimeOffset.UtcNow.AddDays(100));

        await Runner.RunOnce();

        (await assigned.StatusOf()).ShouldBe(JobStatus.Assigned);
        (await cancelled.StatusOf()).ShouldBe(JobStatus.Cancelled);
        (await closed.StatusOf()).ShouldBe(JobStatus.Closed);
        (await closed.Db(db => db.Jobs.Where(j => j.Id == closed.Job).Select(j => j.ClosedAt).SingleAsync())).ShouldBe(closedAt);
        foreach (var s in new[] { assigned, cancelled }) (await s.RatingsOf()).ShouldBeEmpty();
        (await closed.RatingsOf()).ShouldAllBe(r => !r.IsAutomatic);
        (await closed.AverageOf(closed.Jelena.Id)).ShouldBe((1, 1));
    }

    [Theory]
    [InlineData(true, false)]
    [InlineData(false, true)]
    [InlineData(true, true)]
    public async Task AC1_Runs_also_when_a_side_is_blocked(bool blockClient, bool blockWorker)
    {
        var s = await Done(_factory);
        if (blockClient) await _factory.SetBlockedAtAsync(s.Ana.Id, DateTimeOffset.UtcNow);
        if (blockWorker) await _factory.SetBlockedAtAsync(s.Jelena.Id, DateTimeOffset.UtcNow);
        await MoveToDue(s);

        await Runner.RunOnce();

        (await s.StatusOf()).ShouldBe(JobStatus.Closed);
        (await s.RatingsOf()).Count.ShouldBe(2);
    }

    [Fact]
    public async Task AC1_A_job_that_became_Done_long_ago_is_caught_up_on_the_next_run()
    {
        var s = await Done(_factory);
        await s.Db(db => db.Jobs.Where(j => j.Id == s.Job).ExecuteUpdateAsync(x => x.SetProperty(j => j.FinishedAt, DateTimeOffset.UtcNow.AddDays(-400))));

        await Runner.RunOnce();

        (await s.StatusOf()).ShouldBe(JobStatus.Closed);
    }

    // ---- AC2 ----

    [Fact]
    public async Task AC2_The_job_closes_with_a_close_time_and_both_averages_count_once()
    {
        var s = await Done(_factory);
        await Ok(await s.Rate(s.Jelena, 2));
        await MoveToDue(s, TimeSpan.FromHours(3));

        await Runner.RunOnce();

        var closedAt = await s.Db(db => db.Jobs.Where(j => j.Id == s.Job).Select(j => j.ClosedAt).SingleAsync());
        closedAt!.Value.ShouldBe(_factory.Clock.GetUtcNow(), TimeSpan.FromMilliseconds(1));
        (await s.AverageOf(s.Jelena.Id)).ShouldBe((5, 1)); // Ana's automatic 5 for Jelena
        (await s.AverageOf(s.Ana.Id)).ShouldBe((2, 1));    // Jelena's own 2 for Ana
    }

    [Fact]
    public async Task AC2_Two_overdue_jobs_of_the_same_worker_are_both_counted()
    {
        var s = await Done(_factory);
        var other = await s.NewUser(UserRole.Client);
        var second = await s.ExtraDoneJob(other, s.Jelena);
        await Ok(await s.RateRaw(s.Jelena, """{"stars":3}""", second));
        _factory.Clock.Freeze(DateTimeOffset.UtcNow.AddDays(15));

        await Runner.RunOnce();

        (await s.AverageOf(s.Jelena.Id)).ShouldBe((10, 2));
        (await s.AverageOf(s.Ana.Id)).ShouldBe((5, 1));
        (await s.AverageOf(other.Id)).ShouldBe((3, 1));
    }

    [Fact]
    public async Task AC2_No_rating_pending_after_the_automatic_close()
    {
        var s = await Done(_factory);
        var body = new { title = "Another repair", description = "Needs fixing soon.", tradeId = s.W.Trade, areaId = s.W.Hood, street = "Bežanijska kosa", houseNumber = "1" };
        await Problem(await s.Ana.Http.PostAsJsonAsyncCompat("/api/jobs", body), HttpStatusCode.Conflict, "rating_pending");
        await MoveToDue(s);

        await Runner.RunOnce();

        var after = await s.Ana.Http.PostAsJsonAsyncCompat("/api/jobs", body);
        after.StatusCode.ShouldNotBe(HttpStatusCode.Conflict, await after.Content.ReadAsStringAsync());
    }

    [Fact]
    public async Task AC2_The_closed_job_hides_the_address_from_the_worker_and_drops_rating_due_at()
    {
        var s = await Done(_factory);
        await MoveToDue(s);
        await Runner.RunOnce();

        var worker = await GetJson(s.Jelena.Http, $"/api/jobs/{s.Job}");
        worker.GetProperty("status").GetString().ShouldBe("closed");
        worker.TryGetProperty("ratingDueAt", out _).ShouldBeFalse();
        worker.TryGetProperty("houseNumber", out _).ShouldBeFalse();
        (await GetJson(s.Ana.Http, $"/api/jobs/{s.Job}")).TryGetProperty("ratingDueAt", out _).ShouldBeFalse();
    }

    // ---- AC3 ----

    [Fact]
    public async Task AC3_Both_people_see_both_ratings_with_the_same_automatic_flags()
    {
        var s = await Done(_factory);
        await Ok(await s.Rate(s.Ana, 3, "ok"));
        await MoveToDue(s);
        await Runner.RunOnce();

        var ana = await GetJson(s.Ana.Http, $"/api/jobs/{s.Job}");
        var jelena = await GetJson(s.Jelena.Http, $"/api/jobs/{s.Job}");

        ana.GetProperty("myRating").GetRawText().ShouldBe(jelena.GetProperty("otherRating").GetRawText());
        ana.GetProperty("otherRating").GetRawText().ShouldBe(jelena.GetProperty("myRating").GetRawText());
        ana.GetProperty("myRating").GetProperty("isAutomatic").GetBoolean().ShouldBeFalse();
        var auto = ana.GetProperty("otherRating");
        (auto.GetProperty("stars").GetInt32(), auto.GetProperty("comment").GetString(), auto.GetProperty("isAutomatic").GetBoolean())
            .ShouldBe((5, AutoComment, true));
    }

    [Fact]
    public async Task AC3_A_person_typing_exactly_the_automatic_comment_is_not_flagged()
    {
        var s = await Done(_factory);
        var typed = await Ok(await s.Rate(s.Ana, 5, AutoComment));
        typed.GetProperty("myRating").GetProperty("isAutomatic").GetBoolean().ShouldBeFalse();
        (await s.RatingsOf()).Single().IsAutomatic.ShouldBeFalse();
    }

    // ---- ratingDueAt ----

    [Fact]
    public async Task RatingDueAt_is_finished_plus_14_days_for_the_client_and_the_hired_worker_only_while_done()
    {
        var s = await Done(_factory);
        var due = (await FinishedAt(s)) + Fourteen;

        foreach (var who in new[] { s.Ana, s.Jelena })
            DateTimeOffset.Parse(( await GetJson(who.Http, $"/api/jobs/{s.Job}")).GetProperty("ratingDueAt").GetString()!).ShouldBe(due);

        var mine = await GetJson(s.Ana.Http, "/api/jobs/mine");
        var item = mine.GetProperty("items").EnumerateArray().Single(i => i.GetProperty("id").GetGuid() == s.Job);
        DateTimeOffset.Parse(item.GetProperty("ratingDueAt").GetString()!).ShouldBe(due);

        // A worker whose bid was not accepted sees the job without it.
        var rejected = await s.Nikola.Http.GetAsync($"/api/jobs/{s.Job}");
        if (rejected.StatusCode == HttpStatusCode.OK)
            JsonDocument.Parse(await rejected.Content.ReadAsStringAsync()).RootElement.TryGetProperty("ratingDueAt", out _).ShouldBeFalse();
    }

    [Fact]
    public async Task RatingDueAt_is_absent_for_assigned_cancelled_and_closed_jobs()
    {
        var assigned = await Hired(_factory);
        foreach (var who in new[] { assigned.Ana, assigned.Jelena })
            (await GetJson(who.Http, $"/api/jobs/{assigned.Job}")).TryGetProperty("ratingDueAt", out _).ShouldBeFalse();

        var cancelled = await Hired(_factory);
        await Ok(await cancelled.Cancel(cancelled.Ana));
        (await GetJson(cancelled.Ana.Http, $"/api/jobs/{cancelled.Job}")).TryGetProperty("ratingDueAt", out _).ShouldBeFalse();

        var closed = await Done(_factory);
        await Ok(await closed.Rate(closed.Ana, 4));
        await Ok(await closed.Rate(closed.Jelena, 4));
        (await GetJson(closed.Ana.Http, $"/api/jobs/{closed.Job}")).TryGetProperty("ratingDueAt", out _).ShouldBeFalse();
    }

    [Fact]
    public async Task Finish_uses_the_clock_of_the_API()
    {
        var s = await Hired(_factory);
        var moment = new DateTimeOffset(2030, 5, 1, 8, 0, 0, TimeSpan.Zero);
        _factory.Clock.Freeze(moment);

        await Ok(await s.Finish(s.Ana));

        (await FinishedAt(s)).ShouldBe(moment);
    }

    // ---- AC4 ----

    [Fact]
    public async Task AC4_Running_twice_gives_each_side_one_rating_and_counts_the_averages_once()
    {
        var s = await Done(_factory);
        await MoveToDue(s);

        await Runner.RunOnce();
        await Runner.RunOnce();

        (await s.RatingsOf()).Count.ShouldBe(2);
        (await s.AverageOf(s.Jelena.Id)).ShouldBe((5, 1));
        (await s.AverageOf(s.Ana.Id)).ShouldBe((5, 1));
    }

    [Fact]
    public async Task AC4_Two_instances_at_once_give_each_side_one_rating_and_count_once()
    {
        for (var round = 0; round < 5; round++)
        {
            var s = await Done(_factory);
            var other = await s.NewUser(UserRole.Client);
            var second = await s.ExtraDoneJob(other, s.Jelena);
            _factory.Clock.Freeze(DateTimeOffset.UtcNow.AddDays(15));

            await Task.WhenAll(NewRunner().RunOnce(), NewRunner().RunOnce(), NewRunner().RunOnce());

            (await s.RatingsOf()).Count.ShouldBe(2);
            (await s.RatingsOf(second)).Count.ShouldBe(2);
            (await s.AverageOf(s.Jelena.Id)).ShouldBe((10, 2));
            (await s.AverageOf(s.Ana.Id)).ShouldBe((5, 1));
            (await s.AverageOf(other.Id)).ShouldBe((5, 1));
            _factory.Clock.Reset();
        }
    }

    [Fact]
    public async Task AC4_A_persons_own_rating_at_the_same_moment_as_the_run_gives_200_or_409_never_a_duplicate()
    {
        var personWon = 0;
        var autoWon = 0;
        for (var round = 0; round < 25; round++)
        {
            _factory.Clock.Reset();
            var s = await Done(_factory);
            await Ok(await s.Rate(s.Ana, 4));
            await MoveToDue(s);

            var run = Runner.RunOnce();
            var rate = s.Rate(s.Jelena, 2);
            await Task.WhenAll(run, rate);
            var answer = await rate;

            (await s.RatingsOf()).Count.ShouldBe(2);
            (await s.StatusOf()).ShouldBe(JobStatus.Closed);
            (await s.AverageOf(s.Jelena.Id)).ShouldBe((4, 1));
            if (answer.StatusCode == HttpStatusCode.OK)
            {
                personWon++;
                var json = JsonDocument.Parse(await answer.Content.ReadAsStringAsync()).RootElement;
                json.GetProperty("myRating").GetProperty("stars").GetInt32().ShouldBe(2);
                (await s.AverageOf(s.Ana.Id)).ShouldBe((2, 1));
                (await s.RatingsOf()).ShouldAllBe(r => !r.IsAutomatic);
            }
            else
            {
                autoWon++;
                await Problem(answer, HttpStatusCode.Conflict, "already_rated");
                (await s.AverageOf(s.Ana.Id)).ShouldBe((5, 1));
                (await s.RatingsOf()).Count(r => r.IsAutomatic).ShouldBe(1);
            }
        }
        (personWon + autoWon).ShouldBe(25);
    }

    // ---- run behaviour ----

    [Fact]
    public async Task More_overdue_jobs_than_one_batch_are_all_closed()
    {
        var s = await Done(_factory);
        var ids = new List<Guid> { s.Job };
        for (var i = 0; i < 6; i++) ids.Add(await s.ExtraDoneJob(await s.NewUser(UserRole.Client), s.Jelena));
        _factory.Clock.Freeze(DateTimeOffset.UtcNow.AddDays(15));

        await NewRunner(batchSize: 2).RunOnce();

        foreach (var id in ids) (await s.RatingsOf(id)).Count.ShouldBe(2);
        (await s.AverageOf(s.Jelena.Id)).ShouldBe((35, 7));
    }

    [Fact]
    public async Task A_failing_job_does_not_stop_the_others_and_is_tried_again_on_the_next_run()
    {
        var bad = await Done(_factory);
        var good = await Done(_factory);
        await bad.Db(db => db.Jobs.Where(j => j.Id == bad.Job).ExecuteUpdateAsync(x => x.SetProperty(j => j.AcceptedBidId, Guid.NewGuid())));
        _factory.Clock.Freeze(DateTimeOffset.UtcNow.AddDays(15));

        var closed = await NewRunner(batchSize: 1).RunOnce(); // terminates although the bad job is picked again and again

        (await good.StatusOf()).ShouldBe(JobStatus.Closed);
        (await bad.StatusOf()).ShouldBe(JobStatus.Done);
        (await bad.RatingsOf()).ShouldBeEmpty();
        closed.ShouldBeGreaterThanOrEqualTo(1);

        // Fixed data: the next run closes it.
        await bad.Db(db => db.Jobs.Where(j => j.Id == bad.Job).ExecuteUpdateAsync(x => x.SetProperty(j => j.AcceptedBidId, bad.JelenaBid)));
        await Runner.RunOnce();
        (await bad.StatusOf()).ShouldBe(JobStatus.Closed);
    }
}
