using System.Net;
using Handyman.Api.Domain.Entities;
using Handyman.Api.Tests.Infrastructure;
using Microsoft.EntityFrameworkCore;
using Shouldly;
using static Handyman.Api.Tests.Acceptance.CancelScene;

namespace Handyman.Api.Tests.Acceptance;

/// <summary>US-0091: the second rating closes the job and moves both averages, also when ratings arrive together.</summary>
public class US_0091_JobClosesAndAveragesTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    private const int Rounds = 20;

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task AC1_The_second_rating_in_either_order_closes_the_job_and_moves_both_averages(bool clientFirst)
    {
        var s = await CancelScene.Done(factory);
        var (first, second) = clientFirst ? (s.Ana, s.Jelena) : (s.Jelena, s.Ana);
        var before = DateTimeOffset.UtcNow.AddMinutes(-1);

        await Ok(await s.Rate(first, clientFirst ? 5 : 2));
        var closed = await Ok(await s.Rate(second, clientFirst ? 3 : 4));

        closed.GetProperty("status").GetString().ShouldBe("closed");
        (await s.StatusOf()).ShouldBe(JobStatus.Closed);
        var closedAt = await s.Db(db => db.Jobs.Where(j => j.Id == s.Job).Select(j => j.ClosedAt).SingleAsync());
        closedAt.ShouldNotBeNull();
        closedAt!.Value.Offset.ShouldBe(TimeSpan.Zero);
        closedAt.Value.ShouldBeGreaterThan(before);

        // The client rated the worker with clientStars, the worker rated the client with the other.
        var clientGave = clientFirst ? 5 : 4;
        var workerGave = clientFirst ? 3 : 2;
        (await s.AverageOf(s.Jelena.Id)).ShouldBe((clientGave, 1));
        (await s.AverageOf(s.Ana.Id)).ShouldBe((workerGave, 1));
    }

    [Fact]
    public async Task AC1_Averages_add_to_what_the_people_already_have()
    {
        var s = await CancelScene.Done(factory);
        await s.Db(db => db.Users.Where(u => u.Id == s.Jelena.Id).ExecuteUpdateAsync(x => x.SetProperty(u => u.RatingSum, 9).SetProperty(u => u.RatingCount, 2)));

        await Ok(await s.Rate(s.Ana, 4));
        await Ok(await s.Rate(s.Jelena, 5));

        (await s.AverageOf(s.Jelena.Id)).ShouldBe((13, 3));
        (await s.AverageOf(s.Ana.Id)).ShouldBe((5, 1));
    }

    [Fact]
    public async Task AC2_One_rating_on_its_own_changes_no_average()
    {
        var s = await CancelScene.Done(factory);
        await Ok(await s.Rate(s.Ana, 5));

        (await s.AverageOf(s.Jelena.Id)).ShouldBe((0, 0));
        (await s.AverageOf(s.Ana.Id)).ShouldBe((0, 0));
        (await s.StatusOf()).ShouldBe(JobStatus.Done);
        (await s.Db(db => db.Jobs.Where(j => j.Id == s.Job).Select(j => j.ClosedAt).SingleAsync())).ShouldBeNull();
    }

    [Fact]
    public async Task AC3_Both_rating_at_the_same_moment_both_200_two_ratings_closed_each_average_counted_once()
    {
        for (var i = 0; i < Rounds; i++)
        {
            var s = await CancelScene.Done(factory);
            var results = await Task.WhenAll(s.Rate(s.Ana, 5, "c"), s.Rate(s.Jelena, 3, "w"));

            foreach (var r in results) r.StatusCode.ShouldBe(HttpStatusCode.OK, await r.Content.ReadAsStringAsync());
            (await s.RatingsOf()).Count.ShouldBe(2);
            (await s.StatusOf()).ShouldBe(JobStatus.Closed);
            (await s.AverageOf(s.Jelena.Id)).ShouldBe((5, 1));
            (await s.AverageOf(s.Ana.Id)).ShouldBe((3, 1));
        }
    }

    [Fact]
    public async Task AC3_One_side_double_taps_while_the_other_rates_one_rating_each_and_one_close()
    {
        for (var i = 0; i < Rounds; i++)
        {
            var s = await CancelScene.Done(factory);
            var results = await Task.WhenAll(s.Rate(s.Ana, 5), s.Rate(s.Ana, 5), s.Rate(s.Jelena, 4));

            results.ShouldAllBe(r => r.StatusCode == HttpStatusCode.OK || r.StatusCode == HttpStatusCode.Conflict);
            results.Count(r => r.StatusCode == HttpStatusCode.OK).ShouldBe(2);
            (await s.RatingsOf()).Count.ShouldBe(2);
            (await s.StatusOf()).ShouldBe(JobStatus.Closed);
            (await s.AverageOf(s.Jelena.Id)).ShouldBe((5, 1));
            (await s.AverageOf(s.Ana.Id)).ShouldBe((4, 1));
        }
    }

    [Fact]
    public async Task AC4_Two_jobs_of_the_same_worker_closing_together_add_up_in_the_workers_average()
    {
        for (var i = 0; i < Rounds; i++)
        {
            var s = await CancelScene.Done(factory);
            var other = await s.NewUser(UserRole.Client);
            var secondJob = await s.ExtraDoneJob(other, s.Jelena);
            // Each job already has the worker's rating; the clients' ratings arrive at the same moment.
            await Ok(await s.Rate(s.Jelena, 5));
            await Ok(await s.RateRaw(s.Jelena, """{"stars":5}""", secondJob));

            var results = await Task.WhenAll(s.Rate(s.Ana, 5), s.RateRaw(other, """{"stars":2}""", secondJob));

            foreach (var r in results) r.StatusCode.ShouldBe(HttpStatusCode.OK, await r.Content.ReadAsStringAsync());
            (await s.AverageOf(s.Jelena.Id)).ShouldBe((7, 2));
            (await s.AverageOf(s.Ana.Id)).ShouldBe((5, 1));
            (await s.AverageOf(other.Id)).ShouldBe((5, 1));
        }
    }

    [Fact]
    public async Task Edge_Two_jobs_between_the_same_client_and_worker_closing_together_do_not_deadlock()
    {
        for (var i = 0; i < Rounds; i++)
        {
            var s = await CancelScene.Done(factory);
            var secondJob = await s.ExtraDoneJob(s.Ana, s.Jelena);
            await Ok(await s.Rate(s.Ana, 4));
            await Ok(await s.RateRaw(s.Ana, """{"stars":2}""", secondJob));

            // Opposite callers on the two jobs, so the user rows would be taken in opposite orders without a fixed order.
            var results = await Task.WhenAll(s.Rate(s.Jelena, 5), s.RateRaw(s.Jelena, """{"stars":1}""", secondJob));

            foreach (var r in results) r.StatusCode.ShouldBe(HttpStatusCode.OK, await r.Content.ReadAsStringAsync());
            (await s.AverageOf(s.Jelena.Id)).ShouldBe((6, 2));
            (await s.AverageOf(s.Ana.Id)).ShouldBe((6, 2));
        }
    }

    [Fact]
    public async Task AC5_Refused_ratings_change_nothing_not_even_the_averages()
    {
        var s = await CancelScene.Done(factory);
        await Ok(await s.Rate(s.Ana, 4));
        await Ok(await s.Rate(s.Jelena, 5));
        var sumBefore = (await s.AverageOf(s.Ana.Id), await s.AverageOf(s.Jelena.Id));

        await s.Rate(s.Ana, 1);                                        // already_rated
        await s.RateRaw(s.Jelena, """{"stars":0}""");                 // refused
        await s.Rate(s.Nikola, 1);                                     // 404

        (await s.RatingsOf()).Count.ShouldBe(2);
        (await s.StatusOf()).ShouldBe(JobStatus.Closed);
        (await s.AverageOf(s.Ana.Id), await s.AverageOf(s.Jelena.Id)).ShouldBe(sumBefore);
    }

    [Fact]
    public async Task AC5_A_failing_average_update_rolls_back_the_rating_and_the_close()
    {
        var s = await CancelScene.Done(factory);
        await Ok(await s.Rate(s.Ana, 4));
        // Make the average update fail inside the transaction: Ana's int sum cannot take 5 more (Postgres integer overflow).
        await s.Db(db => db.Users.Where(u => u.Id == s.Ana.Id).ExecuteUpdateAsync(x => x.SetProperty(u => u.RatingSum, int.MaxValue)));
        try
        {
            var response = await s.Rate(s.Jelena, 5);
            response.StatusCode.ShouldBe(HttpStatusCode.InternalServerError);

            (await s.RatingsOf()).Count.ShouldBe(1);
            (await s.StatusOf()).ShouldBe(JobStatus.Done);
            (await s.AverageOf(s.Jelena.Id)).ShouldBe((0, 0));
        }
        finally
        {
            await s.Db(db => db.Users.Where(u => u.Id == s.Ana.Id).ExecuteUpdateAsync(x => x.SetProperty(u => u.RatingSum, 0)));
        }
    }
}
