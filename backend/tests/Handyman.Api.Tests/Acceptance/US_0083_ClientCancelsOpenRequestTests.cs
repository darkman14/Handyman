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

/// <summary>US-0083: POST /api/jobs/{id}/cancel on an Open job, through HTTP against a real Postgres. Every test makes its own data.</summary>
public class US_0083_ClientCancelsOpenRequestTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    private sealed record World(int Trade, int Hood);
    private sealed record Actor(Guid Id, HttpClient Http);
    private sealed record Scene(World World, Actor Ana, Guid Job, Actor Jelena, Guid JelenaBid, Actor Nikola, Guid NikolaBid);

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

    private async Task<Actor> NewAdmin()
    {
        var id = await factory.SeedUserAsync(role: UserRole.Admin);
        return new Actor(id, factory.ClientFor(id));
    }

    private async Task<Actor> NewWorker(World? w, bool approved = true)
    {
        var id = await factory.SeedUserAsync(role: UserRole.Worker);
        await Db(async db =>
        {
            var profile = WorkerProfile.Create(id, "Bio");
            if (approved) profile.ApprovedAt = DateTimeOffset.UtcNow;
            db.WorkerProfiles.Add(profile);
            if (w is not null)
            {
                db.WorkerTrades.Add(new WorkerTrade { WorkerId = id, TradeId = w.Trade });
                db.WorkerAreas.Add(new WorkerArea { WorkerId = id, AreaId = w.Hood });
            }
            await db.SaveChangesAsync();
            return 0;
        });
        return new Actor(id, factory.ClientFor(id));
    }

    private async Task<Guid> AddJob(Guid clientId, World w)
    {
        var job = Job.Post(clientId, w.Trade, "Dishwasher is dead", "It does not start.", w.Hood, "Bežanijska kosa", "24", "2", "3", "12", "Ring twice", null,
            DateTimeOffset.UtcNow);
        await Db(async db =>
        {
            db.Jobs.Add(job);
            await db.SaveChangesAsync();
            return 0;
        });
        return job.Id;
    }

    private async Task<Guid> AddBid(Guid jobId, Guid workerId, BidStatus status = BidStatus.Active)
    {
        var bid = Bid.Create(new Job { Id = jobId }, workerId, DateTimeOffset.UtcNow.AddDays(1), DateTimeOffset.UtcNow.AddDays(1).AddHours(3), 1500, 2500,
            "Note", DateTimeOffset.UtcNow);
        await Db(async db =>
        {
            db.Bids.Add(bid);
            await db.SaveChangesAsync();
            if (status != BidStatus.Active)
                await db.Bids.Where(b => b.Id == bid.Id).ExecuteUpdateAsync(s => s.SetProperty(b => b.Status, status));
            return 0;
        });
        return bid.Id;
    }

    private async Task<Scene> NewScene()
    {
        var w = await NewWorld();
        var ana = await NewClient();
        var job = await AddJob(ana.Id, w);
        var jelena = await NewWorker(w);
        var nikola = await NewWorker(w);
        return new Scene(w, ana, job, jelena, await AddBid(job, jelena.Id), nikola, await AddBid(job, nikola.Id));
    }

    private Task Hire(Guid jobId, Guid bidId) => Db(async db =>
    {
        var job = await db.Jobs.SingleAsync(j => j.Id == jobId);
        var bids = await db.Bids.Where(b => b.JobId == jobId).ToListAsync();
        job.Hire(bids.Single(b => b.Id == bidId), bids);
        await db.SaveChangesAsync();
        return 0;
    });

    private Task SetStatus(Guid jobId, JobStatus status) =>
        Db(db => db.Jobs.Where(j => j.Id == jobId).ExecuteUpdateAsync(s => s.SetProperty(j => j.Status, status)));

    private static Task<HttpResponseMessage> Cancel(HttpClient http, Guid jobId) => http.PostAsync($"/api/jobs/{jobId}/cancel", null);

    private static async Task<JsonElement> Ok(HttpResponseMessage r)
    {
        var raw = await r.Content.ReadAsStringAsync();
        r.StatusCode.ShouldBe(HttpStatusCode.OK, raw);
        return JsonDocument.Parse(raw).RootElement;
    }

    private static async Task Problem(HttpResponseMessage r, HttpStatusCode status, string code)
    {
        var raw = await r.Content.ReadAsStringAsync();
        r.StatusCode.ShouldBe(status, raw);
        JsonDocument.Parse(raw).RootElement.GetProperty("code").GetString().ShouldBe(code);
    }

    // ---------- AC2 ----------

    [Fact]
    public async Task Cancel_by_the_client_answers_the_cancelled_job_and_records_who()
    {
        var s = await NewScene();

        var job = await Ok(await Cancel(s.Ana.Http, s.Job));

        job.GetProperty("id").GetGuid().ShouldBe(s.Job);
        job.GetProperty("status").GetString().ShouldBe("cancelled");
        job.GetProperty("cancelledBy").GetString().ShouldBe("client");
        job.GetProperty("bidCount").GetInt32().ShouldBe(2);
        (await Db(db => db.Jobs.Where(j => j.Id == s.Job).Select(j => j.CancelledById).SingleAsync())).ShouldBe(s.Ana.Id);
    }

    [Fact]
    public async Task Cancel_works_without_bids()
    {
        var w = await NewWorld();
        var ana = await NewClient();
        var job = await AddJob(ana.Id, w);

        (await Ok(await Cancel(ana.Http, job))).GetProperty("status").GetString().ShouldBe("cancelled");
    }

    [Fact]
    public async Task Cancelled_job_is_shown_as_cancelled_to_the_client_on_get_and_in_the_list()
    {
        var s = await NewScene();
        await Cancel(s.Ana.Http, s.Job);

        var one = await Ok(await s.Ana.Http.GetAsync($"/api/jobs/{s.Job}"));
        one.GetProperty("status").GetString().ShouldBe("cancelled");
        one.GetProperty("cancelledBy").GetString().ShouldBe("client");

        var list = await Ok(await s.Ana.Http.GetAsync("/api/jobs/mine"));
        var raw = list.ToString();
        raw.ShouldContain("cancelled");
    }

    [Fact]
    public async Task Open_job_does_not_carry_cancelledBy()
    {
        var s = await NewScene();

        var one = await Ok(await s.Ana.Http.GetAsync($"/api/jobs/{s.Job}"));

        one.TryGetProperty("cancelledBy", out _).ShouldBeFalse();
    }

    // ---------- bids do not change ----------

    [Fact]
    public async Task Cancel_leaves_bid_statuses_unchanged()
    {
        var s = await NewScene();
        var third = await NewWorker(s.World);
        var withdrawn = await AddBid(s.Job, third.Id, BidStatus.Withdrawn);

        await Ok(await Cancel(s.Ana.Http, s.Job));

        var statuses = await Db(db => db.Bids.Where(b => b.JobId == s.Job).ToDictionaryAsync(b => b.Id, b => b.Status));
        statuses[s.JelenaBid].ShouldBe(BidStatus.Active);
        statuses[s.NikolaBid].ShouldBe(BidStatus.Active);
        statuses[withdrawn].ShouldBe(BidStatus.Withdrawn);
    }

    // ---------- AC3 ----------

    [Fact]
    public async Task After_cancel_a_matching_worker_without_a_bid_no_longer_sees_the_job_and_cannot_bid()
    {
        var s = await NewScene();
        var other = await NewWorker(s.World);
        await Cancel(s.Ana.Http, s.Job);

        await Problem(await other.Http.GetAsync($"/api/jobs/{s.Job}"), HttpStatusCode.NotFound, "job_not_found");
        var open = await Ok(await other.Http.GetAsync("/api/jobs/open"));
        open.ToString().ShouldNotContain(s.Job.ToString());

        var bid = await other.Http.PostAsJsonAsync($"/api/jobs/{s.Job}/bids", new
        {
            arrivalWindowStart = DateTimeOffset.UtcNow.AddDays(1),
            arrivalWindowEnd = DateTimeOffset.UtcNow.AddDays(1).AddHours(2),
            diagnosticFee = 1000,
            hourlyRate = 2000,
        });
        await Problem(bid, HttpStatusCode.Conflict, "job_not_open");
    }

    // ---------- AC4 ----------

    [Fact]
    public async Task After_cancel_a_bidder_sees_the_job_as_cancelled_without_the_address_or_cancelledBy_and_the_bid_keeps_its_status()
    {
        var s = await NewScene();
        await Cancel(s.Ana.Http, s.Job);

        var job = await Ok(await s.Jelena.Http.GetAsync($"/api/jobs/{s.Job}"));
        job.GetProperty("status").GetString().ShouldBe("cancelled");
        job.TryGetProperty("houseNumber", out _).ShouldBeFalse();
        job.TryGetProperty("client", out _).ShouldBeFalse();
        job.TryGetProperty("cancelledBy", out _).ShouldBeFalse();
        job.GetProperty("myBid").GetProperty("status").GetString().ShouldBe("active");

        var mine = await Ok(await s.Jelena.Http.GetAsync("/api/bids/mine"));
        var raw = mine.ToString();
        raw.ShouldContain(s.Job.ToString());
        raw.ShouldContain("cancelled");
    }

    // ---------- AC5 and errors ----------

    [Theory]
    [InlineData(JobStatus.Done)]
    [InlineData(JobStatus.Closed)]
    [InlineData(JobStatus.Cancelled)]
    public async Task Cancel_returns_409_job_not_cancellable_for_finished_jobs(JobStatus status)
    {
        var w = await NewWorld();
        var ana = await NewClient();
        var job = await AddJob(ana.Id, w);
        await SetStatus(job, status);

        await Problem(await Cancel(ana.Http, job), HttpStatusCode.Conflict, "job_not_cancellable");
    }

    [Fact]
    public async Task Cancelling_twice_gives_409_the_second_time()
    {
        var s = await NewScene();
        await Ok(await Cancel(s.Ana.Http, s.Job));

        await Problem(await Cancel(s.Ana.Http, s.Job), HttpStatusCode.Conflict, "job_not_cancellable");
    }

    [Fact]
    public async Task Two_simultaneous_cancels_one_wins_one_gets_409()
    {
        var s = await NewScene();

        var results = await Task.WhenAll(Cancel(s.Ana.Http, s.Job), Cancel(s.Ana.Http, s.Job));

        results.Select(r => r.StatusCode).OrderBy(c => c).ShouldBe([HttpStatusCode.OK, HttpStatusCode.Conflict]);
    }

    [Fact]
    public async Task Cancel_returns_404_for_another_clients_job_and_for_an_unknown_job_and_changes_nothing()
    {
        var s = await NewScene();
        var mia = await NewClient();

        await Problem(await Cancel(mia.Http, s.Job), HttpStatusCode.NotFound, "job_not_found");
        await Problem(await Cancel(s.Ana.Http, Guid.NewGuid()), HttpStatusCode.NotFound, "job_not_found");
        (await Db(db => db.Jobs.Where(j => j.Id == s.Job).Select(j => j.Status).SingleAsync())).ShouldBe(JobStatus.Open);
    }

    [Fact]
    public async Task Cancel_returns_403_not_allowed_to_a_worker_who_can_see_the_open_job()
    {
        var s = await NewScene();
        var other = await NewWorker(s.World);

        await Problem(await Cancel(s.Jelena.Http, s.Job), HttpStatusCode.Forbidden, "not_allowed"); // bidder
        await Problem(await Cancel(other.Http, s.Job), HttpStatusCode.Forbidden, "not_allowed");    // matched, no bid
        (await Db(db => db.Jobs.Where(j => j.Id == s.Job).Select(j => j.Status).SingleAsync())).ShouldBe(JobStatus.Open);
    }

    [Fact]
    public async Task Cancel_returns_404_to_a_worker_who_cannot_see_the_job()
    {
        var s = await NewScene();
        var elsewhere = await NewWorker(await NewWorld());
        var pending = await NewWorker(s.World, approved: false);

        await Problem(await Cancel(elsewhere.Http, s.Job), HttpStatusCode.NotFound, "job_not_found");
        await Problem(await Cancel(pending.Http, s.Job), HttpStatusCode.NotFound, "job_not_found");
    }

    [Fact]
    public async Task Cancel_returns_403_not_allowed_to_an_admin()
    {
        var s = await NewScene();
        var admin = await NewAdmin();

        await Problem(await Cancel(admin.Http, s.Job), HttpStatusCode.Forbidden, "not_allowed");
    }

    [Fact]
    public async Task Cancel_returns_401_without_a_token()
    {
        var s = await NewScene();

        var r = await factory.CreateClient().PostAsync($"/api/jobs/{s.Job}/cancel", null);

        r.StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
    }

    [Fact]
    public async Task Cancel_returns_404_profile_missing_for_a_token_without_a_profile()
    {
        var s = await NewScene();

        var r = await Cancel(factory.ClientFor(Guid.NewGuid()), s.Job);

        await Problem(r, HttpStatusCode.NotFound, "profile_missing");
    }

    // ---------- Assigned (US-0084, US-0096): the domain path works, so those stories are small ----------

    [Fact]
    public async Task Cancel_by_the_client_after_a_hire_keeps_bid_statuses_and_names_the_client()
    {
        var s = await NewScene();
        await Hire(s.Job, s.JelenaBid);

        var job = await Ok(await Cancel(s.Ana.Http, s.Job));

        job.GetProperty("status").GetString().ShouldBe("cancelled");
        job.GetProperty("cancelledBy").GetString().ShouldBe("client");
        (await Db(db => db.Bids.Where(b => b.Id == s.JelenaBid).Select(b => b.Status).SingleAsync())).ShouldBe(BidStatus.Accepted);
        (await Db(db => db.Bids.Where(b => b.Id == s.NikolaBid).Select(b => b.Status).SingleAsync())).ShouldBe(BidStatus.Rejected);
    }

    [Fact]
    public async Task Cancel_by_the_hired_worker_shows_cancelledBy_worker_to_the_client_and_the_worker_but_not_to_other_bidders()
    {
        var s = await NewScene();
        await Hire(s.Job, s.JelenaBid);

        var answer = await Ok(await Cancel(s.Jelena.Http, s.Job));
        answer.GetProperty("status").GetString().ShouldBe("cancelled");
        answer.GetProperty("cancelledBy").GetString().ShouldBe("worker");
        answer.TryGetProperty("houseNumber", out _).ShouldBeFalse();

        (await Ok(await s.Ana.Http.GetAsync($"/api/jobs/{s.Job}"))).GetProperty("cancelledBy").GetString().ShouldBe("worker");
        (await Ok(await s.Nikola.Http.GetAsync($"/api/jobs/{s.Job}"))).TryGetProperty("cancelledBy", out _).ShouldBeFalse();
    }

    [Fact]
    public async Task A_rejected_bidder_cannot_cancel_an_assigned_job()
    {
        var s = await NewScene();
        await Hire(s.Job, s.JelenaBid);

        await Problem(await Cancel(s.Nikola.Http, s.Job), HttpStatusCode.NotFound, "job_not_found");
    }

    [Fact]
    public void Domain_Cancel_records_who_cancelled()
    {
        var clientId = Guid.NewGuid();
        var job = Job.Post(clientId, 1, "t", "d", 1, "s", "1", null, null, null, null, null, DateTimeOffset.UtcNow);

        job.CancelledBy.ShouldBeNull();
        job.Cancel(clientId);

        job.Status.ShouldBe(JobStatus.Cancelled);
        job.CancelledById.ShouldBe(clientId);
        job.CancelledBy.ShouldBe("client");
    }
}
