using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Handyman.Api.Data;
using Handyman.Api.Domain.Entities;
using Handyman.Api.Tests.Infrastructure;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Shouldly;

namespace Handyman.Api.Tests.Acceptance;

/// <summary>QA gap tests for US-0083: blocked and pending callers, rating gate, actions after cancel, My bids and My requests.</summary>
public class US_0083_QaAdversarialTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    private sealed record World(int Trade, int Hood);
    private sealed record Actor(Guid Id, HttpClient Http);

    private async Task<T> Db<T>(Func<AppDbContext, Task<T>> work)
    {
        using var scope = factory.Services.CreateScope();
        return await work(scope.ServiceProvider.GetRequiredService<AppDbContext>());
    }

    private async Task<World> NewWorld() => await Db(async db =>
    {
        var municipality = await db.Areas.Where(a => a.Kind == AreaKind.Municipality).OrderBy(a => a.Id).FirstAsync();
        var hood = new Area { Name = "Hood " + Guid.NewGuid().ToString("N")[..8], Kind = AreaKind.Neighborhood, ParentId = municipality.Id };
        var trade = new Trade { Name = "Trade " + Guid.NewGuid().ToString("N")[..8] };
        db.Areas.Add(hood);
        db.Trades.Add(trade);
        await db.SaveChangesAsync();
        return new World(trade.Id, hood.Id);
    });

    private async Task<Actor> NewClient()
    {
        var id = await factory.SeedUserAsync(role: UserRole.Client);
        return new Actor(id, factory.ClientFor(id));
    }

    private async Task<Actor> NewWorker(World w, bool approved = true)
    {
        var id = await factory.SeedUserAsync(role: UserRole.Worker);
        await Db(async db =>
        {
            var profile = WorkerProfile.Create(id, "Bio");
            if (approved) profile.ApprovedAt = DateTimeOffset.UtcNow;
            db.WorkerProfiles.Add(profile);
            db.WorkerTrades.Add(new WorkerTrade { WorkerId = id, TradeId = w.Trade });
            db.WorkerAreas.Add(new WorkerArea { WorkerId = id, AreaId = w.Hood });
            await db.SaveChangesAsync();
            return 0;
        });
        return new Actor(id, factory.ClientFor(id));
    }

    private async Task<Guid> AddJob(Guid clientId, World w)
    {
        var job = Job.Post(clientId, w.Trade, "Dishwasher is dead", "It does not start.", w.Hood, "Bezanijska kosa", "24", "2", "3", "12", "Ring twice", null,
            DateTimeOffset.UtcNow);
        await Db(async db => { db.Jobs.Add(job); await db.SaveChangesAsync(); return 0; });
        return job.Id;
    }

    private async Task<Guid> AddBid(Guid jobId, Guid workerId)
    {
        var bid = Bid.Create(new Job { Id = jobId }, workerId, DateTimeOffset.UtcNow.AddDays(1), DateTimeOffset.UtcNow.AddDays(1).AddHours(3), 1500, 2500, "Note", DateTimeOffset.UtcNow);
        await Db(async db => { db.Bids.Add(bid); await db.SaveChangesAsync(); return 0; });
        return bid.Id;
    }

    private static Task<HttpResponseMessage> Cancel(HttpClient http, Guid id) => http.PostAsync($"/api/jobs/{id}/cancel", null);

    private static object BidBody() => new
    {
        arrivalWindowStart = DateTimeOffset.UtcNow.AddHours(26), arrivalWindowEnd = DateTimeOffset.UtcNow.AddHours(28), diagnosticFee = 1000, hourlyRate = 2000,
    };

    private static async Task Code(HttpResponseMessage r, HttpStatusCode status, string code)
    {
        var raw = await r.Content.ReadAsStringAsync();
        r.StatusCode.ShouldBe(status, raw);
        JsonDocument.Parse(raw).RootElement.GetProperty("code").GetString().ShouldBe(code);
    }

    private Task<JobStatus> StatusOf(Guid job) => Db(db => db.Jobs.Where(j => j.Id == job).Select(j => j.Status).SingleAsync());

    [Fact]
    public async Task Cancel_returns_403_user_blocked_for_a_blocked_client_and_changes_nothing()
    {
        var w = await NewWorld();
        var ana = await NewClient();
        var job = await AddJob(ana.Id, w);
        await factory.SetBlockedAtAsync(ana.Id, DateTimeOffset.UtcNow);
        await Code(await Cancel(ana.Http, job), HttpStatusCode.Forbidden, "user_blocked");
        (await StatusOf(job)).ShouldBe(JobStatus.Open);
    }

    [Fact]
    public async Task Cancel_by_a_pending_worker_is_refused_and_changes_nothing()
    {
        var w = await NewWorld();
        var ana = await NewClient();
        var job = await AddJob(ana.Id, w);
        var pending = await NewWorker(w, approved: false);
        var r = await Cancel(pending.Http, job);
        ((int)r.StatusCode).ShouldBeOneOf(403, 404);
        (await StatusOf(job)).ShouldBe(JobStatus.Open);
    }

    [Fact]
    public async Task A_client_who_owes_a_rating_can_still_cancel_an_open_request()
    {
        var w = await NewWorld();
        var ana = await NewClient();
        var worker = await NewWorker(w);
        var done = await AddJob(ana.Id, w);
        var bid = await AddBid(done, worker.Id);
        await Db(async db =>
        {
            var j = await db.Jobs.SingleAsync(x => x.Id == done);
            var bids = await db.Bids.Where(b => b.JobId == done).ToListAsync();
            j.Hire(bids.Single(b => b.Id == bid), bids);
            await db.SaveChangesAsync();
            return 0;
        });
        await Db(db => db.Jobs.Where(j => j.Id == done).ExecuteUpdateAsync(s => s.SetProperty(j => j.Status, JobStatus.Done)));
        var open = await AddJob(ana.Id, w);
        var r = await Cancel(ana.Http, open);
        r.StatusCode.ShouldBe(HttpStatusCode.OK, await r.Content.ReadAsStringAsync());
        (await StatusOf(open)).ShouldBe(JobStatus.Cancelled);
    }

    [Fact]
    public async Task After_cancel_hire_withdraw_and_new_bid_are_all_refused_with_job_not_open()
    {
        var w = await NewWorld();
        var ana = await NewClient();
        var job = await AddJob(ana.Id, w);
        var jelena = await NewWorker(w);
        var bid = await AddBid(job, jelena.Id);
        var late = await NewWorker(w);
        (await Cancel(ana.Http, job)).StatusCode.ShouldBe(HttpStatusCode.OK);

        await Code(await ana.Http.PostAsJsonAsync($"/api/jobs/{job}/hire", new { bidId = bid }), HttpStatusCode.Conflict, "job_not_open");
        await Code(await jelena.Http.DeleteAsync($"/api/bids/{bid}"), HttpStatusCode.Conflict, "job_not_open");
        // A worker with no bid cannot see the cancelled job.
        await Code(await late.Http.PostAsJsonAsync($"/api/jobs/{job}/bids", BidBody()), HttpStatusCode.Conflict, "job_not_open");
        (await Db(db => db.Bids.Where(b => b.Id == bid).Select(b => b.Status).SingleAsync())).ShouldBe(BidStatus.Active);
    }

    [Fact]
    public async Task Cancel_works_when_every_bid_is_withdrawn()
    {
        var w = await NewWorld();
        var ana = await NewClient();
        var job = await AddJob(ana.Id, w);
        var jelena = await NewWorker(w);
        var bid = await AddBid(job, jelena.Id);
        (await jelena.Http.DeleteAsync($"/api/bids/{bid}")).StatusCode.ShouldBe(HttpStatusCode.NoContent);
        (await Cancel(ana.Http, job)).StatusCode.ShouldBe(HttpStatusCode.OK);
        (await Db(db => db.Bids.Where(b => b.Id == bid).Select(b => b.Status).SingleAsync())).ShouldBe(BidStatus.Withdrawn);
    }

    [Fact]
    public async Task My_bids_and_my_requests_report_the_cancelled_job()
    {
        var w = await NewWorld();
        var ana = await NewClient();
        var job = await AddJob(ana.Id, w);
        var jelena = await NewWorker(w);
        var bid = await AddBid(job, jelena.Id);
        (await Cancel(ana.Http, job)).StatusCode.ShouldBe(HttpStatusCode.OK);

        var mine = JsonDocument.Parse(await jelena.Http.GetStringAsync("/api/bids/mine")).RootElement.GetProperty("items");
        var row = mine.EnumerateArray().Single(i => i.GetProperty("id").GetGuid() == bid);
        row.GetProperty("status").GetString().ShouldBe("active");
        row.GetProperty("jobStatus").GetString().ShouldBe("cancelled");

        var jobs = JsonDocument.Parse(await ana.Http.GetStringAsync("/api/jobs/mine")).RootElement.GetProperty("items");
        jobs.EnumerateArray().Single(i => i.GetProperty("id").GetGuid() == job).GetProperty("status").GetString().ShouldBe("cancelled");

        var detail = await jelena.Http.GetStringAsync($"/api/jobs/{job}");
        detail.ShouldNotContain("cancelledBy");
        detail.ShouldNotContain("\"entrance\"");
    }
}
