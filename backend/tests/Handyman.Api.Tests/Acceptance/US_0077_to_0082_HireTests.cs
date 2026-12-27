using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using Handyman.Api.Data;
using Handyman.Api.Domain.Entities;
using Handyman.Api.Tests.Infrastructure;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Shouldly;

namespace Handyman.Api.Tests.Acceptance;

/// <summary>
/// US-0077 to US-0082 (epic E06): POST /api/jobs/{id}/hire, GET /api/jobs/{id} for a worker, the hired worker's phone for the client,
/// and the races between hire, new bid and withdraw, through HTTP against a real Postgres. Every test makes its own trade and
/// neighborhood, so tests do not see each other's jobs.
/// </summary>
public class US_0077_to_0082_HireTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    private static readonly string[] PrivateKeys =
        ["houseNumber", "entrance", "floor", "apartment", "addressNote", "phone", "clientId", "clientName", "client", "workerPhone"];

    private sealed record World(int Trade, int Hood);

    private sealed record Worker(Guid Id, HttpClient Http, string Phone);

    private sealed record Client(Guid Id, HttpClient Http, string Phone, string Name);

    // ---------- helpers ----------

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

    private static string NewPhone() => "+38160" + Random.Shared.NextInt64(1_000_000, 9_999_999);

    private async Task<Worker> NewWorker(World? w = null, bool approved = true, string name = "Jelena Petrović", DateTimeOffset? blockedAt = null)
    {
        var id = await factory.SeedUserAsync(role: UserRole.Worker, blockedAt: blockedAt);
        var phone = NewPhone();
        await Db(async db =>
        {
            await db.Users.Where(u => u.Id == id).ExecuteUpdateAsync(s => s.SetProperty(u => u.Phone, phone).SetProperty(u => u.Name, name));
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
        return new Worker(id, factory.ClientFor(id), phone);
    }

    private async Task<Client> NewClient(DateTimeOffset? blockedAt = null, string name = "Ana Marković")
    {
        var id = await factory.SeedUserAsync(role: UserRole.Client, blockedAt: blockedAt);
        var phone = NewPhone();
        await Db(db => db.Users.Where(u => u.Id == id).ExecuteUpdateAsync(s => s.SetProperty(u => u.Phone, phone).SetProperty(u => u.Name, name)));
        return new Client(id, factory.ClientFor(id), phone, name);
    }

    private async Task<Guid> AddJob(Guid clientId, World w, string? entrance = "2", string? note = "Ring the bell twice")
    {
        var job = Job.Post(clientId, w.Trade, "Socket does not work", "The socket in the kitchen is dead.", w.Hood, "Bežanijska kosa", "24", entrance,
            entrance is null ? null : "3", entrance is null ? null : "12", note, null, DateTimeOffset.UtcNow);
        await Db(async db =>
        {
            db.Jobs.Add(job);
            await db.SaveChangesAsync();
            return 0;
        });
        return job.Id;
    }

    private async Task<Guid> AddBid(Guid jobId, Guid workerId, BidStatus status = BidStatus.Active, DateTimeOffset? createdAt = null)
    {
        var bid = Bid.Create(new Job { Id = jobId }, workerId, DateTimeOffset.UtcNow.AddDays(1), DateTimeOffset.UtcNow.AddDays(1).AddHours(3), 1500, 2500,
            "Test note", createdAt ?? DateTimeOffset.UtcNow);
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

    private Task SetJobStatus(Guid jobId, JobStatus status) =>
        Db(db => db.Jobs.Where(j => j.Id == jobId).ExecuteUpdateAsync(s => s.SetProperty(j => j.Status, status)));

    /// <summary>Hires through the domain method and saves, the way the endpoint does.</summary>
    private Task HireDirect(Guid jobId, Guid bidId) => Db(async db =>
    {
        var job = await db.Jobs.SingleAsync(j => j.Id == jobId);
        var bids = await db.Bids.Where(b => b.JobId == jobId).ToListAsync();
        job.Hire(bids.Single(b => b.Id == bidId), bids);
        await db.SaveChangesAsync();
        return 0;
    });

    private Task<BidStatus> StatusOf(Guid bidId) => Db(db => db.Bids.Where(b => b.Id == bidId).Select(b => b.Status).SingleAsync());
    private Task<JobStatus> JobStatusOf(Guid jobId) => Db(db => db.Jobs.Where(j => j.Id == jobId).Select(j => j.Status).SingleAsync());
    private Task<Guid?> AcceptedOf(Guid jobId) => Db(db => db.Jobs.Where(j => j.Id == jobId).Select(j => j.AcceptedBidId).SingleAsync());

    private static Task<HttpResponseMessage> Hire(HttpClient http, Guid jobId, Guid bidId) => http.PostAsJsonAsync($"/api/jobs/{jobId}/hire", new { bidId });

    private static async Task<JsonElement> Json(HttpResponseMessage r) => await r.Content.ReadFromJsonAsync<JsonElement>();

    private static async Task<string> Raw(HttpResponseMessage r) => await r.Content.ReadAsStringAsync();

    private static async Task ShouldBeProblem(HttpResponseMessage r, HttpStatusCode status, string code)
    {
        var raw = await Raw(r);
        r.StatusCode.ShouldBe(status, raw);
        JsonDocument.Parse(raw).RootElement.GetProperty("code").GetString().ShouldBe(code);
    }

    private static bool HasKey(JsonElement e, string name)
    {
        if (e.ValueKind == JsonValueKind.Object)
            foreach (var p in e.EnumerateObject())
                if (string.Equals(p.Name, name, StringComparison.Ordinal) || HasKey(p.Value, name)) return true;
        if (e.ValueKind == JsonValueKind.Array)
            foreach (var i in e.EnumerateArray())
                if (HasKey(i, name)) return true;
        return false;
    }

    private static void ShouldHaveNoKeys(string raw, params string[] keys)
    {
        var root = JsonDocument.Parse(raw).RootElement;
        foreach (var key in keys) HasKey(root, key).ShouldBeFalse($"key {key} must not be serialized");
    }

    private static void ShouldHaveNoPrivateData(string raw)
    {
        ShouldHaveNoKeys(raw, PrivateKeys);
        raw.ShouldNotContain("Ring the bell twice");
        raw.ShouldNotContain("+3816");
    }

    private sealed record Scene(Client Client, World World, Guid Job, Worker Jelena, Guid JelenaBid, Worker Nikola, Guid NikolaBid);

    /// <summary>Ana's Open job with active bids from Jelena and Nikola.</summary>
    private async Task<Scene> NewScene()
    {
        var w = await NewWorld();
        var ana = await NewClient();
        var job = await AddJob(ana.Id, w);
        var jelena = await NewWorker(w, name: "Jelena Petrović");
        var nikola = await NewWorker(w, name: "Nikola Jovanović");
        return new Scene(ana, w, job, jelena, await AddBid(job, jelena.Id), nikola, await AddBid(job, nikola.Id));
    }

    private async Task<Scene> NewHiredScene()
    {
        var s = await NewScene();
        await HireDirect(s.Job, s.JelenaBid);
        return s;
    }

    // ---------- US-0078 AC1, US-0077: the hire ----------

    [Fact]
    public async Task Hire_assigns_the_job_accepts_one_bid_rejects_the_others_and_leaves_withdrawn_alone()
    {
        var s = await NewScene();
        var third = await NewWorker(s.World, name: "Mina Ilić");
        var withdrawn = await AddBid(s.Job, third.Id, BidStatus.Withdrawn);

        var r = await Hire(s.Client.Http, s.Job, s.JelenaBid);

        var raw = await Raw(r);
        r.StatusCode.ShouldBe(HttpStatusCode.OK, raw);
        var job = JsonDocument.Parse(raw).RootElement;
        job.GetProperty("id").GetGuid().ShouldBe(s.Job);
        job.GetProperty("status").GetString().ShouldBe("assigned");
        job.GetProperty("houseNumber").GetString().ShouldBe("24");
        job.GetProperty("bidCount").GetInt32().ShouldBe(2);
        var bids = job.GetProperty("bids").EnumerateArray().ToList();
        bids.Count.ShouldBe(2);
        bids.Single(b => b.GetProperty("id").GetGuid() == s.JelenaBid).GetProperty("status").GetString().ShouldBe("accepted");
        bids.Single(b => b.GetProperty("id").GetGuid() == s.NikolaBid).GetProperty("status").GetString().ShouldBe("rejected");
        bids.Any(b => b.GetProperty("id").GetGuid() == withdrawn).ShouldBeFalse();

        (await StatusOf(s.JelenaBid)).ShouldBe(BidStatus.Accepted);
        (await StatusOf(s.NikolaBid)).ShouldBe(BidStatus.Rejected);
        (await StatusOf(withdrawn)).ShouldBe(BidStatus.Withdrawn);
        (await JobStatusOf(s.Job)).ShouldBe(JobStatus.Assigned);
        (await AcceptedOf(s.Job)).ShouldBe(s.JelenaBid);
    }

    [Fact]
    public async Task Hire_answer_has_the_hired_workers_phone_only_on_the_accepted_bid()
    {
        var s = await NewScene();

        var raw = await Raw(await Hire(s.Client.Http, s.Job, s.JelenaBid));

        var bids = JsonDocument.Parse(raw).RootElement.GetProperty("bids").EnumerateArray().ToList();
        bids.Single(b => b.GetProperty("id").GetGuid() == s.JelenaBid).GetProperty("workerPhone").GetString().ShouldBe(s.Jelena.Phone);
        HasKey(bids.Single(b => b.GetProperty("id").GetGuid() == s.NikolaBid), "workerPhone").ShouldBeFalse();
        raw.ShouldNotContain(s.Nikola.Phone);
    }

    [Fact]
    public async Task My_jobs_after_a_hire_shows_assigned_with_the_same_bid_count_and_no_worker_phone()
    {
        var s = await NewScene();
        await Hire(s.Client.Http, s.Job, s.JelenaBid);

        var r = await s.Client.Http.GetAsync("/api/jobs/mine");

        var raw = await Raw(r);
        r.StatusCode.ShouldBe(HttpStatusCode.OK, raw);
        var item = JsonDocument.Parse(raw).RootElement.GetProperty("items").EnumerateArray().Single(i => i.GetProperty("id").GetGuid() == s.Job);
        item.GetProperty("status").GetString().ShouldBe("assigned");
        item.GetProperty("bidCount").GetInt32().ShouldBe(2);
        item.GetProperty("bids").EnumerateArray().Select(b => b.GetProperty("status").GetString()).Order().ToList().ShouldBe(["accepted", "rejected"]);
        ShouldHaveNoKeys(raw, "workerPhone", "phone");
        raw.ShouldNotContain(s.Jelena.Phone);
    }

    [Fact]
    public async Task Hire_ignores_extra_body_properties()
    {
        var s = await NewScene();

        var r = await s.Client.Http.PostAsJsonAsync($"/api/jobs/{s.Job}/hire", new { bidId = s.JelenaBid, status = "rejected", extra = 1 });

        r.StatusCode.ShouldBe(HttpStatusCode.OK, await Raw(r));
    }

    [Fact]
    public async Task Hire_is_not_blocked_by_an_unpaid_rating()
    {
        var w = await NewWorld();
        var ivana = await NewClient(name: "Ivana Ilić");
        var worker = await NewWorker(w);
        // Ivana owes a rating: her Done job is not rated by her.
        var done = await AddJob(ivana.Id, w);
        var doneBid = await AddBid(done, worker.Id);
        await HireDirect(done, doneBid);
        await Db(db => db.Jobs.Where(j => j.Id == done).ExecuteUpdateAsync(s => s.SetProperty(j => j.Status, JobStatus.Done)));
        var open = await AddJob(ivana.Id, w);
        var bid = await AddBid(open, (await NewWorker(w)).Id);

        var r = await Hire(ivana.Http, open, bid);

        r.StatusCode.ShouldBe(HttpStatusCode.OK, await Raw(r));
    }

    // ---------- US-0078 AC2: callers ----------

    [Fact]
    public async Task Hire_checks_the_caller_in_order_and_changes_nothing()
    {
        var s = await NewScene();
        var url = $"/api/jobs/{s.Job}/hire";
        var body = new { bidId = s.JelenaBid };

        (await factory.CreateClient().PostAsJsonAsync(url, body)).StatusCode.ShouldBe(HttpStatusCode.Unauthorized);

        var blocked = await NewClient(DateTimeOffset.UtcNow);
        await ShouldBeProblem(await blocked.Http.PostAsJsonAsync(url, body), HttpStatusCode.Forbidden, "user_blocked");

        var noProfile = factory.ClientFor(Guid.NewGuid());
        await ShouldBeProblem(await noProfile.PostAsJsonAsync(url, body), HttpStatusCode.NotFound, "profile_missing");

        await ShouldBeProblem(await s.Jelena.Http.PostAsJsonAsync(url, body), HttpStatusCode.Forbidden, "not_allowed");

        var admin = factory.ClientFor(await factory.SeedUserAsync(role: UserRole.Admin));
        await ShouldBeProblem(await admin.PostAsJsonAsync(url, body), HttpStatusCode.Forbidden, "not_allowed");

        // A worker with a bad body still gets not_allowed first.
        await ShouldBeProblem(await s.Jelena.Http.PostAsJsonAsync(url, new { }), HttpStatusCode.Forbidden, "not_allowed");

        (await JobStatusOf(s.Job)).ShouldBe(JobStatus.Open);
        (await StatusOf(s.JelenaBid)).ShouldBe(BidStatus.Active);
        (await StatusOf(s.NikolaBid)).ShouldBe(BidStatus.Active);
    }

    // ---------- US-0078 AC3: body, job, job state ----------

    [Theory]
    [InlineData("{}")]
    [InlineData("{\"bidId\":null}")]
    [InlineData("{\"bidId\":\"not-a-guid\"}")]
    [InlineData("{\"bidId\":\"\"}")]
    [InlineData("{\"bidId\":12}")]
    [InlineData("{\"bidId\":true}")]
    [InlineData("{\"bidId\":\"00000000-0000-0000-0000-000000000000\"}")]
    [InlineData("[]")]
    public async Task Hire_with_a_missing_or_invalid_bid_id_is_400_naming_bidId(string body)
    {
        var s = await NewScene();

        var r = await s.Client.Http.PostAsync($"/api/jobs/{s.Job}/hire", new StringContent(body, Encoding.UTF8, "application/json"));

        var raw = await Raw(r);
        r.StatusCode.ShouldBe(HttpStatusCode.BadRequest, raw);
        var problem = JsonDocument.Parse(raw).RootElement;
        problem.GetProperty("code").GetString().ShouldBe("validation_failed");
        if (body != "[]") problem.GetProperty("errors").TryGetProperty("bidId", out _).ShouldBeTrue(raw);
        (await JobStatusOf(s.Job)).ShouldBe(JobStatus.Open);
    }

    [Fact]
    public async Task Hire_an_unknown_job_or_another_clients_job_is_404_job_not_found()
    {
        var s = await NewScene();
        var milan = await NewClient(name: "Milan Nikolić");

        await ShouldBeProblem(await Hire(s.Client.Http, Guid.NewGuid(), s.JelenaBid), HttpStatusCode.NotFound, "job_not_found");
        await ShouldBeProblem(await Hire(milan.Http, s.Job, s.JelenaBid), HttpStatusCode.NotFound, "job_not_found");

        (await JobStatusOf(s.Job)).ShouldBe(JobStatus.Open);
        (await StatusOf(s.JelenaBid)).ShouldBe(BidStatus.Active);
    }

    [Theory]
    [InlineData(JobStatus.Assigned)]
    [InlineData(JobStatus.Done)]
    [InlineData(JobStatus.Closed)]
    [InlineData(JobStatus.Cancelled)]
    public async Task Hire_on_a_job_that_is_not_open_is_409_job_not_open_before_the_bid_is_looked_at(JobStatus status)
    {
        var s = await NewScene();
        await SetJobStatus(s.Job, status);

        await ShouldBeProblem(await Hire(s.Client.Http, s.Job, s.JelenaBid), HttpStatusCode.Conflict, "job_not_open");
        await ShouldBeProblem(await Hire(s.Client.Http, s.Job, Guid.NewGuid()), HttpStatusCode.Conflict, "job_not_open");

        (await StatusOf(s.JelenaBid)).ShouldBe(BidStatus.Active);
        (await JobStatusOf(s.Job)).ShouldBe(status);
        (await AcceptedOf(s.Job)).ShouldBeNull();
    }

    // ---------- US-0078 AC4: bid lookup and state ----------

    [Fact]
    public async Task Hire_an_unknown_or_foreign_bid_is_404_bid_not_found_and_the_job_stays_open()
    {
        var s = await NewScene();
        var otherJob = await AddJob(s.Client.Id, s.World);
        var foreign = await AddBid(otherJob, s.Jelena.Id, BidStatus.Accepted);

        await ShouldBeProblem(await Hire(s.Client.Http, s.Job, Guid.NewGuid()), HttpStatusCode.NotFound, "bid_not_found");
        await ShouldBeProblem(await Hire(s.Client.Http, s.Job, foreign), HttpStatusCode.NotFound, "bid_not_found");

        (await JobStatusOf(s.Job)).ShouldBe(JobStatus.Open);
        (await StatusOf(s.NikolaBid)).ShouldBe(BidStatus.Active);
    }

    [Fact]
    public async Task Hire_a_blocked_workers_bid_is_404_until_the_worker_is_unblocked()
    {
        var s = await NewScene();
        await factory.SetBlockedAtAsync(s.Jelena.Id, DateTimeOffset.UtcNow);

        await ShouldBeProblem(await Hire(s.Client.Http, s.Job, s.JelenaBid), HttpStatusCode.NotFound, "bid_not_found");
        (await JobStatusOf(s.Job)).ShouldBe(JobStatus.Open);

        await factory.SetBlockedAtAsync(s.Jelena.Id, null);
        (await Hire(s.Client.Http, s.Job, s.JelenaBid)).StatusCode.ShouldBe(HttpStatusCode.OK);
    }

    [Fact]
    public async Task Hire_a_withdrawn_bid_is_409_bid_not_active_and_the_job_stays_open()
    {
        var s = await NewScene();
        var third = await NewWorker(s.World);
        var withdrawn = await AddBid(s.Job, third.Id, BidStatus.Withdrawn);

        await ShouldBeProblem(await Hire(s.Client.Http, s.Job, withdrawn), HttpStatusCode.Conflict, "bid_not_active");

        (await JobStatusOf(s.Job)).ShouldBe(JobStatus.Open);
        (await StatusOf(s.JelenaBid)).ShouldBe(BidStatus.Active);
        (await StatusOf(withdrawn)).ShouldBe(BidStatus.Withdrawn);
    }

    // ---------- US-0078 AC5: after the hire ----------

    [Fact]
    public async Task After_a_hire_the_job_is_gone_from_open_jobs_and_new_bids_and_withdraws_are_409_job_not_open()
    {
        var s = await NewScene();
        var marko = await NewWorker(s.World, name: "Marko Marković");
        await Hire(s.Client.Http, s.Job, s.JelenaBid);

        var open = await Json(await marko.Http.GetAsync("/api/jobs/open"));
        open.GetProperty("items").EnumerateArray().Any(i => i.GetProperty("id").GetGuid() == s.Job).ShouldBeFalse();
        var bid = new
        {
            arrivalWindowStart = DateTimeOffset.UtcNow.AddDays(1), arrivalWindowEnd = DateTimeOffset.UtcNow.AddDays(1).AddHours(2),
            diagnosticFee = 1000, hourlyRate = 2000,
        };
        await ShouldBeProblem(await marko.Http.PostAsJsonAsync($"/api/jobs/{s.Job}/bids", bid), HttpStatusCode.Conflict, "job_not_open");
        await ShouldBeProblem(await s.Nikola.Http.DeleteAsync($"/api/bids/{s.NikolaBid}"), HttpStatusCode.Conflict, "job_not_open");
        await ShouldBeProblem(await s.Jelena.Http.DeleteAsync($"/api/bids/{s.JelenaBid}"), HttpStatusCode.Conflict, "job_not_open");
    }

    // ---------- US-0082: the hired worker's phone for the client ----------

    [Theory]
    [InlineData(JobStatus.Assigned, true)]
    [InlineData(JobStatus.Done, true)]
    [InlineData(JobStatus.Closed, false)]
    [InlineData(JobStatus.Cancelled, false)]
    public async Task Job_page_shows_the_hired_workers_phone_on_the_accepted_bid_only_while_assigned_or_done(JobStatus status, bool phone)
    {
        var s = await NewHiredScene();
        await SetJobStatus(s.Job, status);

        var r = await s.Client.Http.GetAsync($"/api/jobs/{s.Job}");

        var raw = await Raw(r);
        r.StatusCode.ShouldBe(HttpStatusCode.OK, raw);
        var bids = JsonDocument.Parse(raw).RootElement.GetProperty("bids").EnumerateArray().ToList();
        var accepted = bids.Single(b => b.GetProperty("id").GetGuid() == s.JelenaBid);
        if (phone) accepted.GetProperty("workerPhone").GetString().ShouldBe(s.Jelena.Phone);
        else HasKey(accepted, "workerPhone").ShouldBeFalse();
        HasKey(bids.Single(b => b.GetProperty("id").GetGuid() == s.NikolaBid), "workerPhone").ShouldBeFalse();
        raw.ShouldNotContain(s.Nikola.Phone);
        if (!phone) raw.ShouldNotContain(s.Jelena.Phone);
    }

    [Fact]
    public async Task Job_page_of_an_open_job_has_no_worker_phone_and_my_jobs_never_has_one()
    {
        var s = await NewScene();

        var open = await Raw(await s.Client.Http.GetAsync($"/api/jobs/{s.Job}"));
        ShouldHaveNoKeys(open, "workerPhone", "phone");
        open.ShouldNotContain(s.Jelena.Phone);

        await HireDirect(s.Job, s.JelenaBid);
        var mine = await Raw(await s.Client.Http.GetAsync("/api/jobs/mine"));
        ShouldHaveNoKeys(mine, "workerPhone", "phone");
        mine.ShouldNotContain(s.Jelena.Phone);
    }

    [Fact]
    public async Task Job_page_hides_the_phone_of_a_blocked_hired_worker_with_the_bid()
    {
        var s = await NewHiredScene();
        await factory.SetBlockedAtAsync(s.Jelena.Id, DateTimeOffset.UtcNow);

        var raw = await Raw(await s.Client.Http.GetAsync($"/api/jobs/{s.Job}"));

        raw.ShouldNotContain(s.Jelena.Phone);
        ShouldHaveNoKeys(raw, "workerPhone");
    }

    // ---------- US-0080: worker opens a job ----------

    private static readonly string[] WorkerJobKeys =
        ["area", "createdAt", "description", "id", "myBid", "number", "photoCount", "photos", "status", "street", "title", "trade"];

    [Fact]
    public async Task Matched_worker_without_a_bid_opens_an_open_job_with_street_only_and_signed_photos()
    {
        var s = await NewScene();
        var marko = await NewWorker(s.World, name: "Marko Marković");
        await Db(async db =>
        {
            db.JobPhotos.Add(new JobPhoto { Id = Guid.NewGuid(), JobId = s.Job, StoragePath = $"jobs/{s.Job}/a.jpg" });
            db.JobPhotos.Add(new JobPhoto { Id = Guid.NewGuid(), JobId = s.Job, StoragePath = $"jobs/{s.Job}/b.jpg" });
            await db.SaveChangesAsync();
            return 0;
        });

        var r = await marko.Http.GetAsync($"/api/jobs/{s.Job}");

        var raw = await Raw(r);
        r.StatusCode.ShouldBe(HttpStatusCode.OK, raw);
        ShouldHaveNoPrivateData(raw);
        var job = JsonDocument.Parse(raw).RootElement;
        job.EnumerateObject().Select(p => p.Name).Order().ToList().ShouldBe(WorkerJobKeys);
        job.GetProperty("id").GetGuid().ShouldBe(s.Job);
        job.GetProperty("street").GetString().ShouldBe("Bežanijska kosa");
        job.GetProperty("status").GetString().ShouldBe("open");
        job.GetProperty("area").GetProperty("parentName").GetString().ShouldNotBeNullOrEmpty();
        job.GetProperty("photoCount").GetInt32().ShouldBe(2);
        var photos = job.GetProperty("photos").EnumerateArray().ToList();
        photos.Count.ShouldBe(2);
        photos.ShouldAllBe(p => p.GetProperty("url").GetString()!.StartsWith("http://fake-storage/job-photos/jobs/"));
        job.GetProperty("myBid").ValueKind.ShouldBe(JsonValueKind.Null);
    }

    [Fact]
    public async Task Worker_with_a_bid_opens_the_job_in_any_bid_and_job_status_and_sees_my_bid()
    {
        var s = await NewScene();
        var jobStatuses = new[] { JobStatus.Open, JobStatus.Assigned, JobStatus.Done, JobStatus.Closed, JobStatus.Cancelled };
        foreach (var bidStatus in new[] { BidStatus.Active, BidStatus.Rejected, BidStatus.Withdrawn })
            foreach (var jobStatus in jobStatuses)
            {
                var job = await AddJob(s.Client.Id, s.World);
                var worker = await NewWorker(s.World);
                var bid = await AddBid(job, worker.Id, bidStatus);
                await SetJobStatus(job, jobStatus);

                var r = await worker.Http.GetAsync($"/api/jobs/{job}");

                var raw = await Raw(r);
                r.StatusCode.ShouldBe(HttpStatusCode.OK, $"{bidStatus} {jobStatus}: {raw}");
                ShouldHaveNoPrivateData(raw);
                var doc = JsonDocument.Parse(raw).RootElement;
                doc.GetProperty("status").GetString().ShouldBe(jobStatus.ToString().ToLowerInvariant());
                var myBid = doc.GetProperty("myBid");
                myBid.GetProperty("id").GetGuid().ShouldBe(bid);
                myBid.GetProperty("status").GetString().ShouldBe(bidStatus.ToString().ToLowerInvariant());
                myBid.GetProperty("jobStreet").GetString().ShouldBe("Bežanijska kosa");
                ShouldHaveNoKeys(raw, "houseNumber");
            }
    }

    [Fact]
    public async Task Pending_worker_with_a_bid_opens_the_job_and_a_worker_who_stopped_covering_the_area_still_does()
    {
        var s = await NewScene();
        var pending = await NewWorker(s.World, approved: false);
        await AddBid(s.Job, pending.Id);
        await Db(db => db.WorkerAreas.Where(a => a.WorkerId == s.Nikola.Id).ExecuteDeleteAsync());

        (await pending.Http.GetAsync($"/api/jobs/{s.Job}")).StatusCode.ShouldBe(HttpStatusCode.OK);
        (await s.Nikola.Http.GetAsync($"/api/jobs/{s.Job}")).StatusCode.ShouldBe(HttpStatusCode.OK);
    }

    [Fact]
    public async Task Worker_without_a_bid_gets_404_when_the_job_is_not_open_not_in_their_trade_or_area_unknown_or_the_client_is_blocked()
    {
        var s = await NewScene();
        var marko = await NewWorker(s.World);
        var otherWorld = await NewWorld();
        var otherTrade = await AddJob(s.Client.Id, new World(otherWorld.Trade, s.World.Hood));
        var otherHood = await AddJob(s.Client.Id, new World(s.World.Trade, otherWorld.Hood));
        var assigned = await AddJob(s.Client.Id, s.World);
        await SetJobStatus(assigned, JobStatus.Assigned);
        var blockedClient = await NewClient(DateTimeOffset.UtcNow);
        var blockedJob = await AddJob(blockedClient.Id, s.World);

        foreach (var id in new[] { otherTrade, otherHood, assigned, blockedJob, Guid.NewGuid() })
            await ShouldBeProblem(await marko.Http.GetAsync($"/api/jobs/{id}"), HttpStatusCode.NotFound, "job_not_found");
    }

    [Fact]
    public async Task Another_workers_accepted_job_without_my_bid_is_404()
    {
        var s = await NewHiredScene();
        var marko = await NewWorker(s.World);

        await ShouldBeProblem(await marko.Http.GetAsync($"/api/jobs/{s.Job}"), HttpStatusCode.NotFound, "job_not_found");
    }

    [Fact]
    public async Task Jobs_of_a_blocked_client_disappear_also_for_bidders()
    {
        var s = await NewScene();
        await factory.SetBlockedAtAsync(s.Client.Id, DateTimeOffset.UtcNow);

        await ShouldBeProblem(await s.Jelena.Http.GetAsync($"/api/jobs/{s.Job}"), HttpStatusCode.NotFound, "job_not_found");
    }

    [Fact]
    public async Task Pending_worker_without_a_bid_gets_403_worker_not_approved_and_with_a_bid_gets_the_job()
    {
        var s = await NewScene();
        var stefan = await NewWorker(s.World, approved: false);

        await ShouldBeProblem(await stefan.Http.GetAsync($"/api/jobs/{s.Job}"), HttpStatusCode.Forbidden, "worker_not_approved");

        // A blocked client's job stays 404, not 403.
        var blockedClient = await NewClient(DateTimeOffset.UtcNow);
        var blockedJob = await AddJob(blockedClient.Id, s.World);
        await ShouldBeProblem(await stefan.Http.GetAsync($"/api/jobs/{blockedJob}"), HttpStatusCode.NotFound, "job_not_found");
    }

    [Fact]
    public async Task Job_page_callers_client_gets_the_client_view_others_are_404_admin_403_and_the_usual_401_403_404()
    {
        var s = await NewScene();
        var milan = await NewClient();
        var url = $"/api/jobs/{s.Job}";

        var own = await Json(await s.Client.Http.GetAsync(url));
        own.GetProperty("houseNumber").GetString().ShouldBe("24");
        own.GetProperty("bids").GetArrayLength().ShouldBe(2);
        await ShouldBeProblem(await milan.Http.GetAsync(url), HttpStatusCode.NotFound, "job_not_found");

        var admin = factory.ClientFor(await factory.SeedUserAsync(role: UserRole.Admin));
        await ShouldBeProblem(await admin.GetAsync(url), HttpStatusCode.Forbidden, "not_allowed");
        (await factory.CreateClient().GetAsync(url)).StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
        var blocked = await NewWorker(s.World, blockedAt: DateTimeOffset.UtcNow);
        await ShouldBeProblem(await blocked.Http.GetAsync(url), HttpStatusCode.Forbidden, "user_blocked");
        await ShouldBeProblem(await factory.ClientFor(Guid.NewGuid()).GetAsync(url), HttpStatusCode.NotFound, "profile_missing");
    }

    // ---------- US-0081: the hired worker ----------

    [Fact]
    public async Task Hired_worker_sees_the_full_address_and_the_clients_name_and_phone()
    {
        var s = await NewHiredScene();

        var r = await s.Jelena.Http.GetAsync($"/api/jobs/{s.Job}");

        var raw = await Raw(r);
        r.StatusCode.ShouldBe(HttpStatusCode.OK, raw);
        var job = JsonDocument.Parse(raw).RootElement;
        job.GetProperty("status").GetString().ShouldBe("assigned");
        job.GetProperty("street").GetString().ShouldBe("Bežanijska kosa");
        job.GetProperty("houseNumber").GetString().ShouldBe("24");
        job.GetProperty("entrance").GetString().ShouldBe("2");
        job.GetProperty("floor").GetString().ShouldBe("3");
        job.GetProperty("apartment").GetString().ShouldBe("12");
        job.GetProperty("addressNote").GetString().ShouldBe("Ring the bell twice");
        job.GetProperty("client").GetProperty("name").GetString().ShouldBe("Ana Marković");
        job.GetProperty("client").GetProperty("phone").GetString().ShouldBe(s.Client.Phone);
        job.GetProperty("myBid").GetProperty("status").GetString().ShouldBe("accepted");
        HasKey(job, "clientId").ShouldBeFalse();
        raw.ShouldNotContain(s.Nikola.Phone);
    }

    [Fact]
    public async Task Hired_worker_page_omits_empty_address_parts()
    {
        var w = await NewWorld();
        var ana = await NewClient();
        var job = await AddJob(ana.Id, w, entrance: null, note: null);
        var jelena = await NewWorker(w);
        var bid = await AddBid(job, jelena.Id);
        await HireDirect(job, bid);

        var raw = await Raw(await jelena.Http.GetAsync($"/api/jobs/{job}"));

        var doc = JsonDocument.Parse(raw).RootElement;
        doc.GetProperty("houseNumber").GetString().ShouldBe("24");
        ShouldHaveNoKeys(raw, "entrance", "floor", "apartment", "addressNote");
        doc.GetProperty("client").GetProperty("phone").GetString().ShouldBe(ana.Phone);
    }

    [Fact]
    public async Task Rejected_and_withdrawn_bidders_see_street_only_and_no_client_data()
    {
        var s = await NewHiredScene();
        var withdrawn = await NewWorker(s.World);
        var withdrawnBid = await AddBid(s.Job, withdrawn.Id, BidStatus.Withdrawn);

        var nikola = await Raw(await s.Nikola.Http.GetAsync($"/api/jobs/{s.Job}"));
        var gone = await Raw(await withdrawn.Http.GetAsync($"/api/jobs/{s.Job}"));

        foreach (var raw in new[] { nikola, gone })
        {
            ShouldHaveNoPrivateData(raw);
            raw.ShouldContain("Bežanijska kosa");
            raw.ShouldNotContain(s.Client.Phone);
            raw.ShouldNotContain("Ana Marković");
        }
        JsonDocument.Parse(nikola).RootElement.GetProperty("myBid").GetProperty("status").GetString().ShouldBe("rejected");
        JsonDocument.Parse(gone).RootElement.GetProperty("myBid").GetProperty("id").GetGuid().ShouldBe(withdrawnBid);
    }

    [Theory]
    [InlineData(JobStatus.Done, true)]
    [InlineData(JobStatus.Closed, false)]
    [InlineData(JobStatus.Cancelled, false)]
    public async Task Hired_worker_keeps_the_address_on_a_done_job_and_loses_it_on_closed_or_cancelled(JobStatus status, bool full)
    {
        var s = await NewHiredScene();
        await SetJobStatus(s.Job, status);

        var raw = await Raw(await s.Jelena.Http.GetAsync($"/api/jobs/{s.Job}"));

        if (full)
        {
            var doc = JsonDocument.Parse(raw).RootElement;
            doc.GetProperty("houseNumber").GetString().ShouldBe("24");
            doc.GetProperty("client").GetProperty("phone").GetString().ShouldBe(s.Client.Phone);
        }
        else
        {
            ShouldHaveNoPrivateData(raw);
            raw.ShouldNotContain("Ana Marković");
        }
    }

    [Fact]
    public async Task A_blocked_hired_worker_gets_403_and_a_blocked_client_hides_the_assigned_job()
    {
        var s = await NewHiredScene();

        await factory.SetBlockedAtAsync(s.Client.Id, DateTimeOffset.UtcNow);
        await ShouldBeProblem(await s.Jelena.Http.GetAsync($"/api/jobs/{s.Job}"), HttpStatusCode.NotFound, "job_not_found");
        await factory.SetBlockedAtAsync(s.Client.Id, null);

        await factory.SetBlockedAtAsync(s.Jelena.Id, DateTimeOffset.UtcNow);
        await ShouldBeProblem(await s.Jelena.Http.GetAsync($"/api/jobs/{s.Job}"), HttpStatusCode.Forbidden, "user_blocked");
    }

    [Fact]
    public async Task Other_worker_lists_never_carry_the_address_of_a_hired_job()
    {
        var s = await NewHiredScene();
        var marko = await NewWorker(s.World);

        var mine = await Raw(await s.Jelena.Http.GetAsync("/api/bids/mine"));
        var open = await Raw(await marko.Http.GetAsync("/api/jobs/open"));

        mine.ShouldContain(s.JelenaBid.ToString());
        ShouldHaveNoPrivateData(mine);
        ShouldHaveNoPrivateData(open);
        mine.ShouldNotContain("Ana Marković");
    }

    [Fact]
    public async Task Clients_job_page_and_list_never_carry_the_rejected_workers_phone()
    {
        var s = await NewHiredScene();

        foreach (var url in new[] { $"/api/jobs/{s.Job}", "/api/jobs/mine" })
            (await Raw(await s.Client.Http.GetAsync(url))).ShouldNotContain(s.Nikola.Phone);
    }

    // ---------- US-0079: races ----------

    private const int Repetitions = 25;

    private static async Task<HttpResponseMessage[]> Together(params Func<Task<HttpResponseMessage>>[] calls)
    {
        using var gate = new ManualResetEventSlim(false);
        var tasks = calls.Select(c => Task.Run(() =>
        {
            gate.Wait();
            return c();
        })).ToArray();
        gate.Set();
        return await Task.WhenAll(tasks);
    }

    private async Task ShouldBeOneOkRestConflict(HttpResponseMessage[] answers, string conflictCode)
    {
        foreach (var a in answers) (a.StatusCode is HttpStatusCode.OK or HttpStatusCode.Conflict).ShouldBeTrue($"{(int)a.StatusCode} {await Raw(a)}");
        answers.Count(a => a.StatusCode == HttpStatusCode.OK).ShouldBe(1);
        foreach (var loser in answers.Where(a => a.StatusCode == HttpStatusCode.Conflict))
            JsonDocument.Parse(await Raw(loser)).RootElement.GetProperty("code").GetString().ShouldBe(conflictCode);
    }

    private async Task ShouldBeConsistent(Scene s, params Guid[] allBids)
    {
        var (job, accepted, bids) = await Db(async db => (
            await db.Jobs.AsNoTracking().SingleAsync(j => j.Id == s.Job),
            await db.Bids.AsNoTracking().Where(b => b.Id == (db.Jobs.Where(j => j.Id == s.Job).Select(j => j.AcceptedBidId).First())).SingleOrDefaultAsync(),
            await db.Bids.AsNoTracking().Where(b => b.JobId == s.Job).ToListAsync()));
        if (job.Status == JobStatus.Open)
        {
            accepted.ShouldBeNull();
            bids.Any(b => b.Status == BidStatus.Accepted || b.Status == BidStatus.Rejected).ShouldBeFalse();
            return;
        }
        job.Status.ShouldBe(JobStatus.Assigned);
        accepted.ShouldNotBeNull();
        accepted.Status.ShouldBe(BidStatus.Accepted);
        bids.Count(b => b.Status == BidStatus.Accepted).ShouldBe(1);
        bids.ShouldNotContain(b => b.Status == BidStatus.Active);
    }

    [Fact]
    public async Task Two_hires_of_different_bids_give_one_200_and_one_409_job_not_open_every_time()
    {
        for (var i = 0; i < Repetitions; i++)
        {
            var s = await NewScene();

            var answers = await Together(() => Hire(s.Client.Http, s.Job, s.JelenaBid), () => Hire(s.Client.Http, s.Job, s.NikolaBid));

            await ShouldBeOneOkRestConflict(answers, "job_not_open");
            await ShouldBeConsistent(s);
            var winner = await AcceptedOf(s.Job);
            (await StatusOf(winner!.Value)).ShouldBe(BidStatus.Accepted);
            var loser = winner == s.JelenaBid ? s.NikolaBid : s.JelenaBid;
            (await StatusOf(loser)).ShouldBe(BidStatus.Rejected);
        }
    }

    [Fact]
    public async Task Hiring_the_same_bid_twice_at_once_gives_one_200_and_one_409_job_not_open_every_time()
    {
        for (var i = 0; i < Repetitions; i++)
        {
            var s = await NewScene();

            var answers = await Together(() => Hire(s.Client.Http, s.Job, s.JelenaBid), () => Hire(s.Client.Http, s.Job, s.JelenaBid));

            await ShouldBeOneOkRestConflict(answers, "job_not_open");
            (await AcceptedOf(s.Job)).ShouldBe(s.JelenaBid);
            await ShouldBeConsistent(s);
        }
    }

    [Fact]
    public async Task Three_hires_at_once_give_exactly_one_winner()
    {
        for (var i = 0; i < 10; i++)
        {
            var s = await NewScene();
            var third = await NewWorker(s.World);
            var thirdBid = await AddBid(s.Job, third.Id);

            var answers = await Together(
                () => Hire(s.Client.Http, s.Job, s.JelenaBid), () => Hire(s.Client.Http, s.Job, s.NikolaBid), () => Hire(s.Client.Http, s.Job, thirdBid));

            await ShouldBeOneOkRestConflict(answers, "job_not_open");
            await ShouldBeConsistent(s);
        }
    }

    private static object NewBidBody() => new
    {
        arrivalWindowStart = DateTimeOffset.UtcNow.AddDays(1),
        arrivalWindowEnd = DateTimeOffset.UtcNow.AddDays(1).AddHours(2),
        diagnosticFee = 1000,
        hourlyRate = 2000,
    };

    [Fact]
    public async Task A_bid_racing_a_hire_is_created_and_rejected_or_gets_409_job_not_open_and_no_bid_stays_active()
    {
        var created = 0;
        var refused = 0;
        for (var i = 0; i < Repetitions; i++)
        {
            var s = await NewScene();
            var late = await NewWorker(s.World);

            var answers = await Together(
                () => Hire(s.Client.Http, s.Job, s.JelenaBid),
                () => late.Http.PostAsJsonAsync($"/api/jobs/{s.Job}/bids", NewBidBody()));

            answers[0].StatusCode.ShouldBe(HttpStatusCode.OK, await Raw(answers[0]));
            var bidAnswer = answers[1];
            var lateBids = await Db(db => db.Bids.Where(b => b.JobId == s.Job && b.WorkerId == late.Id).ToListAsync());
            if (bidAnswer.StatusCode == HttpStatusCode.Created)
            {
                created++;
                lateBids.Single().Status.ShouldBe(BidStatus.Rejected);
            }
            else
            {
                refused++;
                await ShouldBeProblem(bidAnswer, HttpStatusCode.Conflict, "job_not_open");
                lateBids.ShouldBeEmpty();
            }
            await ShouldBeConsistent(s);
        }
        (created + refused).ShouldBe(Repetitions);
    }

    [Fact]
    public async Task Withdrawing_the_bid_being_hired_one_wins_the_other_gets_a_409()
    {
        for (var i = 0; i < Repetitions; i++)
        {
            var s = await NewScene();

            var answers = await Together(
                () => Hire(s.Client.Http, s.Job, s.JelenaBid),
                () => s.Jelena.Http.DeleteAsync($"/api/bids/{s.JelenaBid}"));

            var hire = answers[0];
            var withdraw = answers[1];
            if (hire.StatusCode == HttpStatusCode.OK)
            {
                await ShouldBeProblem(withdraw, HttpStatusCode.Conflict, "job_not_open");
                (await StatusOf(s.JelenaBid)).ShouldBe(BidStatus.Accepted);
                (await JobStatusOf(s.Job)).ShouldBe(JobStatus.Assigned);
            }
            else
            {
                withdraw.StatusCode.ShouldBe(HttpStatusCode.NoContent, await Raw(withdraw));
                await ShouldBeProblem(hire, HttpStatusCode.Conflict, "bid_not_active");
                (await StatusOf(s.JelenaBid)).ShouldBe(BidStatus.Withdrawn);
                (await JobStatusOf(s.Job)).ShouldBe(JobStatus.Open);
            }
            (await StatusOf(s.NikolaBid)).ShouldNotBe(BidStatus.Accepted);
        }
    }

    [Fact]
    public async Task Another_bidder_withdrawing_while_the_hire_runs_ends_withdrawn_or_rejected_never_active()
    {
        for (var i = 0; i < Repetitions; i++)
        {
            var s = await NewScene();

            var answers = await Together(
                () => Hire(s.Client.Http, s.Job, s.JelenaBid),
                () => s.Nikola.Http.DeleteAsync($"/api/bids/{s.NikolaBid}"));

            answers[0].StatusCode.ShouldBe(HttpStatusCode.OK, await Raw(answers[0]));
            if (answers[1].StatusCode == HttpStatusCode.NoContent) (await StatusOf(s.NikolaBid)).ShouldBe(BidStatus.Withdrawn);
            else
            {
                await ShouldBeProblem(answers[1], HttpStatusCode.Conflict, "job_not_open");
                (await StatusOf(s.NikolaBid)).ShouldBe(BidStatus.Rejected);
            }
            (await StatusOf(s.JelenaBid)).ShouldBe(BidStatus.Accepted);
        }
    }

    [Fact]
    public async Task Hire_bid_and_withdraw_together_never_leave_an_active_bid_on_an_assigned_job_or_a_500()
    {
        for (var i = 0; i < 15; i++)
        {
            var s = await NewScene();
            var late = await NewWorker(s.World);

            var answers = await Together(
                () => Hire(s.Client.Http, s.Job, s.JelenaBid),
                () => Hire(s.Client.Http, s.Job, s.NikolaBid),
                () => late.Http.PostAsJsonAsync($"/api/jobs/{s.Job}/bids", NewBidBody()),
                () => s.Jelena.Http.DeleteAsync($"/api/bids/{s.JelenaBid}"),
                () => s.Nikola.Http.DeleteAsync($"/api/bids/{s.NikolaBid}"));

            foreach (var a in answers) ((int)a.StatusCode).ShouldBeLessThan(500, await Raw(a));
            foreach (var a in answers.Where(a => a.StatusCode == HttpStatusCode.Conflict))
                JsonDocument.Parse(await Raw(a)).RootElement.GetProperty("code").GetString().ShouldBeOneOf("job_not_open", "bid_not_active");
            var (job, bids) = await Db(async db => (await db.Jobs.AsNoTracking().SingleAsync(j => j.Id == s.Job), await db.Bids.AsNoTracking().Where(b => b.JobId == s.Job).ToListAsync()));
            if (job.Status == JobStatus.Assigned)
            {
                bids.ShouldNotContain(b => b.Status == BidStatus.Active);
                bids.Count(b => b.Status == BidStatus.Accepted).ShouldBe(1);
                job.AcceptedBidId.ShouldBe(bids.Single(b => b.Status == BidStatus.Accepted).Id);
            }
            else
            {
                bids.Any(b => b.Status == BidStatus.Accepted || b.Status == BidStatus.Rejected).ShouldBeFalse();
            }
        }
    }

    [Fact]
    public async Task A_loser_of_a_hire_race_changes_nothing()
    {
        var s = await NewScene();
        await Hire(s.Client.Http, s.Job, s.JelenaBid);
        var before = await Db(db => db.Bids.Where(b => b.JobId == s.Job).OrderBy(b => b.Id).Select(b => new { b.Id, b.Status }).ToListAsync());

        await ShouldBeProblem(await Hire(s.Client.Http, s.Job, s.NikolaBid), HttpStatusCode.Conflict, "job_not_open");

        var after = await Db(db => db.Bids.Where(b => b.JobId == s.Job).OrderBy(b => b.Id).Select(b => new { b.Id, b.Status }).ToListAsync());
        after.ShouldBe(before);
        (await AcceptedOf(s.Job)).ShouldBe(s.JelenaBid);
    }
}
