using System.Net;
using System.Text.Json;
using Handyman.Api.Data;
using Handyman.Api.Domain.Entities;
using Handyman.Api.Tests.Infrastructure;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Shouldly;

namespace Handyman.Api.Tests.Acceptance;

/// <summary>Builds per-test data for the cancel-after-hire stories (US-0084, US-0096): Ana's job, Jelena hired, Nikola rejected.</summary>
internal sealed class CancelScene
{
    public sealed record World(int Trade, int Hood);
    public sealed record Actor(Guid Id, HttpClient Http, string Phone);

    private readonly ApiFactory _factory;
    public World W { get; private set; } = null!;
    public Actor Ana { get; private set; } = null!;
    public Actor Jelena { get; private set; } = null!;
    public Actor Nikola { get; private set; } = null!;
    public Guid Job { get; private set; }
    public Guid JelenaBid { get; private set; }
    public Guid NikolaBid { get; private set; }

    private CancelScene(ApiFactory factory) => _factory = factory;

    public static async Task<CancelScene> Hired(ApiFactory factory)
    {
        var s = new CancelScene(factory);
        s.W = await s.Db(async db =>
        {
            var municipality = await db.Areas.Where(a => a.Kind == AreaKind.Municipality).OrderBy(a => a.Id).FirstAsync();
            var hood = new Area { Name = "Hood " + Guid.NewGuid().ToString("N")[..8], Kind = AreaKind.Neighborhood, ParentId = municipality.Id };
            var trade = new Trade { Name = "Trade " + Guid.NewGuid().ToString("N")[..8] };
            db.Areas.Add(hood);
            db.Trades.Add(trade);
            await db.SaveChangesAsync();
            return new World(trade.Id, hood.Id);
        });
        s.Ana = await s.NewUser(UserRole.Client);
        s.Jelena = await s.NewWorker();
        s.Nikola = await s.NewWorker();
        var job = Handyman.Api.Domain.Entities.Job.Post(s.Ana.Id, s.W.Trade, "Dishwasher is dead", "It does not start.", s.W.Hood, "Bežanijska kosa", "24", "2", "3", "12",
            "Ring twice", null, DateTimeOffset.UtcNow);
        s.Job = job.Id;
        var jb = NewBid(job, s.Jelena.Id);
        var nb = NewBid(job, s.Nikola.Id);
        s.JelenaBid = jb.Id;
        s.NikolaBid = nb.Id;
        await s.Db(async db =>
        {
            db.Jobs.Add(job);
            db.Bids.AddRange(jb, nb);
            await db.SaveChangesAsync();
            var bids = await db.Bids.Where(b => b.JobId == job.Id).ToListAsync();
            job.Hire(bids.Single(b => b.Id == jb.Id), bids);
            await db.SaveChangesAsync();
            return 0;
        });
        return s;
    }

    private static Bid NewBid(Handyman.Api.Domain.Entities.Job job, Guid workerId) =>
        Bid.Create(job, workerId, DateTimeOffset.UtcNow.AddDays(1), DateTimeOffset.UtcNow.AddDays(1).AddHours(3), 1500, 2500, "Note", DateTimeOffset.UtcNow);

    public async Task<T> Db<T>(Func<AppDbContext, Task<T>> work)
    {
        using var scope = _factory.Services.CreateScope();
        return await work(scope.ServiceProvider.GetRequiredService<AppDbContext>());
    }

    public async Task<Actor> NewUser(UserRole role)
    {
        var id = await _factory.SeedUserAsync(role: role);
        var phone = await Db(db => db.Users.Where(u => u.Id == id).Select(u => u.Phone).SingleAsync());
        return new Actor(id, _factory.ClientFor(id), phone);
    }

    public async Task<Actor> NewWorker(bool matching = true)
    {
        var actor = await NewUser(UserRole.Worker);
        await Db(async db =>
        {
            var profile = WorkerProfile.Create(actor.Id, "Bio");
            profile.ApprovedAt = DateTimeOffset.UtcNow;
            db.WorkerProfiles.Add(profile);
            if (matching && W is not null)
            {
                db.WorkerTrades.Add(new WorkerTrade { WorkerId = actor.Id, TradeId = W.Trade });
                db.WorkerAreas.Add(new WorkerArea { WorkerId = actor.Id, AreaId = W.Hood });
            }
            await db.SaveChangesAsync();
            return 0;
        });
        return actor;
    }

    public Task Revoke(Guid workerId) =>
        Db(db => db.WorkerProfiles.Where(p => p.UserId == workerId).ExecuteUpdateAsync(s => s.SetProperty(p => p.ApprovedAt, (DateTimeOffset?)null)));

    public Task SetStatus(JobStatus status) =>
        Db(db => db.Jobs.Where(j => j.Id == Job).ExecuteUpdateAsync(s => s.SetProperty(j => j.Status, status)));

    public Task<HttpResponseMessage> Cancel(Actor who) => who.Http.PostAsync($"/api/jobs/{Job}/cancel", null);
    public Task<HttpResponseMessage> Finish(Actor who) => who.Http.PostAsync($"/api/jobs/{Job}/finish", null);
    /// <summary>Posts a raw JSON body to the rating endpoint of this scene's job.</summary>
    public Task<HttpResponseMessage> RateRaw(Actor who, string json, Guid? job = null) =>
        who.Http.PostAsync($"/api/jobs/{job ?? Job}/rating", new StringContent(json, System.Text.Encoding.UTF8, "application/json"));
    public Task<HttpResponseMessage> Rate(Actor who, int stars, string? comment = null) =>
        RateRaw(who, JsonSerializer.Serialize(new { stars, comment }));
    /// <summary>Hired, then Finished through the API: the job is Done with nobody having rated.</summary>
    public static async Task<CancelScene> Done(ApiFactory factory)
    {
        var s = await Hired(factory);
        await Ok(await s.Finish(s.Ana));
        return s;
    }
    /// <summary>Another Done job (hired and finished through the domain) between the given client and worker; returns its id.</summary>
    public Task<Guid> ExtraDoneJob(Actor client, Actor worker) => Db(async db =>
    {
        var job = Handyman.Api.Domain.Entities.Job.Post(client.Id, W.Trade, "Extra job", "Another job.", W.Hood, "Bežanijska kosa", "5", null, null, null, null, null, DateTimeOffset.UtcNow);
        var bid = NewBid(job, worker.Id);
        db.Jobs.Add(job);
        db.Bids.Add(bid);
        await db.SaveChangesAsync();
        job.Hire(bid, [bid]);
        await db.SaveChangesAsync();
        job.Finish(DateTimeOffset.UtcNow);
        await db.SaveChangesAsync();
        return job.Id;
    });

    public Task<List<Rating>> RatingsOf(Guid? job = null) => Db(db => db.Ratings.AsNoTracking().Where(r => r.JobId == (job ?? Job)).ToListAsync());
    public Task<(int Sum, int Count)> AverageOf(Guid userId) =>
        Db(async db => { var u = await db.Users.AsNoTracking().SingleAsync(x => x.Id == userId); return (u.RatingSum, u.RatingCount); });
    public Task<JobStatus> StatusOf() => Db(db => db.Jobs.Where(j => j.Id == Job).Select(j => j.Status).SingleAsync());
    public Task<HttpResponseMessage> Get(Actor who) => who.Http.GetAsync($"/api/jobs/{Job}");

    public static async Task<JsonElement> Ok(HttpResponseMessage r)
    {
        var raw = await r.Content.ReadAsStringAsync();
        r.StatusCode.ShouldBe(HttpStatusCode.OK, raw);
        return JsonDocument.Parse(raw).RootElement;
    }

    public static async Task Problem(HttpResponseMessage r, HttpStatusCode status, string code)
    {
        var raw = await r.Content.ReadAsStringAsync();
        r.StatusCode.ShouldBe(status, raw);
        JsonDocument.Parse(raw).RootElement.GetProperty("code").GetString().ShouldBe(code);
    }

    /// <summary>Asserts the worker-shape JSON of a cancelled job has street only: none of the private keys.</summary>
    public static void ShouldBeStreetOnly(JsonElement job)
    {
        foreach (var key in new[] { "houseNumber", "entrance", "floor", "apartment", "addressNote", "client" })
            job.TryGetProperty(key, out _).ShouldBeFalse(key);
        job.GetProperty("street").GetString().ShouldBe("Bežanijska kosa");
    }
}
