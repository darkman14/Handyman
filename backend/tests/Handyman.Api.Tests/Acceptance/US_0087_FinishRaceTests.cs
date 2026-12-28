using System.Net;
using System.Net.Http.Json;
using Handyman.Api.Domain.Entities;
using Handyman.Api.Tests.Infrastructure;
using Microsoft.EntityFrameworkCore;
using Shouldly;
using static Handyman.Api.Tests.Acceptance.CancelScene;

namespace Handyman.Api.Tests.Acceptance;

/// <summary>US-0087 (finish part): races on an Assigned job end with one 200, one 409, never a 500.</summary>
public class US_0087_FinishRaceTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    private const int Rounds = 20;

    [Fact]
    public async Task AC4_Finish_and_cancel_race_both_ways_exactly_one_wins_and_the_job_matches()
    {
        for (var i = 0; i < Rounds; i++)
        {
            var s = await Hired(factory);
            var clientFinishes = i % 2 == 0;
            var finisher = clientFinishes ? s.Ana : s.Jelena;
            var canceller = clientFinishes ? s.Jelena : s.Ana;

            var finish = s.Finish(finisher);
            var cancel = s.Cancel(canceller);
            var results = await Task.WhenAll(finish, cancel);

            results.Count(r => r.StatusCode == HttpStatusCode.OK).ShouldBe(1);
            results.Count(r => r.StatusCode == HttpStatusCode.Conflict).ShouldBe(1);
            var code = (await results.Single(r => r.StatusCode == HttpStatusCode.Conflict).Content.ReadFromJsonAsync<System.Text.Json.JsonElement>())
                .GetProperty("code").GetString();
            var finishWon = finish.Result.StatusCode == HttpStatusCode.OK;
            code.ShouldBe(finishWon ? "job_not_cancellable" : "job_not_assigned");
            (await s.StatusOf()).ShouldBe(finishWon ? JobStatus.Done : JobStatus.Cancelled);
        }
    }

    [Fact]
    public async Task AC5_Both_sides_finishing_together_one_200_one_409()
    {
        for (var i = 0; i < Rounds; i++)
        {
            var s = await Hired(factory);
            var results = await Task.WhenAll(s.Finish(s.Ana), s.Finish(s.Jelena));

            results.Count(r => r.StatusCode == HttpStatusCode.OK).ShouldBe(1);
            await Problem(results.Single(r => r.StatusCode != HttpStatusCode.OK), HttpStatusCode.Conflict, "job_not_assigned");
            (await s.StatusOf()).ShouldBe(JobStatus.Done);
        }
    }

    [Fact]
    public async Task AC5_A_double_tap_on_finish_one_200_one_409()
    {
        for (var i = 0; i < Rounds; i++)
        {
            var s = await Hired(factory);
            var results = await Task.WhenAll(s.Finish(s.Ana), s.Finish(s.Ana));

            results.Count(r => r.StatusCode == HttpStatusCode.OK).ShouldBe(1);
            results.Count(r => r.StatusCode == HttpStatusCode.Conflict).ShouldBe(1);
        }
    }

    [Fact]
    public async Task Hire_and_finish_race_the_finish_is_never_applied_to_an_open_job()
    {
        for (var i = 0; i < Rounds; i++)
        {
            var s = await Hired(factory);
            var open = await s.Db(async db =>
            {
                var job = Job.Post(s.Ana.Id, s.W.Trade, "Open job", "Open description.", s.W.Hood, "Bežanijska kosa", "9", null, null, null, null, null, DateTimeOffset.UtcNow);
                var bid = Bid.Create(job, s.Nikola.Id, DateTimeOffset.UtcNow.AddDays(1), DateTimeOffset.UtcNow.AddDays(1).AddHours(2), 1000, 2000, null, DateTimeOffset.UtcNow);
                db.Jobs.Add(job);
                db.Bids.Add(bid);
                await db.SaveChangesAsync();
                return (JobId: job.Id, BidId: bid.Id);
            });

            var hire = s.Ana.Http.PostAsJsonAsync($"/api/jobs/{open.JobId}/hire", new { bidId = open.BidId });
            var finish = s.Ana.Http.PostAsync($"/api/jobs/{open.JobId}/finish", null);
            var results = await Task.WhenAll(hire, finish);

            results.ShouldAllBe(r => r.StatusCode != HttpStatusCode.InternalServerError);
            hire.Result.StatusCode.ShouldBe(HttpStatusCode.OK);
            // Finish either ran first on the Open job (409) or after the hire (200).
            var finishStatus = finish.Result.StatusCode;
            (finishStatus == HttpStatusCode.OK || finishStatus == HttpStatusCode.Conflict).ShouldBeTrue();
            var final = await s.Db(db => db.Jobs.Where(j => j.Id == open.JobId).Select(j => j.Status).SingleAsync());
            final.ShouldBe(finishStatus == HttpStatusCode.OK ? JobStatus.Done : JobStatus.Assigned);
        }
    }
}
