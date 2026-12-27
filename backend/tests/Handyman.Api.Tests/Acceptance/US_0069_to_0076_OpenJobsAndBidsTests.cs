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

/// <summary>
/// US-0069 to US-0076 (epic E05): GET /api/jobs/open, POST /api/jobs/{id}/bids, GET /api/bids/mine, DELETE /api/bids/{id},
/// through HTTP against a real Postgres. Every test makes its own trade and neighborhoods, so tests do not see each other's jobs.
/// </summary>
public class US_0069_to_0076_OpenJobsAndBidsTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    private static readonly string[] ForbiddenKeys =
        ["houseNumber", "entrance", "floor", "apartment", "addressNote", "phone", "clientId", "clientName", "client", "workerId", "photos", "url"];

    private sealed record World(int Trade, int Hood, int Municipality);

    // ---------- helpers ----------

    private async Task<T> Db<T>(Func<AppDbContext, Task<T>> work)
    {
        using var scope = factory.Services.CreateScope();
        return await work(scope.ServiceProvider.GetRequiredService<AppDbContext>());
    }

    private async Task<int> NewTrade() => await Db(async db =>
    {
        var t = new Trade { Name = "Trade " + Guid.NewGuid().ToString("N")[..8] };
        db.Trades.Add(t);
        await db.SaveChangesAsync();
        return t.Id;
    });

    private async Task<(int Hood, int Municipality)> NewHood() => await Db(async db =>
    {
        var municipality = await db.Areas.Where(a => a.Kind == AreaKind.Municipality).OrderBy(a => a.Id).FirstAsync();
        var hood = new Area { Name = "Hood " + Guid.NewGuid().ToString("N")[..8], Kind = AreaKind.Neighborhood, ParentId = municipality.Id };
        db.Areas.Add(hood);
        await db.SaveChangesAsync();
        return (hood.Id, municipality.Id);
    });

    private async Task<World> NewWorld()
    {
        var (hood, municipality) = await NewHood();
        return new World(await NewTrade(), hood, municipality);
    }

    private async Task<(Guid Id, HttpClient Http)> NewWorker(World w, bool approved = true, int[]? extraTrades = null, int[]? extraAreas = null)
    {
        var id = await factory.SeedUserAsync(role: UserRole.Worker);
        await Db(async db =>
        {
            var profile = WorkerProfile.Create(id, "Bio");
            if (approved) profile.ApprovedAt = DateTimeOffset.UtcNow;
            db.WorkerProfiles.Add(profile);
            foreach (var t in new[] { w.Trade }.Concat(extraTrades ?? [])) db.WorkerTrades.Add(new WorkerTrade { WorkerId = id, TradeId = t });
            foreach (var a in new[] { w.Hood }.Concat(extraAreas ?? [])) db.WorkerAreas.Add(new WorkerArea { WorkerId = id, AreaId = a });
            await db.SaveChangesAsync();
            return 0;
        });
        return (id, factory.ClientFor(id));
    }

    private async Task<Guid> NewClientId(DateTimeOffset? blockedAt = null) => await factory.SeedUserAsync(role: UserRole.Client, blockedAt: blockedAt);

    private async Task<Guid> AddJob(Guid clientId, World w, JobStatus status = JobStatus.Open, DateTimeOffset? createdAt = null, string title = "Socket does not work",
        int? tradeId = null, int? hoodId = null)
    {
        var job = Job.Post(clientId, tradeId ?? w.Trade, title, "The socket in the kitchen is dead.", hoodId ?? w.Hood, "Bežanijska kosa", "24", "2", "3", "12",
            "Ring the bell twice", null, createdAt ?? DateTimeOffset.UtcNow);
        Bid? hired = null;
        if (status is JobStatus.Assigned or JobStatus.Done)
        {
            var other = await factory.SeedUserAsync(role: UserRole.Worker);
            hired = Bid.Create(job, other, DateTimeOffset.UtcNow.AddDays(1), DateTimeOffset.UtcNow.AddDays(1).AddHours(2), 1000, 2000, null, DateTimeOffset.UtcNow);
            job.Hire(hired, [hired]);
            if (status == JobStatus.Done) job.Finish(DateTimeOffset.UtcNow);
        }
        if (status == JobStatus.Cancelled) job.Cancel(job.ClientId);
        await Db(async db =>
        {
            db.Jobs.Add(job);
            if (hired is not null) db.Bids.Add(hired);
            await db.SaveChangesAsync();
            return 0;
        });
        return job.Id;
    }

    /// <summary>A Done job with <paramref name="workerId"/> hired, rated by the worker and/or the client as asked.</summary>
    private async Task<Guid> AddDoneJob(Guid clientId, World w, Guid workerId, bool workerRated, bool clientRated = false)
    {
        var job = Job.Post(clientId, w.Trade, "Done job", "The job was already done.", w.Hood, "Njegoševa", "1", null, null, null, null, null, DateTimeOffset.UtcNow);
        var bid = Bid.Create(job, workerId, DateTimeOffset.UtcNow.AddDays(1), DateTimeOffset.UtcNow.AddDays(1).AddHours(2), 1000, 2000, null, DateTimeOffset.UtcNow);
        job.Hire(bid, [bid]);
        job.Finish(DateTimeOffset.UtcNow);
        await Db(async db =>
        {
            db.Jobs.Add(job);
            db.Bids.Add(bid);
            if (workerRated) db.Ratings.Add(new Rating { Id = Guid.NewGuid(), JobId = job.Id, RaterId = workerId, RateeId = clientId, Stars = 5, CreatedAt = DateTimeOffset.UtcNow });
            if (clientRated) db.Ratings.Add(new Rating { Id = Guid.NewGuid(), JobId = job.Id, RaterId = clientId, RateeId = workerId, Stars = 5, CreatedAt = DateTimeOffset.UtcNow });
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

    private Task<int> BidCount(Guid jobId) => Db(db => db.Bids.CountAsync(b => b.JobId == jobId));
    private Task<BidStatus> StatusOf(Guid bidId) => Db(db => db.Bids.Where(b => b.Id == bidId).Select(b => b.Status).SingleAsync());

    private static object ValidBid(string? note = "I bring spare switches") => new
    {
        arrivalWindowStart = DateTimeOffset.UtcNow.AddDays(1),
        arrivalWindowEnd = DateTimeOffset.UtcNow.AddDays(1).AddHours(2),
        diagnosticFee = 1500,
        hourlyRate = 2500,
        note,
    };

    private static Task<HttpResponseMessage> PostBid(HttpClient http, Guid jobId, object body) => http.PostAsJsonAsync($"/api/jobs/{jobId}/bids", body);

    private static async Task<JsonElement> Json(HttpResponseMessage r) => await r.Content.ReadFromJsonAsync<JsonElement>();

    private static async Task<string> Raw(HttpResponseMessage r) => await r.Content.ReadAsStringAsync();

    private static async Task ShouldBeProblem(HttpResponseMessage r, HttpStatusCode status, string code)
    {
        var raw = await Raw(r);
        r.StatusCode.ShouldBe(status, raw);
        JsonDocument.Parse(raw).RootElement.GetProperty("code").GetString().ShouldBe(code);
    }

    private static void ShouldHaveNoPrivateData(string raw)
    {
        using var doc = JsonDocument.Parse(raw);
        void Walk(JsonElement e)
        {
            if (e.ValueKind == JsonValueKind.Object)
                foreach (var p in e.EnumerateObject())
                {
                    ForbiddenKeys.ShouldNotContain(p.Name);
                    Walk(p.Value);
                }
            else if (e.ValueKind == JsonValueKind.Array)
                foreach (var i in e.EnumerateArray()) Walk(i);
        }
        Walk(doc.RootElement);
        raw.ShouldNotContain("Ring the bell twice");
        raw.ShouldNotContain("+381");
    }

    private static async Task<List<Guid>> OpenIds(HttpClient http)
    {
        var r = await http.GetAsync("/api/jobs/open");
        r.StatusCode.ShouldBe(HttpStatusCode.OK);
        return (await Json(r)).GetProperty("items").EnumerateArray().Select(i => i.GetProperty("id").GetGuid()).ToList();
    }

    // ---------- US-0069 matching ----------

    [Fact]
    public async Task Open_jobs_lists_only_matching_open_jobs_of_unblocked_clients()
    {
        var w = await NewWorld();
        var (_, http) = await NewWorker(w);
        var client = await NewClientId();
        var otherTrade = await NewTrade();
        var (otherHood, _) = await NewHood();

        var match = await AddJob(client, w);
        await AddJob(client, w, tradeId: otherTrade);
        await AddJob(client, w, hoodId: otherHood);
        foreach (var s in new[] { JobStatus.Assigned, JobStatus.Done, JobStatus.Cancelled }) await AddJob(client, w, s);
        await AddJob(await NewClientId(DateTimeOffset.UtcNow), w);

        (await OpenIds(http)).ShouldBe([match]);
    }

    [Fact]
    public async Task Open_jobs_for_a_worker_with_several_trades_and_areas_lists_each_match()
    {
        var w = await NewWorld();
        var second = await NewWorld();
        var (_, http) = await NewWorker(w, extraTrades: [second.Trade], extraAreas: [second.Hood]);
        var client = await NewClientId();
        var a = await AddJob(client, w);
        var b = await AddJob(client, second);
        var c = await AddJob(client, w, tradeId: second.Trade, hoodId: second.Hood);
        var outside = (await NewHood()).Hood;
        await AddJob(client, w, tradeId: second.Trade, hoodId: outside);

        (await OpenIds(http)).Order().ToList().ShouldBe(new[] { a, b, c }.Order().ToList());
    }

    [Fact]
    public async Task Open_jobs_hides_a_job_with_my_bid_in_any_status_but_others_still_see_it()
    {
        var w = await NewWorld();
        var (workerId, http) = await NewWorker(w);
        var (_, otherHttp) = await NewWorker(w);
        var client = await NewClientId();
        var jobs = new List<Guid>();
        foreach (var s in new[] { BidStatus.Active, BidStatus.Withdrawn, BidStatus.Rejected })
        {
            var job = await AddJob(client, w);
            await AddBid(job, workerId, s);
            jobs.Add(job);
        }

        (await OpenIds(http)).ShouldBeEmpty();
        (await OpenIds(otherHttp)).Order().ToList().ShouldBe(jobs.Order().ToList());
    }

    [Fact]
    public async Task Open_job_item_has_exactly_the_allowed_fields_and_no_private_data()
    {
        var w = await NewWorld();
        var (_, http) = await NewWorker(w);
        var job = await AddJob(await NewClientId(), w, title: "Dead socket");
        await Db(async db =>
        {
            db.JobPhotos.Add(new JobPhoto { Id = Guid.NewGuid(), JobId = job, StoragePath = $"jobs/{job}/a.jpg" });
            db.JobPhotos.Add(new JobPhoto { Id = Guid.NewGuid(), JobId = job, StoragePath = $"jobs/{job}/b.jpg" });
            await db.SaveChangesAsync();
            return 0;
        });

        var r = await http.GetAsync("/api/jobs/open");
        var raw = await Raw(r);
        r.StatusCode.ShouldBe(HttpStatusCode.OK);
        ShouldHaveNoPrivateData(raw);
        var root = JsonDocument.Parse(raw).RootElement;
        var item = root.GetProperty("items")[0];
        item.EnumerateObject().Select(p => p.Name).Order().ToList().ShouldBe(
            ["area", "createdAt", "description", "id", "number", "photoCount", "street", "title", "trade"]);
        item.GetProperty("id").GetGuid().ShouldBe(job);
        item.GetProperty("title").GetString().ShouldBe("Dead socket");
        item.GetProperty("street").GetString().ShouldBe("Bežanijska kosa");
        item.GetProperty("photoCount").GetInt32().ShouldBe(2);
        item.GetProperty("trade").GetProperty("id").GetInt32().ShouldBe(w.Trade);
        item.GetProperty("area").GetProperty("id").GetInt32().ShouldBe(w.Hood);
        item.GetProperty("area").GetProperty("parentId").GetInt32().ShouldBe(w.Municipality);
        root.GetProperty("nextCursor").ValueKind.ShouldBe(JsonValueKind.Null);
    }

    [Fact]
    public async Task Open_jobs_with_no_match_is_200_with_empty_items()
    {
        var (_, http) = await NewWorker(await NewWorld());
        var r = await http.GetAsync("/api/jobs/open");
        r.StatusCode.ShouldBe(HttpStatusCode.OK);
        var body = await Json(r);
        body.GetProperty("items").GetArrayLength().ShouldBe(0);
        body.GetProperty("nextCursor").ValueKind.ShouldBe(JsonValueKind.Null);
    }

    // ---------- US-0070 paging ----------

    [Fact]
    public async Task Open_jobs_page_20_then_5_newest_first_without_gaps_or_duplicates()
    {
        var w = await NewWorld();
        var (_, http) = await NewWorker(w);
        var client = await NewClientId();
        var baseTime = DateTimeOffset.UtcNow.AddHours(-1);
        var ids = new List<Guid>();
        for (var i = 0; i < 25; i++) ids.Add(await AddJob(client, w, createdAt: baseTime.AddSeconds(i / 5))); // groups of 5 share a created time
        var expected = await Db(db => db.Jobs.Where(j => ids.Contains(j.Id)).OrderByDescending(j => j.CreatedAt).ThenByDescending(j => j.Id).Select(j => j.Id).ToListAsync());

        var first = await Json(await http.GetAsync("/api/jobs/open"));
        first.GetProperty("items").GetArrayLength().ShouldBe(20);
        var cursor = first.GetProperty("nextCursor").GetString()!;
        var second = await Json(await http.GetAsync("/api/jobs/open?cursor=" + Uri.EscapeDataString(cursor)));
        second.GetProperty("items").GetArrayLength().ShouldBe(5);
        second.GetProperty("nextCursor").ValueKind.ShouldBe(JsonValueKind.Null);

        first.GetProperty("items").EnumerateArray().Concat(second.GetProperty("items").EnumerateArray())
            .Select(i => i.GetProperty("id").GetGuid()).ToList().ShouldBe(expected);
    }

    [Theory]
    [InlineData("garbage")]
    [InlineData("MTIzXw")]
    [InlineData("!!!")]
    public async Task Invalid_cursor_is_400_naming_cursor_on_both_lists(string cursor)
    {
        var (_, http) = await NewWorker(await NewWorld());
        foreach (var url in new[] { "/api/jobs/open", "/api/bids/mine" })
        {
            var r = await http.GetAsync($"{url}?cursor={cursor}");
            await ShouldBeProblem(r, HttpStatusCode.BadRequest, "validation_failed");
            (await Json(r)).GetProperty("errors").TryGetProperty("cursor", out _).ShouldBeTrue();
        }
    }

    // ---------- US-0071 who may call ----------

    private static readonly (string Method, string Url, bool Body)[] Endpoints =
    [
        ("GET", "/api/jobs/open", false),
        ("POST", "/api/jobs/{job}/bids", true),
        ("GET", "/api/bids/mine", false),
        ("DELETE", "/api/bids/{bid}", false),
    ];

    private static Task<HttpResponseMessage> Call(HttpClient http, (string Method, string Url, bool Body) e, Guid job, Guid bid)
    {
        var request = new HttpRequestMessage(new HttpMethod(e.Method), e.Url.Replace("{job}", job.ToString()).Replace("{bid}", bid.ToString()));
        if (e.Body) request.Content = JsonContent.Create(ValidBid());
        return http.SendAsync(request);
    }

    [Fact]
    public async Task Clients_and_admins_are_not_allowed_on_all_four_endpoints()
    {
        var w = await NewWorld();
        var job = await AddJob(await NewClientId(), w);
        var bid = await AddBid(job, (await NewWorker(w)).Id);
        foreach (var role in new[] { UserRole.Client, UserRole.Admin })
        {
            var http = factory.ClientFor(await factory.SeedUserAsync(role: role));
            foreach (var e in Endpoints) await ShouldBeProblem(await Call(http, e, job, bid), HttpStatusCode.Forbidden, "not_allowed");
        }
        (await BidCount(job)).ShouldBe(1);
        (await StatusOf(bid)).ShouldBe(BidStatus.Active);
    }

    [Fact]
    public async Task No_profile_is_404_profile_missing_and_blocked_is_403_user_blocked_on_all_four_endpoints()
    {
        var noProfile = factory.ClientFor(Guid.NewGuid());
        foreach (var e in Endpoints) await ShouldBeProblem(await Call(noProfile, e, Guid.NewGuid(), Guid.NewGuid()), HttpStatusCode.NotFound, "profile_missing");

        var (_, blocked) = await factory.SignedInUserAsync(UserRole.Worker, DateTimeOffset.UtcNow);
        foreach (var e in Endpoints) await ShouldBeProblem(await Call(blocked, e, Guid.NewGuid(), Guid.NewGuid()), HttpStatusCode.Forbidden, "user_blocked");
    }

    [Fact]
    public async Task No_token_is_401_on_all_four_endpoints()
    {
        var anonymous = factory.CreateClient();
        foreach (var e in Endpoints) await ShouldBeProblem(await Call(anonymous, e, Guid.NewGuid(), Guid.NewGuid()), HttpStatusCode.Unauthorized, "unauthorized");
    }

    [Fact]
    public async Task Pending_worker_cannot_list_or_bid_even_with_an_invalid_body_and_nothing_is_created()
    {
        var w = await NewWorld();
        var (_, http) = await NewWorker(w, approved: false);
        var job = await AddJob(await NewClientId(), w);

        await ShouldBeProblem(await http.GetAsync("/api/jobs/open"), HttpStatusCode.Forbidden, "worker_not_approved");
        await ShouldBeProblem(await PostBid(http, job, ValidBid()), HttpStatusCode.Forbidden, "worker_not_approved");
        await ShouldBeProblem(await PostBid(http, job, new { diagnosticFee = -5 }), HttpStatusCode.Forbidden, "worker_not_approved");
        (await BidCount(job)).ShouldBe(0);
    }

    [Fact]
    public async Task A_worker_sent_back_to_pending_is_refused_until_approved_again()
    {
        var w = await NewWorld();
        var (workerId, http) = await NewWorker(w);
        var job = await AddJob(await NewClientId(), w);
        (await OpenIds(http)).ShouldContain(job);

        await Db(async db =>
        {
            (await db.WorkerProfiles.SingleAsync(p => p.UserId == workerId)).SendBackToPending();
            await db.SaveChangesAsync();
            return 0;
        });
        await ShouldBeProblem(await http.GetAsync("/api/jobs/open"), HttpStatusCode.Forbidden, "worker_not_approved");
        await ShouldBeProblem(await PostBid(http, job, ValidBid()), HttpStatusCode.Forbidden, "worker_not_approved");

        var other = await NewWorld();
        await Db(async db =>
        {
            db.WorkerTrades.Add(new WorkerTrade { WorkerId = workerId, TradeId = other.Trade });
            db.WorkerAreas.Add(new WorkerArea { WorkerId = workerId, AreaId = other.Hood });
            await db.SaveChangesAsync();
            await db.WorkerProfiles.Where(p => p.UserId == workerId).ExecuteUpdateAsync(s => s.SetProperty(p => p.ApprovedAt, DateTimeOffset.UtcNow));
            return 0;
        });
        var newJob = await AddJob(await NewClientId(), other);
        (await OpenIds(http)).ShouldContain(newJob);
    }

    [Fact]
    public async Task Pending_worker_can_still_list_my_bids_and_withdraw()
    {
        var w = await NewWorld();
        var (workerId, http) = await NewWorker(w, approved: false);
        var job = await AddJob(await NewClientId(), w);
        var bid = await AddBid(job, workerId);

        var list = await http.GetAsync("/api/bids/mine");
        list.StatusCode.ShouldBe(HttpStatusCode.OK);
        (await Json(list)).GetProperty("items").GetArrayLength().ShouldBe(1);
        (await http.DeleteAsync($"/api/bids/{bid}")).StatusCode.ShouldBe(HttpStatusCode.NoContent);
    }

    // ---------- US-0072 send a bid ----------

    [Fact]
    public async Task A_window_crossing_midnight_is_accepted_because_start_and_end_are_full_instants()
    {
        var w = await NewWorld();
        var (_, http) = await NewWorker(w);
        var job = await AddJob(await NewClientId(), w);
        var midnight = DateTimeOffset.UtcNow.Date.AddDays(2); // 00:00 UTC two days ahead, inside the 30-day limit
        var start = midnight.AddHours(-2);
        var end = midnight.AddHours(3);

        var r = await PostBid(http, job, new { arrivalWindowStart = start, arrivalWindowEnd = end, diagnosticFee = 0, hourlyRate = 2500 });

        var raw = await Raw(r);
        r.StatusCode.ShouldBe(HttpStatusCode.Created, raw);
        var bid = JsonDocument.Parse(raw).RootElement;
        bid.GetProperty("arrivalWindowStart").GetDateTimeOffset().ShouldBe(start);
        bid.GetProperty("arrivalWindowEnd").GetDateTimeOffset().ShouldBe(end);
    }

    [Fact]
    public async Task Valid_bid_is_201_with_the_my_bids_shape_and_no_private_data()
    {
        var w = await NewWorld();
        var (workerId, http) = await NewWorker(w);
        var job = await AddJob(await NewClientId(), w, title: "Dead socket");
        var start = DateTimeOffset.UtcNow.AddDays(1);

        var r = await PostBid(http, job, new
        {
            arrivalWindowStart = start.ToOffset(TimeSpan.FromHours(2)),
            arrivalWindowEnd = start.AddHours(2).ToOffset(TimeSpan.FromHours(2)),
            diagnosticFee = 0,
            hourlyRate = 2500,
            note = "  Čaj, đ š ž ć 🙂  ",
        });

        var raw = await Raw(r);
        r.StatusCode.ShouldBe(HttpStatusCode.Created, raw);
        ShouldHaveNoPrivateData(raw);
        var bid = JsonDocument.Parse(raw).RootElement;
        bid.EnumerateObject().Select(p => p.Name).Order().ToList().ShouldBe(
            ["arrivalWindowEnd", "arrivalWindowStart", "createdAt", "diagnosticFee", "hourlyRate", "id", "jobArea", "jobId", "jobNumber",
             "jobStatus", "jobStreet", "jobTitle", "jobTrade", "note", "status"]);
        bid.GetProperty("status").GetString().ShouldBe("active");
        bid.GetProperty("jobStatus").GetString().ShouldBe("open");
        bid.GetProperty("jobId").GetGuid().ShouldBe(job);
        bid.GetProperty("jobTitle").GetString().ShouldBe("Dead socket");
        bid.GetProperty("jobStreet").GetString().ShouldBe("Bežanijska kosa");
        bid.GetProperty("jobTrade").GetProperty("id").GetInt32().ShouldBe(w.Trade);
        bid.GetProperty("jobArea").GetProperty("parentId").GetInt32().ShouldBe(w.Municipality);
        bid.GetProperty("diagnosticFee").GetInt32().ShouldBe(0);
        bid.GetProperty("note").GetString().ShouldBe("Čaj, đ š ž ć 🙂");
        bid.GetProperty("arrivalWindowStart").GetString()!.ShouldEndWith("+00:00");
        (bid.GetProperty("arrivalWindowStart").GetDateTimeOffset() - start).Duration().ShouldBeLessThan(TimeSpan.FromSeconds(1));

        var stored = await Db(db => db.Bids.SingleAsync(b => b.JobId == job));
        stored.WorkerId.ShouldBe(workerId);
        stored.Status.ShouldBe(BidStatus.Active);
        stored.Id.ShouldBe(bid.GetProperty("id").GetGuid());

        // The job leaves Open jobs and the bid is on top of My bids.
        (await OpenIds(http)).ShouldNotContain(job);
        var mine = await Json(await http.GetAsync("/api/bids/mine"));
        mine.GetProperty("items")[0].GetProperty("id").GetGuid().ShouldBe(stored.Id);
    }

    [Fact]
    public async Task The_client_sees_the_new_bid_in_my_requests_without_a_phone()
    {
        var w = await NewWorld();
        var (_, workerHttp) = await NewWorker(w);
        var clientId = await NewClientId();
        var clientHttp = factory.ClientFor(clientId);
        var job = await AddJob(clientId, w);

        (await PostBid(workerHttp, job, ValidBid())).StatusCode.ShouldBe(HttpStatusCode.Created);

        var mine = await Json(await clientHttp.GetAsync("/api/jobs/mine"));
        mine.GetProperty("items")[0].GetProperty("bidCount").GetInt32().ShouldBe(1);
        (await Raw(await clientHttp.GetAsync($"/api/jobs/{job}"))).ShouldNotContain("phone", Case.Insensitive);
    }

    // ---------- US-0073 rules ----------

    private static object Body(DateTimeOffset start, DateTimeOffset? end = null, int fee = 1500, int rate = 2500, string? note = null) => new
    {
        arrivalWindowStart = start,
        arrivalWindowEnd = end ?? start.AddHours(2),
        diagnosticFee = fee,
        hourlyRate = rate,
        note,
    };

    [Fact]
    public async Task Invalid_bodies_are_400_naming_each_wrong_field_and_create_nothing()
    {
        var w = await NewWorld();
        var (_, http) = await NewWorker(w);
        var job = await AddJob(await NewClientId(), w);
        var now = DateTimeOffset.UtcNow;
        var s = now.AddDays(1);

        var cases = new (string Field, object Body)[]
        {
            ("arrivalWindowStart", Body(now.AddMinutes(-2))),
            ("arrivalWindowEnd", Body(s, s)),
            ("arrivalWindowEnd", Body(s, s.AddHours(-1))),
            ("arrivalWindowStart", Body(now.AddDays(30).AddMinutes(1))),
            ("arrivalWindowEnd", Body(s, s.AddHours(12).AddMinutes(1))),
            ("diagnosticFee", Body(s, fee: -1)),
            ("diagnosticFee", Body(s, fee: 100_001)),
            ("hourlyRate", Body(s, rate: 0)),
            ("hourlyRate", Body(s, rate: 100_001)),
            ("note", Body(s, note: new string('x', 501))),
            ("note", Body(s, note: "bad​note")),
        };
        foreach (var (field, body) in cases)
        {
            var r = await PostBid(http, job, body);
            await ShouldBeProblem(r, HttpStatusCode.BadRequest, "validation_failed");
            (await Json(r)).GetProperty("errors").TryGetProperty(field, out _).ShouldBeTrue(field);
        }

        var many = await PostBid(http, job, Body(s, fee: -1, rate: 0));
        var errors = (await Json(many)).GetProperty("errors");
        errors.TryGetProperty("diagnosticFee", out _).ShouldBeTrue();
        errors.TryGetProperty("hourlyRate", out _).ShouldBeTrue();

        await ShouldBeProblem(await PostBid(http, job, new { }), HttpStatusCode.BadRequest, "validation_failed");
        var fractional = new StringContent($$"""{"arrivalWindowStart":"{{s:O}}","arrivalWindowEnd":"{{s.AddHours(2):O}}","diagnosticFee":1500.5,"hourlyRate":2500}""",
            System.Text.Encoding.UTF8, "application/json");
        await ShouldBeProblem(await http.PostAsync($"/api/jobs/{job}/bids", fractional), HttpStatusCode.BadRequest, "validation_failed");

        (await BidCount(job)).ShouldBe(0);
    }

    [Fact]
    public async Task The_limits_themselves_are_accepted_and_a_blank_note_is_stored_as_no_note()
    {
        var w = await NewWorld();
        var client = await NewClientId();
        var now = DateTimeOffset.UtcNow;
        var cases = new object[]
        {
            Body(now.AddSeconds(-59), now.AddHours(2), 0, 1, new string('x', 500)),
            Body(now.AddDays(1), now.AddDays(1).AddHours(12), 100_000, 100_000, "   "),
            Body(now.AddDays(30).AddSeconds(-10), now.AddDays(30).AddHours(1), 10, 10),
        };
        var bidIds = new List<Guid>();
        foreach (var body in cases)
        {
            var (_, http) = await NewWorker(w);
            var job = await AddJob(client, w);
            var r = await PostBid(http, job, body);
            r.StatusCode.ShouldBe(HttpStatusCode.Created, await Raw(r));
            bidIds.Add((await Json(r)).GetProperty("id").GetGuid());
        }
        (await Db(db => db.Bids.Where(b => b.Id == bidIds[1]).Select(b => b.Note).SingleAsync())).ShouldBeNull();
    }

    [Fact]
    public async Task A_second_bid_is_409_already_bid_also_after_withdrawing_and_the_first_is_unchanged()
    {
        var w = await NewWorld();
        var (_, http) = await NewWorker(w);
        var job = await AddJob(await NewClientId(), w);
        var first = await Json(await PostBid(http, job, ValidBid("first")));

        await ShouldBeProblem(await PostBid(http, job, ValidBid("second")), HttpStatusCode.Conflict, "already_bid");
        var bidId = first.GetProperty("id").GetGuid();
        (await Db(db => db.Bids.Where(b => b.Id == bidId).Select(b => b.Note).SingleAsync())).ShouldBe("first");

        (await http.DeleteAsync($"/api/bids/{bidId}")).StatusCode.ShouldBe(HttpStatusCode.NoContent);
        await ShouldBeProblem(await PostBid(http, job, ValidBid("third")), HttpStatusCode.Conflict, "already_bid");
        (await BidCount(job)).ShouldBe(1);
    }

    [Fact]
    public async Task Two_simultaneous_identical_bids_give_one_201_and_one_409_already_bid()
    {
        var w = await NewWorld();
        var (_, http) = await NewWorker(w);
        var job = await AddJob(await NewClientId(), w);
        var body = ValidBid();

        var gate = new TaskCompletionSource();
        var calls = Enumerable.Range(0, 2).Select(async _ => { await gate.Task; return await PostBid(http, job, body); }).ToList();
        gate.SetResult();
        var results = await Task.WhenAll(calls);

        results.Select(r => r.StatusCode).Order().ToList().ShouldBe([HttpStatusCode.Created, HttpStatusCode.Conflict]);
        await ShouldBeProblem(results.Single(r => r.StatusCode == HttpStatusCode.Conflict), HttpStatusCode.Conflict, "already_bid");
        (await BidCount(job)).ShouldBe(1);
    }

    [Theory]
    [InlineData(JobStatus.Assigned)]
    [InlineData(JobStatus.Done)]
    [InlineData(JobStatus.Cancelled)]
    public async Task Bid_on_a_job_that_is_not_open_is_409_job_not_open(JobStatus status)
    {
        var w = await NewWorld();
        var (_, http) = await NewWorker(w);
        var job = await AddJob(await NewClientId(), w, status);
        var before = await BidCount(job);

        await ShouldBeProblem(await PostBid(http, job, ValidBid()), HttpStatusCode.Conflict, "job_not_open");
        (await BidCount(job)).ShouldBe(before);
    }

    [Fact]
    public async Task Bid_on_a_closed_job_is_409_job_not_open()
    {
        var w = await NewWorld();
        var (_, http) = await NewWorker(w);
        var job = await AddJob(await NewClientId(), w);
        await Db(async db => { await db.Jobs.Where(j => j.Id == job).ExecuteUpdateAsync(s => s.SetProperty(j => j.Status, JobStatus.Closed)); return 0; });

        await ShouldBeProblem(await PostBid(http, job, ValidBid()), HttpStatusCode.Conflict, "job_not_open");
    }

    [Fact]
    public async Task Unknown_unmatched_or_blocked_clients_jobs_are_404_job_not_found()
    {
        var w = await NewWorld();
        var (_, http) = await NewWorker(w);
        var client = await NewClientId();
        var otherTrade = await NewTrade();
        var (otherHood, _) = await NewHood();
        var jobs = new[]
        {
            Guid.NewGuid(),
            await AddJob(client, w, tradeId: otherTrade),
            await AddJob(client, w, hoodId: otherHood),
            await AddJob(await NewClientId(DateTimeOffset.UtcNow), w),
            await AddJob(client, w, JobStatus.Assigned, tradeId: otherTrade), // state of an unmatched job is not revealed
        };
        foreach (var job in jobs)
        {
            await ShouldBeProblem(await PostBid(http, job, ValidBid()), HttpStatusCode.NotFound, "job_not_found");
            (await BidCount(job)).ShouldBe(job == jobs[^1] ? 1 : 0);
        }

        (await http.PostAsJsonAsync("/api/jobs/not-a-guid/bids", ValidBid())).StatusCode.ShouldBe(HttpStatusCode.NotFound);
    }

    [Fact]
    public async Task Invalid_body_beats_unknown_job_in_the_check_order()
    {
        var (_, http) = await NewWorker(await NewWorld());
        await ShouldBeProblem(await PostBid(http, Guid.NewGuid(), new { diagnosticFee = -1 }), HttpStatusCode.BadRequest, "validation_failed");
    }

    // ---------- BUG-0072 / BUG-0073: wrongly typed body ----------

    private static object[] WronglyTypedBids() =>
    [
        new { arrivalWindowStart = DateTimeOffset.UtcNow.AddDays(1), arrivalWindowEnd = DateTimeOffset.UtcNow.AddDays(1).AddHours(2), diagnosticFee = 1000, hourlyRate = 1.5 },
        new { arrivalWindowStart = DateTimeOffset.UtcNow.AddDays(1), arrivalWindowEnd = DateTimeOffset.UtcNow.AddDays(1).AddHours(2), diagnosticFee = 1500.5, hourlyRate = 200 },
        new { arrivalWindowStart = DateTimeOffset.UtcNow.AddDays(1), arrivalWindowEnd = DateTimeOffset.UtcNow.AddDays(1).AddHours(2), diagnosticFee = "abc", hourlyRate = 200 },
        new { arrivalWindowStart = "tomorrow", arrivalWindowEnd = DateTimeOffset.UtcNow.AddDays(1).AddHours(2), diagnosticFee = 1000, hourlyRate = 200 },
    ];

    [Fact]
    public async Task Wrongly_typed_field_is_400_validation_failed_naming_each_wrong_field()
    {
        var w = await NewWorld();
        var (_, http) = await NewWorker(w);
        var job = await AddJob(await NewClientId(), w);
        var expected = new[] { "hourlyRate", "diagnosticFee", "diagnosticFee", "arrivalWindowStart" };

        var bodies = WronglyTypedBids();
        for (var i = 0; i < bodies.Length; i++)
        {
            var r = await PostBid(http, job, bodies[i]);
            r.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
            var body = await Json(r);
            body.GetProperty("code").GetString().ShouldBe("validation_failed");
            body.GetProperty("errors").TryGetProperty(expected[i], out _).ShouldBeTrue(expected[i]);
        }
        (await BidCount(job)).ShouldBe(0);
    }

    [Fact]
    public async Task Wrongly_typed_body_from_a_pending_worker_is_403_and_from_a_worker_owing_a_rating_is_409()
    {
        var w = await NewWorld();
        var (_, pending) = await NewWorker(w, approved: false);
        var (workerId, gated) = await NewWorker(w);
        var client = await NewClientId();
        await AddDoneJob(client, w, workerId, workerRated: false);
        var job = await AddJob(client, w);

        foreach (var body in WronglyTypedBids())
        {
            await ShouldBeProblem(await PostBid(pending, job, body), HttpStatusCode.Forbidden, "worker_not_approved");
            await ShouldBeProblem(await PostBid(gated, job, body), HttpStatusCode.Conflict, "rating_pending");
        }
        (await BidCount(job)).ShouldBe(0);
    }

    // ---------- US-0074 rating gate ----------

    [Fact]
    public async Task Worker_with_an_unrated_done_job_gets_409_rating_pending_before_the_body_is_checked()
    {
        var w = await NewWorld();
        var (workerId, http) = await NewWorker(w);
        var client = await NewClientId();
        await AddDoneJob(client, w, workerId, workerRated: false);
        var job = await AddJob(client, w);

        await ShouldBeProblem(await PostBid(http, job, ValidBid()), HttpStatusCode.Conflict, "rating_pending");
        await ShouldBeProblem(await PostBid(http, job, new { diagnosticFee = -1 }), HttpStatusCode.Conflict, "rating_pending");
        (await BidCount(job)).ShouldBe(0);
    }

    [Fact]
    public async Task One_rated_and_one_unrated_done_job_is_still_gated_and_the_clients_rating_does_not_count()
    {
        var w = await NewWorld();
        var (workerId, http) = await NewWorker(w);
        var client = await NewClientId();
        await AddDoneJob(client, w, workerId, workerRated: true);
        await AddDoneJob(client, w, workerId, workerRated: false, clientRated: true);
        var job = await AddJob(client, w);

        await ShouldBeProblem(await PostBid(http, job, ValidBid()), HttpStatusCode.Conflict, "rating_pending");
    }

    [Fact]
    public async Task Only_the_callers_own_missing_rating_gates_a_bid()
    {
        var w = await NewWorld();
        var client = await NewClientId();

        var (rated, ratedHttp) = await NewWorker(w); // Done job, own rating given, the client has not rated
        await AddDoneJob(client, w, rated, workerRated: true);
        var (_, freshHttp) = await NewWorker(w);     // no hired jobs
        var (assigned, assignedHttp) = await NewWorker(w); // only an Assigned job
        var assignedJob = await AddJob(client, w, JobStatus.Assigned);
        await Db(async db => { await db.Bids.Where(b => b.JobId == assignedJob).ExecuteUpdateAsync(s => s.SetProperty(b => b.WorkerId, assigned)); return 0; });
        var (other, _) = await NewWorker(w);         // someone else's unrated Done job does not gate this worker
        await AddDoneJob(client, w, other, workerRated: false);

        foreach (var http in new[] { ratedHttp, freshHttp, assignedHttp })
        {
            var job = await AddJob(client, w);
            var r = await PostBid(http, job, ValidBid());
            r.StatusCode.ShouldBe(HttpStatusCode.Created, await Raw(r));
        }
    }

    [Fact]
    public async Task A_gated_worker_can_still_list_open_jobs_see_my_bids_and_withdraw()
    {
        var w = await NewWorld();
        var (workerId, http) = await NewWorker(w);
        var client = await NewClientId();
        var openJob = await AddJob(client, w);
        var bid = await AddBid(await AddJob(client, w), workerId);
        await AddDoneJob(client, w, workerId, workerRated: false);

        (await OpenIds(http)).ShouldContain(openJob);
        (await http.GetAsync("/api/bids/mine")).StatusCode.ShouldBe(HttpStatusCode.OK);
        (await http.DeleteAsync($"/api/bids/{bid}")).StatusCode.ShouldBe(HttpStatusCode.NoContent);
    }

    // ---------- US-0075 my bids ----------

    [Fact]
    public async Task My_bids_lists_only_own_bids_newest_first_with_job_status_and_street_only()
    {
        var w = await NewWorld();
        var (workerId, http) = await NewWorker(w);
        var (otherId, _) = await NewWorker(w);
        var client = await NewClientId();
        var t = DateTimeOffset.UtcNow.AddHours(-2);

        var openJob = await AddJob(client, w, title: "Open one");
        var cancelledJob = await AddJob(client, w, JobStatus.Cancelled, title: "Cancelled one");
        var assignedJob = await AddJob(client, w, JobStatus.Assigned, title: "Assigned one");
        var blockedJob = await AddJob(await NewClientId(DateTimeOffset.UtcNow), w, title: "Blocked client");
        var activeOnOpen = await AddBid(openJob, workerId, BidStatus.Active, t.AddMinutes(1));
        var withdrawn = await AddBid(await AddJob(client, w), workerId, BidStatus.Withdrawn, t.AddMinutes(2));
        var activeOnCancelled = await AddBid(cancelledJob, workerId, BidStatus.Active, t.AddMinutes(3));
        var accepted = await AddBid(assignedJob, workerId, BidStatus.Accepted, t.AddMinutes(4));
        var rejected = await AddBid(await AddJob(client, w, JobStatus.Assigned), workerId, BidStatus.Rejected, t.AddMinutes(5));
        await AddBid(blockedJob, workerId, BidStatus.Active, t.AddMinutes(6));
        await AddBid(openJob, otherId, BidStatus.Active, t.AddMinutes(7));

        var r = await http.GetAsync("/api/bids/mine");
        var raw = await Raw(r);
        r.StatusCode.ShouldBe(HttpStatusCode.OK, raw);
        ShouldHaveNoPrivateData(raw);
        var items = JsonDocument.Parse(raw).RootElement.GetProperty("items").EnumerateArray().ToList();
        items.Select(i => i.GetProperty("id").GetGuid()).ToList().ShouldBe([rejected, accepted, activeOnCancelled, withdrawn, activeOnOpen]);
        items.Select(i => i.GetProperty("status").GetString()).ToList().ShouldBe(["rejected", "accepted", "active", "withdrawn", "active"]);
        items.Select(i => i.GetProperty("jobStatus").GetString()).ToList().ShouldBe(["assigned", "assigned", "cancelled", "open", "open"]);
        items[1].GetProperty("jobTitle").GetString().ShouldBe("Assigned one");
        items[1].GetProperty("jobStreet").GetString().ShouldBe("Bežanijska kosa");
        items[4].GetProperty("jobNumber").GetInt32().ShouldBeGreaterThan(0);
    }

    [Fact]
    public async Task A_bid_on_a_blocked_clients_job_is_hidden_and_comes_back_when_unblocked()
    {
        var w = await NewWorld();
        var (workerId, http) = await NewWorker(w);
        var client = await NewClientId();
        await AddBid(await AddJob(client, w), workerId);

        async Task<int> Count() => (await Json(await http.GetAsync("/api/bids/mine"))).GetProperty("items").GetArrayLength();
        (await Count()).ShouldBe(1);
        await factory.SetBlockedAtAsync(client, DateTimeOffset.UtcNow);
        (await Count()).ShouldBe(0);
        await factory.SetBlockedAtAsync(client, null);
        (await Count()).ShouldBe(1);
    }

    [Fact]
    public async Task My_bids_page_20_then_5_newest_first_without_gaps_or_duplicates()
    {
        var w = await NewWorld();
        var (workerId, http) = await NewWorker(w);
        var client = await NewClientId();
        var t = DateTimeOffset.UtcNow.AddHours(-1);
        var ids = new List<Guid>();
        for (var i = 0; i < 25; i++) ids.Add(await AddBid(await AddJob(client, w), workerId, BidStatus.Active, t.AddSeconds(i / 5)));
        var expected = await Db(db => db.Bids.Where(b => ids.Contains(b.Id)).OrderByDescending(b => b.CreatedAt).ThenByDescending(b => b.Id).Select(b => b.Id).ToListAsync());

        var first = await Json(await http.GetAsync("/api/bids/mine"));
        first.GetProperty("items").GetArrayLength().ShouldBe(20);
        var cursor = first.GetProperty("nextCursor").GetString()!;
        var second = await Json(await http.GetAsync("/api/bids/mine?cursor=" + Uri.EscapeDataString(cursor)));
        second.GetProperty("items").GetArrayLength().ShouldBe(5);
        second.GetProperty("nextCursor").ValueKind.ShouldBe(JsonValueKind.Null);

        first.GetProperty("items").EnumerateArray().Concat(second.GetProperty("items").EnumerateArray())
            .Select(i => i.GetProperty("id").GetGuid()).ToList().ShouldBe(expected);
    }

    [Fact]
    public async Task My_bids_with_no_bids_is_200_with_empty_items()
    {
        var (_, http) = await NewWorker(await NewWorld());
        var body = await Json(await http.GetAsync("/api/bids/mine"));
        body.GetProperty("items").GetArrayLength().ShouldBe(0);
        body.GetProperty("nextCursor").ValueKind.ShouldBe(JsonValueKind.Null);
    }

    // ---------- US-0076 withdraw ----------

    [Fact]
    public async Task Withdraw_is_204_the_client_no_longer_sees_the_bid_and_the_worker_cannot_bid_again()
    {
        var w = await NewWorld();
        var (workerId, http) = await NewWorker(w);
        var clientId = await NewClientId();
        var clientHttp = factory.ClientFor(clientId);
        var job = await AddJob(clientId, w);
        await AddBid(job, (await NewWorker(w)).Id);
        var bid = await AddBid(job, workerId);

        async Task<int> ClientCount() => (await Json(await clientHttp.GetAsync("/api/jobs/mine"))).GetProperty("items")[0].GetProperty("bidCount").GetInt32();
        (await ClientCount()).ShouldBe(2);

        (await http.DeleteAsync($"/api/bids/{bid}")).StatusCode.ShouldBe(HttpStatusCode.NoContent);
        (await StatusOf(bid)).ShouldBe(BidStatus.Withdrawn);
        (await ClientCount()).ShouldBe(1);
        (await OpenIds(http)).ShouldNotContain(job);
        await ShouldBeProblem(await PostBid(http, job, ValidBid()), HttpStatusCode.Conflict, "already_bid");

        var mine = await Json(await http.GetAsync("/api/bids/mine"));
        mine.GetProperty("items")[0].GetProperty("status").GetString().ShouldBe("withdrawn");
    }

    [Fact]
    public async Task Withdrawing_twice_is_409_bid_not_active()
    {
        var w = await NewWorld();
        var (workerId, http) = await NewWorker(w);
        var bid = await AddBid(await AddJob(await NewClientId(), w), workerId);

        (await http.DeleteAsync($"/api/bids/{bid}")).StatusCode.ShouldBe(HttpStatusCode.NoContent);
        await ShouldBeProblem(await http.DeleteAsync($"/api/bids/{bid}"), HttpStatusCode.Conflict, "bid_not_active");
    }

    [Fact]
    public async Task Two_simultaneous_withdrawals_give_one_204_and_one_409_bid_not_active()
    {
        var w = await NewWorld();
        var (workerId, http) = await NewWorker(w);
        var bid = await AddBid(await AddJob(await NewClientId(), w), workerId);

        var gate = new TaskCompletionSource();
        var calls = Enumerable.Range(0, 2).Select(async _ => { await gate.Task; return await http.DeleteAsync($"/api/bids/{bid}"); }).ToList();
        gate.SetResult();
        var results = await Task.WhenAll(calls);

        results.Select(r => r.StatusCode).Order().ToList().ShouldBe([HttpStatusCode.NoContent, HttpStatusCode.Conflict]);
        await ShouldBeProblem(results.Single(r => r.StatusCode == HttpStatusCode.Conflict), HttpStatusCode.Conflict, "bid_not_active");
    }

    [Theory]
    [InlineData(JobStatus.Assigned)]
    [InlineData(JobStatus.Done)]
    [InlineData(JobStatus.Cancelled)]
    public async Task Withdraw_on_a_job_that_is_not_open_is_409_job_not_open_first_and_nothing_changes(JobStatus status)
    {
        var w = await NewWorld();
        var (workerId, http) = await NewWorker(w);
        var job = await AddJob(await NewClientId(), w, status);
        var bid = await AddBid(job, workerId);

        await ShouldBeProblem(await http.DeleteAsync($"/api/bids/{bid}"), HttpStatusCode.Conflict, "job_not_open");
        (await StatusOf(bid)).ShouldBe(BidStatus.Active);

        // Job state is checked before bid state.
        await Db(async db => { await db.Bids.Where(b => b.Id == bid).ExecuteUpdateAsync(s => s.SetProperty(b => b.Status, BidStatus.Withdrawn)); return 0; });
        await ShouldBeProblem(await http.DeleteAsync($"/api/bids/{bid}"), HttpStatusCode.Conflict, "job_not_open");
    }

    [Theory]
    [InlineData(BidStatus.Accepted)]
    [InlineData(BidStatus.Rejected)]
    public async Task Only_an_active_bid_can_be_withdrawn(BidStatus status)
    {
        var w = await NewWorld();
        var (workerId, http) = await NewWorker(w);
        var bid = await AddBid(await AddJob(await NewClientId(), w), workerId, status);

        await ShouldBeProblem(await http.DeleteAsync($"/api/bids/{bid}"), HttpStatusCode.Conflict, "bid_not_active");
        (await StatusOf(bid)).ShouldBe(status);
    }

    [Fact]
    public async Task Unknown_malformed_or_another_workers_bid_is_404_bid_not_found_and_unchanged()
    {
        var w = await NewWorld();
        var (ownerId, _) = await NewWorker(w);
        var (_, http) = await NewWorker(w);
        var bid = await AddBid(await AddJob(await NewClientId(), w), ownerId);

        await ShouldBeProblem(await http.DeleteAsync($"/api/bids/{bid}"), HttpStatusCode.NotFound, "bid_not_found");
        await ShouldBeProblem(await http.DeleteAsync($"/api/bids/{Guid.NewGuid()}"), HttpStatusCode.NotFound, "bid_not_found");
        await ShouldBeProblem(await http.DeleteAsync("/api/bids/not-a-guid"), HttpStatusCode.NotFound, "bid_not_found");
        (await StatusOf(bid)).ShouldBe(BidStatus.Active);
    }
}
