using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Handyman.Api.Domain.Entities;
using Handyman.Api.Tests.Infrastructure;
using Microsoft.EntityFrameworkCore;
using Shouldly;
using static Handyman.Api.Tests.Acceptance.CancelScene;

namespace Handyman.Api.Tests.Acceptance;

/// <summary>US-0087 (cancel part): cancel against hire, bid, withdraw and cancel. Each race runs 20 times on fresh data; no 500, final rows match the answers.</summary>
public class US_0087_CancelRaceTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    private const int Rounds = 20;

    private sealed record OpenJob(Guid JobId, Guid JelenaBid, Guid NikolaBid, CancelScene.Actor Third);

    private static async Task<OpenJob> NewOpenJob(CancelScene s)
    {
        var third = await s.NewWorker();
        var (jobId, jb, nb) = await s.Db(async db =>
        {
            var job = Job.Post(s.Ana.Id, s.W.Trade, "Open job", "Open description.", s.W.Hood, "Bežanijska kosa", "9", null, null, null, null, null, DateTimeOffset.UtcNow);
            var a = Bid.Create(job, s.Jelena.Id, DateTimeOffset.UtcNow.AddDays(1), DateTimeOffset.UtcNow.AddDays(1).AddHours(2), 1000, 2000, null, DateTimeOffset.UtcNow);
            var b = Bid.Create(job, s.Nikola.Id, DateTimeOffset.UtcNow.AddDays(1), DateTimeOffset.UtcNow.AddDays(1).AddHours(2), 1000, 2000, null, DateTimeOffset.UtcNow);
            db.Jobs.Add(job);
            db.Bids.AddRange(a, b);
            await db.SaveChangesAsync();
            return (job.Id, a.Id, b.Id);
        });
        return new OpenJob(jobId, jb, nb, third);
    }

    private static Task<HttpResponseMessage> Hire(CancelScene s, OpenJob o) =>
        s.Ana.Http.PostAsJsonAsync($"/api/jobs/{o.JobId}/hire", new { bidId = o.JelenaBid });
    private static Task<HttpResponseMessage> CancelOpen(CancelScene s, OpenJob o) => s.Ana.Http.PostAsync($"/api/jobs/{o.JobId}/cancel", null);
    private static Task<HttpResponseMessage> NewBid(OpenJob o) =>
        o.Third.Http.PostAsJsonAsync($"/api/jobs/{o.JobId}/bids", new
        {
            arrivalWindowStart = DateTimeOffset.UtcNow.AddDays(1),
            arrivalWindowEnd = DateTimeOffset.UtcNow.AddDays(1).AddHours(2),
            diagnosticFee = 1000,
            hourlyRate = 2000,
        });
    private static Task<HttpResponseMessage> Withdraw(CancelScene s, Guid bidId, CancelScene.Actor who) => who.Http.DeleteAsync($"/api/bids/{bidId}");

    private static async Task<string?> CodeOf(HttpResponseMessage r) =>
        JsonDocument.Parse(await r.Content.ReadAsStringAsync()).RootElement.GetProperty("code").GetString();

    private static Task<JobStatus> StatusOf(CancelScene s, Guid job) => s.Db(db => db.Jobs.Where(j => j.Id == job).Select(j => j.Status).SingleAsync());
    private static Task<BidStatus> BidStatusOf(CancelScene s, Guid bid) => s.Db(db => db.Bids.Where(b => b.Id == bid).Select(b => b.Status).SingleAsync());

    [Fact]
    public async Task AC1_Hire_and_cancel_race_the_job_always_ends_cancelled()
    {
        for (var i = 0; i < Rounds; i++)
        {
            var s = await Hired(factory);
            var o = await NewOpenJob(s);

            var results = await Task.WhenAll(Hire(s, o), CancelOpen(s, o));
            var hire = results[0];
            var cancel = results[1];

            cancel.StatusCode.ShouldBe(HttpStatusCode.OK);
            if (hire.StatusCode == HttpStatusCode.OK)
            {
                (await BidStatusOf(s, o.JelenaBid)).ShouldBe(BidStatus.Accepted);
            }
            else
            {
                hire.StatusCode.ShouldBe(HttpStatusCode.Conflict);
                (await CodeOf(hire)).ShouldBe("job_not_open");
                (await BidStatusOf(s, o.JelenaBid)).ShouldBe(BidStatus.Active);
            }
            (await StatusOf(s, o.JobId)).ShouldBe(JobStatus.Cancelled);
        }
    }

    [Fact]
    public async Task AC2_Bid_and_cancel_race_no_bid_is_created_after_the_cancel()
    {
        for (var i = 0; i < Rounds; i++)
        {
            var s = await Hired(factory);
            var o = await NewOpenJob(s);

            var results = await Task.WhenAll(NewBid(o), CancelOpen(s, o));
            var bid = results[0];

            results[1].StatusCode.ShouldBe(HttpStatusCode.OK);
            var rows = await s.Db(db => db.Bids.CountAsync(b => b.JobId == o.JobId && b.WorkerId == o.Third.Id));
            if (bid.StatusCode == HttpStatusCode.Created) rows.ShouldBe(1);
            else
            {
                bid.StatusCode.ShouldBe(HttpStatusCode.Conflict);
                (await CodeOf(bid)).ShouldBe("job_not_open");
                rows.ShouldBe(0);
            }
            (await StatusOf(s, o.JobId)).ShouldBe(JobStatus.Cancelled);
        }
    }

    [Fact]
    public async Task AC3_Withdraw_and_cancel_race_withdraw_is_204_or_409_and_the_bid_matches()
    {
        for (var i = 0; i < Rounds; i++)
        {
            var s = await Hired(factory);
            var o = await NewOpenJob(s);

            var results = await Task.WhenAll(Withdraw(s, o.JelenaBid, s.Jelena), CancelOpen(s, o));
            var withdraw = results[0];

            results[1].StatusCode.ShouldBe(HttpStatusCode.OK);
            if (withdraw.StatusCode == HttpStatusCode.NoContent)
                (await BidStatusOf(s, o.JelenaBid)).ShouldBe(BidStatus.Withdrawn);
            else
            {
                withdraw.StatusCode.ShouldBe(HttpStatusCode.Conflict);
                (await CodeOf(withdraw)).ShouldBe("job_not_open");
                (await BidStatusOf(s, o.JelenaBid)).ShouldBe(BidStatus.Active);
            }
            (await StatusOf(s, o.JobId)).ShouldBe(JobStatus.Cancelled);
        }
    }

    [Fact]
    public async Task Hire_bid_withdraw_and_cancel_all_at_once_no_500_and_the_job_ends_cancelled()
    {
        for (var i = 0; i < Rounds; i++)
        {
            var s = await Hired(factory);
            var o = await NewOpenJob(s);

            var results = await Task.WhenAll(Hire(s, o), NewBid(o), Withdraw(s, o.NikolaBid, s.Nikola), CancelOpen(s, o));

            results.ShouldAllBe(r => (int)r.StatusCode < 500);
            results[3].StatusCode.ShouldBe(HttpStatusCode.OK);
            (await StatusOf(s, o.JobId)).ShouldBe(JobStatus.Cancelled);
            var bids = await s.Db(db => db.Bids.Where(b => b.JobId == o.JobId).ToListAsync());
            bids.Count(b => b.WorkerId == o.Third.Id).ShouldBe(results[1].StatusCode == HttpStatusCode.Created ? 1 : 0);
            (bids.Single(b => b.Id == o.NikolaBid).Status == BidStatus.Withdrawn).ShouldBe(results[2].StatusCode == HttpStatusCode.NoContent);
            (bids.Single(b => b.Id == o.JelenaBid).Status == BidStatus.Accepted).ShouldBe(results[0].StatusCode == HttpStatusCode.OK);
        }
    }

    [Fact]
    public async Task AC5_Client_and_worker_cancelling_together_one_200_one_409_and_cancelledBy_names_the_winner()
    {
        for (var i = 0; i < Rounds; i++)
        {
            var s = await Hired(factory);
            var results = await Task.WhenAll(s.Cancel(s.Ana), s.Cancel(s.Jelena));

            results.Count(r => r.StatusCode == HttpStatusCode.OK).ShouldBe(1);
            var loser = results.Single(r => r.StatusCode != HttpStatusCode.OK);
            await Problem(loser, HttpStatusCode.Conflict, "job_not_cancellable");
            var clientWon = results[0].StatusCode == HttpStatusCode.OK;
            var by = await s.Db(db => db.Jobs.Where(j => j.Id == s.Job).Select(j => new { j.Status, j.CancelledById }).SingleAsync());
            by.Status.ShouldBe(JobStatus.Cancelled);
            by.CancelledById.ShouldBe(clientWon ? s.Ana.Id : s.Jelena.Id);
            (await Ok(await s.Get(s.Ana))).GetProperty("cancelledBy").GetString().ShouldBe(clientWon ? "client" : "worker");
        }
    }

    [Fact]
    public async Task AC5_A_double_tap_on_cancel_by_the_client_or_the_worker_one_200_one_409()
    {
        for (var i = 0; i < Rounds; i++)
        {
            var s = await Hired(factory);
            var who = i % 2 == 0 ? s.Ana : s.Jelena;
            var results = await Task.WhenAll(s.Cancel(who), s.Cancel(who));

            results.Count(r => r.StatusCode == HttpStatusCode.OK).ShouldBe(1);
            await Problem(results.Single(r => r.StatusCode != HttpStatusCode.OK), HttpStatusCode.Conflict, "job_not_cancellable");
            (await s.StatusOf()).ShouldBe(JobStatus.Cancelled);
        }
    }

    [Fact]
    public async Task Many_jobs_cancelled_and_bid_on_in_parallel_finish_without_a_500()
    {
        var s = await Hired(factory);
        var jobs = new List<OpenJob>();
        for (var i = 0; i < 10; i++) jobs.Add(await NewOpenJob(s));

        var tasks = jobs.SelectMany(o => new[] { CancelOpen(s, o), NewBid(o), Hire(s, o) }).ToArray();
        var results = await Task.WhenAll(tasks);

        results.ShouldAllBe(r => (int)r.StatusCode < 500);
        foreach (var o in jobs) (await StatusOf(s, o.JobId)).ShouldBe(JobStatus.Cancelled);
    }
}
