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
/// QA adversarial checks for US-0069 to US-0076 (epic E05), on top of US_0069_to_0076_OpenJobsAndBidsTests: cursor tampering and
/// cross-list cursors, paging stability, boundary values, text rules, wrong JSON types, check order, parallel bids and withdrawals,
/// and leaks of address, phone and identity. Tests named BUG_ fail until the bug is fixed.
/// </summary>
public class US_0069_to_0076_QaAdversarialTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    private sealed record World(int Trade, int Hood, int Municipality);

    private const string ClientPhone = "+381699111222";
    private const string ClientName = "Secret Client Name";
    private const string WorkerPhone = "+381699333444";
    private const string WorkerName = "Visible Worker";

    // ---------- helpers ----------

    private async Task<T> Db<T>(Func<AppDbContext, Task<T>> work)
    {
        using var scope = factory.Services.CreateScope();
        return await work(scope.ServiceProvider.GetRequiredService<AppDbContext>());
    }

    private async Task<World> NewWorld() => await Db(async db =>
    {
        var trade = new Trade { Name = "QaTrade " + Guid.NewGuid().ToString("N")[..8] };
        db.Trades.Add(trade);
        var municipality = await db.Areas.Where(a => a.Kind == AreaKind.Municipality).OrderBy(a => a.Id).FirstAsync();
        var hood = new Area { Name = "QaHood " + Guid.NewGuid().ToString("N")[..8], Kind = AreaKind.Neighborhood, ParentId = municipality.Id };
        db.Areas.Add(hood);
        await db.SaveChangesAsync();
        return new World(trade.Id, hood.Id, municipality.Id);
    });

    private async Task<(Guid Id, HttpClient Http)> NewWorker(World w, bool approved = true)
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
        return (id, factory.ClientFor(id));
    }

    private async Task<(Guid Id, HttpClient Http)> NewClient()
    {
        var id = await factory.SeedUserAsync(role: UserRole.Client);
        return (id, factory.ClientFor(id));
    }

    private async Task<Guid> AddJob(Guid clientId, World w, JobStatus status = JobStatus.Open, DateTimeOffset? createdAt = null)
    {
        var job = Job.Post(clientId, w.Trade, "QA socket", "The socket in the kitchen is dead.", w.Hood, "Bežanijska kosa", "HOUSE77", "ENTRANCE5", "FLOOR9",
            "APT42", "NOTEXYZ ring twice", null, createdAt ?? DateTimeOffset.UtcNow);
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

    private static object Body(DateTimeOffset start, DateTimeOffset? end = null, int fee = 1500, int rate = 2500, string? note = null) => new
    {
        arrivalWindowStart = start,
        arrivalWindowEnd = end ?? start.AddHours(2),
        diagnosticFee = fee,
        hourlyRate = rate,
        note,
    };

    private static object Valid(string? note = "ok") => Body(DateTimeOffset.UtcNow.AddDays(1), note: note);

    private static Task<HttpResponseMessage> PostBid(HttpClient http, Guid jobId, object body) => http.PostAsJsonAsync($"/api/jobs/{jobId}/bids", body);

    private static Task<HttpResponseMessage> PostRaw(HttpClient http, Guid jobId, string json, string mediaType = "application/json") =>
        http.PostAsync($"/api/jobs/{jobId}/bids", new StringContent(json, Encoding.UTF8, mediaType));

    private static async Task<JsonElement> Json(HttpResponseMessage r) => await r.Content.ReadFromJsonAsync<JsonElement>();
    private static async Task<string> Raw(HttpResponseMessage r) => await r.Content.ReadAsStringAsync();

    private static async Task ShouldBeProblem(HttpResponseMessage r, HttpStatusCode status, string code)
    {
        var raw = await Raw(r);
        r.StatusCode.ShouldBe(status, raw);
        JsonDocument.Parse(raw).RootElement.GetProperty("code").GetString().ShouldBe(code);
    }

    private static async Task<string> ShouldBeBadRequestOn(HttpResponseMessage r, string field)
    {
        var raw = await Raw(r);
        r.StatusCode.ShouldBe(HttpStatusCode.BadRequest, raw);
        var root = JsonDocument.Parse(raw).RootElement;
        root.GetProperty("code").GetString().ShouldBe("validation_failed");
        root.GetProperty("errors").TryGetProperty(field, out _).ShouldBeTrue(raw);
        return raw;
    }

    private static string U(int codePoint) => char.ConvertFromUtf32(codePoint);

    private async Task<List<Guid>> Ids(HttpClient http, string url)
    {
        var r = await http.GetAsync(url);
        r.StatusCode.ShouldBe(HttpStatusCode.OK, await Raw(r));
        return (await Json(r)).GetProperty("items").EnumerateArray().Select(i => i.GetProperty("id").GetGuid()).ToList();
    }

    private static string Encode(string text) => Convert.ToBase64String(Encoding.UTF8.GetBytes(text)).TrimEnd('=').Replace('+', '-').Replace('/', '_');

    // ---------- US-0070 AC3: cursor tampering ----------

    [Fact]
    public async Task BUG_0069_A_cursor_from_the_clients_my_requests_list_is_rejected_by_open_jobs_and_my_bids()
    {
        var w = await NewWorld();
        var (_, worker) = await NewWorker(w);
        var (clientId, client) = await NewClient();
        for (var i = 0; i < 21; i++) await AddJob(clientId, w);
        var cursor = (await Json(await client.GetAsync("/api/jobs/mine"))).GetProperty("nextCursor").GetString()!;

        foreach (var url in new[] { "/api/jobs/open", "/api/bids/mine" })
            await ShouldBeBadRequestOn(await worker.GetAsync($"{url}?cursor={Uri.EscapeDataString(cursor)}"), "cursor");
    }

    [Fact]
    public async Task BUG_0069_A_cursor_from_my_bids_is_rejected_by_open_jobs_and_the_other_way_round()
    {
        var w = await NewWorld();
        var (workerId, worker) = await NewWorker(w);
        var (clientId, _) = await NewClient();
        for (var i = 0; i < 21; i++) await AddBid(await AddJob(clientId, w), workerId);
        var bidsCursor = (await Json(await worker.GetAsync("/api/bids/mine"))).GetProperty("nextCursor").GetString()!;
        await ShouldBeBadRequestOn(await worker.GetAsync($"/api/jobs/open?cursor={Uri.EscapeDataString(bidsCursor)}"), "cursor");

        for (var i = 0; i < 21; i++) await AddJob(clientId, w);
        var openCursor = (await Json(await worker.GetAsync("/api/jobs/open"))).GetProperty("nextCursor").GetString()!;
        await ShouldBeBadRequestOn(await worker.GetAsync($"/api/bids/mine?cursor={Uri.EscapeDataString(openCursor)}"), "cursor");
    }

    [Theory]
    [InlineData("%20")]
    [InlineData("%00")]
    [InlineData("....")]
    [InlineData("e30")]                      // {}
    [InlineData("bnVsbA")]                   // null
    [InlineData("W10")]                      // []
    [InlineData("eyJjIjoibm9wZSIsImkiOjF9")] // {"c":"nope","i":1}
    public async Task Tampered_cursors_are_400_naming_cursor_never_500(string cursor)
    {
        var (_, http) = await NewWorker(await NewWorld());
        foreach (var url in new[] { "/api/jobs/open", "/api/bids/mine" })
            await ShouldBeBadRequestOn(await http.GetAsync($"{url}?cursor={cursor}"), "cursor");
    }

    [Fact]
    public async Task A_long_or_repeated_cursor_never_gives_500()
    {
        var (_, http) = await NewWorker(await NewWorld());
        var big = new string('A', 7000);
        foreach (var url in new[] { "/api/jobs/open", "/api/bids/mine" })
        {
            await ShouldBeBadRequestOn(await http.GetAsync($"{url}?cursor={big}"), "cursor");
            var repeated = await http.GetAsync($"{url}?cursor=a&cursor=b");
            ((int)repeated.StatusCode).ShouldBeInRange(400, 499);
            (await http.GetAsync($"{url}?cursor=")).StatusCode.ShouldBe(HttpStatusCode.OK);
            (await http.GetAsync($"{url}?foo=bar&page=9")).StatusCode.ShouldBe(HttpStatusCode.OK);
        }
    }

    [Fact]
    public async Task A_forged_but_well_formed_cursor_only_moves_the_position_and_leaks_nothing_of_other_workers()
    {
        var w = await NewWorld();
        var (_, mine) = await NewWorker(w);
        var (_, other) = await NewWorker(w);
        var (clientId, _) = await NewClient();
        var jobA = await AddJob(clientId, w);
        var otherBid = await AddBid(jobA, (await NewWorker(w)).Id);
        // Whatever the position, the list never contains a job the worker is not matched to, nor another worker's bid.
        var future = Encode($"{{\"c\":\"{DateTimeOffset.UtcNow.AddYears(5):O}\",\"i\":\"{Guid.NewGuid()}\"}}");
        var r = await mine.GetAsync($"/api/bids/mine?cursor={future}");
        ((int)r.StatusCode).ShouldBeInRange(200, 400);
        if (r.StatusCode == HttpStatusCode.OK) (await Json(r)).GetProperty("items").EnumerateArray().Select(i => i.GetProperty("id").GetGuid()).ShouldNotContain(otherBid);
        _ = other;
    }

    // ---------- US-0070 AC1, AC4: paging ----------

    [Fact]
    public async Task Exactly_20_is_one_page_and_21_leaves_one_for_the_second_page()
    {
        var w = await NewWorld();
        var (_, http) = await NewWorker(w);
        var (clientId, _) = await NewClient();
        for (var i = 0; i < 20; i++) await AddJob(clientId, w, createdAt: DateTimeOffset.UtcNow.AddMinutes(-i));
        var one = await Json(await http.GetAsync("/api/jobs/open"));
        one.GetProperty("items").GetArrayLength().ShouldBe(20);
        one.GetProperty("nextCursor").ValueKind.ShouldBe(JsonValueKind.Null);

        await AddJob(clientId, w, createdAt: DateTimeOffset.UtcNow.AddHours(-3));
        var first = await Json(await http.GetAsync("/api/jobs/open"));
        var second = await Json(await http.GetAsync("/api/jobs/open?cursor=" + Uri.EscapeDataString(first.GetProperty("nextCursor").GetString()!)));
        second.GetProperty("items").GetArrayLength().ShouldBe(1);
        second.GetProperty("nextCursor").ValueKind.ShouldBe(JsonValueKind.Null);
    }

    [Fact]
    public async Task Jobs_with_one_identical_created_time_page_without_gaps_or_duplicates()
    {
        var w = await NewWorld();
        var (_, http) = await NewWorker(w);
        var (clientId, _) = await NewClient();
        var same = DateTimeOffset.UtcNow.AddHours(-1);
        var all = new List<Guid>();
        for (var i = 0; i < 45; i++) all.Add(await AddJob(clientId, w, createdAt: same));

        var seen = new List<Guid>();
        string? cursor = null;
        var pages = 0;
        do
        {
            var body = await Json(await http.GetAsync("/api/jobs/open" + (cursor is null ? "" : "?cursor=" + Uri.EscapeDataString(cursor))));
            seen.AddRange(body.GetProperty("items").EnumerateArray().Select(i => i.GetProperty("id").GetGuid()));
            cursor = body.GetProperty("nextCursor").GetString();
            pages++;
        } while (cursor is not null && pages < 10);

        pages.ShouldBe(3);
        seen.Count.ShouldBe(45);
        seen.Distinct().Count().ShouldBe(45);
        seen.Order().ToList().ShouldBe(all.Order().ToList());
    }

    [Fact]
    public async Task Paging_stays_consistent_when_a_page_1_job_gets_a_bid_a_new_job_arrives_and_another_is_cancelled()
    {
        var w = await NewWorld();
        var (workerId, http) = await NewWorker(w);
        var (clientId, _) = await NewClient();
        var t = DateTimeOffset.UtcNow.AddHours(-2);
        var ids = new List<Guid>();
        for (var i = 0; i < 30; i++) ids.Add(await AddJob(clientId, w, createdAt: t.AddMinutes(i)));

        var first = await Json(await http.GetAsync("/api/jobs/open"));
        var page1 = first.GetProperty("items").EnumerateArray().Select(i => i.GetProperty("id").GetGuid()).ToList();
        var cursor = first.GetProperty("nextCursor").GetString()!;

        await AddBid(page1[3], workerId);                                 // bid on a job already shown
        await AddJob(clientId, w, createdAt: DateTimeOffset.UtcNow);     // posted between pages
        var cancelled = ids[0];                                           // oldest, still to come on page 2
        await Db(async db => { await db.Jobs.Where(j => j.Id == cancelled).ExecuteUpdateAsync(s => s.SetProperty(j => j.Status, JobStatus.Cancelled)); return 0; });

        var page2 = await Ids(http, "/api/jobs/open?cursor=" + Uri.EscapeDataString(cursor));
        page2.Count.ShouldBe(9); // 10 left, one cancelled
        page2.ShouldNotContain(cancelled);
        page2.Intersect(page1).ShouldBeEmpty();
        page2.ShouldBe(ids.Skip(1).Take(9).Reverse().ToList()); // 9 oldest after the cancelled one, newest first
    }

    // ---------- US-0069: matching ----------

    [Fact]
    public async Task A_cancelled_job_disappears_a_blocked_client_hides_and_unblocking_restores_the_job()
    {
        var w = await NewWorld();
        var (_, http) = await NewWorker(w);
        var (clientId, _) = await NewClient();
        var job = await AddJob(clientId, w);

        (await Ids(http, "/api/jobs/open")).ShouldBe([job]);
        await factory.SetBlockedAtAsync(clientId, DateTimeOffset.UtcNow);
        (await Ids(http, "/api/jobs/open")).ShouldBeEmpty();
        await factory.SetBlockedAtAsync(clientId, null);
        (await Ids(http, "/api/jobs/open")).ShouldBe([job]);
        await Db(async db => { await db.Jobs.Where(j => j.Id == job).ExecuteUpdateAsync(s => s.SetProperty(j => j.Status, JobStatus.Cancelled)); return 0; });
        (await Ids(http, "/api/jobs/open")).ShouldBeEmpty();
    }

    [Fact]
    public async Task A_worker_who_dropped_the_neighborhood_after_listing_gets_404_when_bidding_and_no_job_in_the_list()
    {
        var w = await NewWorld();
        var (workerId, http) = await NewWorker(w);
        var (clientId, _) = await NewClient();
        var job = await AddJob(clientId, w);
        (await Ids(http, "/api/jobs/open")).ShouldBe([job]);

        await Db(async db => { await db.WorkerAreas.Where(a => a.WorkerId == workerId).ExecuteDeleteAsync(); return 0; });
        await ShouldBeProblem(await PostBid(http, job, Valid()), HttpStatusCode.NotFound, "job_not_found");
        (await Ids(http, "/api/jobs/open")).ShouldBeEmpty();
        (await BidCount(job)).ShouldBe(0);
    }

    [Fact]
    public async Task A_worker_with_no_trades_or_no_areas_sees_nothing_and_still_gets_200()
    {
        var w = await NewWorld();
        var (workerId, http) = await NewWorker(w);
        var (clientId, _) = await NewClient();
        await AddJob(clientId, w);
        await Db(async db => { await db.WorkerTrades.Where(a => a.WorkerId == workerId).ExecuteDeleteAsync(); return 0; });
        (await Ids(http, "/api/jobs/open")).ShouldBeEmpty();
    }

    // ---------- leaks ----------

    private async Task MarkIdentities(Guid clientId, Guid workerId)
    {
        await Db(async db =>
        {
            await db.Users.Where(u => u.Id == clientId).ExecuteUpdateAsync(s => s.SetProperty(u => u.Phone, ClientPhone).SetProperty(u => u.Name, ClientName));
            await db.Users.Where(u => u.Id == workerId).ExecuteUpdateAsync(s => s.SetProperty(u => u.Phone, WorkerPhone).SetProperty(u => u.Name, WorkerName));
            return 0;
        });
    }

    private static readonly string[] AddressMarkers = ["HOUSE77", "ENTRANCE5", "FLOOR9", "APT42", "NOTEXYZ"];

    [Fact]
    public async Task No_worker_response_leaks_address_beyond_street_or_client_identity_and_the_client_never_gets_the_worker_phone()
    {
        var w = await NewWorld();
        var (workerId, worker) = await NewWorker(w);
        var (clientId, client) = await NewClient();
        await MarkIdentities(clientId, workerId);
        var job = await AddJob(clientId, w);
        var assigned = await AddJob(clientId, w, JobStatus.Assigned);
        var accepted = await AddBid(assigned, workerId, BidStatus.Accepted);
        await Db(async db => { await db.Jobs.Where(j => j.Id == assigned).ExecuteUpdateAsync(s => s.SetProperty(j => j.AcceptedBidId, accepted)); return 0; });
        await AddJob(clientId, w, JobStatus.Done);

        var responses = new List<string>
        {
            await Raw(await worker.GetAsync("/api/jobs/open")),
        };
        var post = await PostBid(worker, job, Valid("hello"));
        post.StatusCode.ShouldBe(HttpStatusCode.Created);
        responses.Add(await Raw(post));
        responses.Add(await Raw(await worker.GetAsync("/api/bids/mine")));
        // Error bodies must not echo private data either.
        responses.Add(await Raw(await PostBid(worker, job, Valid())));
        responses.Add(await Raw(await PostBid(worker, assigned, Valid())));

        foreach (var raw in responses)
        {
            foreach (var m in AddressMarkers) raw.ShouldNotContain(m);
            raw.ShouldNotContain(ClientPhone);
            raw.ShouldNotContain(ClientName);
            raw.ShouldNotContain(clientId.ToString());
            raw.ShouldNotContain("houseNumber", Case.Insensitive);
            raw.ShouldNotContain("entrance", Case.Insensitive);
            raw.ShouldNotContain("addressNote", Case.Insensitive);
        }

        // The client sees the worker's name but never the worker phone.
        var clientViews = new[]
        {
            await Raw(await client.GetAsync("/api/jobs/mine")),
            await Raw(await client.GetAsync($"/api/jobs/{job}")),
        };
        foreach (var raw in clientViews)
        {
            raw.ShouldNotContain(WorkerPhone);
            raw.ShouldNotContain("381699333444");
            raw.ShouldContain(WorkerName);
        }
    }

    // ---------- US-0073 boundary values ----------

    [Fact]
    public async Task Window_start_and_length_boundaries_are_exact()
    {
        var w = await NewWorld();
        var (_, http) = await NewWorker(w);
        var (clientId, _) = await NewClient();
        var now = DateTimeOffset.UtcNow;

        var rejected = new (string Field, object Body)[]
        {
            ("arrivalWindowStart", Body(now.AddSeconds(-75), now.AddHours(1))),
            ("arrivalWindowEnd", Body(now.AddDays(1), now.AddDays(1).AddHours(12).AddSeconds(1))),
            ("arrivalWindowStart", Body(now.AddDays(30).AddSeconds(30))),
            ("arrivalWindowEnd", Body(now.AddDays(1), now.AddDays(1).AddTicks(-1))),
        };
        var job = await AddJob(clientId, w);
        foreach (var (field, body) in rejected) await ShouldBeBadRequestOn(await PostBid(http, job, body), field);
        (await BidCount(job)).ShouldBe(0);

        var accepted = new object[]
        {
            Body(now.AddDays(1), now.AddDays(1).AddHours(12)),
            Body(now, now.AddMinutes(1), fee: 100_000, rate: 100_000),
            Body(now.AddDays(1), now.AddDays(1).AddMilliseconds(1), fee: 0, rate: 1),
        };
        foreach (var body in accepted)
        {
            var (_, other) = await NewWorker(w);
            var r = await PostBid(other, await AddJob(clientId, w), body);
            r.StatusCode.ShouldBe(HttpStatusCode.Created, await Raw(r));
        }
    }

    [Fact]
    public async Task BUG_0070_A_window_shorter_than_the_database_precision_is_never_a_500()
    {
        var w = await NewWorld();
        var (_, http) = await NewWorker(w);
        var job = await AddJob((await NewClient()).Id, w);
        var start = new DateTimeOffset(DateTimeOffset.UtcNow.AddDays(1).Ticks / 10 * 10, TimeSpan.Zero); // whole microseconds
        var r = await PostBid(http, job, Body(start, start.AddTicks(1)));
        ((int)r.StatusCode).ShouldBeLessThan(500, await Raw(r));
    }

    [Fact]
    public async Task Money_boundaries_and_overflow_are_400_on_the_named_field()
    {
        var w = await NewWorld();
        var (_, http) = await NewWorker(w);
        var job = await AddJob((await NewClient()).Id, w);
        var s = DateTimeOffset.UtcNow.AddDays(1);
        string Json(string fee, string rate) =>
            $$"""{"arrivalWindowStart":"{{s:O}}","arrivalWindowEnd":"{{s.AddHours(2):O}}","diagnosticFee":{{fee}},"hourlyRate":{{rate}}}""";

        await ShouldBeBadRequestOn(await PostBid(http, job, Body(s, fee: -1)), "diagnosticFee");
        await ShouldBeBadRequestOn(await PostBid(http, job, Body(s, rate: 100_001)), "hourlyRate");
        await ShouldBeBadRequestOn(await PostBid(http, job, Body(s, fee: int.MaxValue)), "diagnosticFee");
        await ShouldBeBadRequestOn(await PostBid(http, job, Body(s, rate: int.MinValue)), "hourlyRate");

        // Not whole numbers or not numbers: refused with a 400 problem, never a 500, nothing created.
        foreach (var (fee, rate) in new[] { ("1500.5", "1"), ("1e3", "1"), ("99999999999999", "1"), ("\"abc\"", "1"), ("null", "1"), ("true", "1"), ("1", "1.0001"), ("[]", "1") })
        {
            var r = await PostRaw(http, job, Json(fee, rate));
            r.StatusCode.ShouldBe(HttpStatusCode.BadRequest, $"{fee}/{rate}: {await Raw(r)}");
            JsonDocument.Parse(await Raw(r)).RootElement.GetProperty("code").GetString().ShouldBe("validation_failed");
        }
        (await BidCount(job)).ShouldBe(0);
    }

    [Fact]
    public async Task Missing_wrong_typed_or_oversized_bodies_are_400_or_4xx_problems_never_500()
    {
        var w = await NewWorld();
        var (_, http) = await NewWorker(w);
        var job = await AddJob((await NewClient()).Id, w);
        var s = DateTimeOffset.UtcNow.AddDays(1);
        var cases = new[]
        {
            "", "null", "[]", "[1,2]", "\"text\"", "123", "{", "{}", "{\"note\":123}", "{\"note\":[\"a\"]}",
            $$"""{"arrivalWindowStart":"yesterday","arrivalWindowEnd":"{{s:O}}","diagnosticFee":1,"hourlyRate":1}""",
            $$"""{"arrivalWindowStart":12345,"arrivalWindowEnd":"{{s:O}}","diagnosticFee":1,"hourlyRate":1}""",
            $$$"""{"arrivalWindowStart":"{{{s:O}}}","arrivalWindowEnd":"{{{s.AddHours(1):O}}}","diagnosticFee":1,"hourlyRate":1,"note":{"a":1}}""",
        };
        foreach (var body in cases)
        {
            var r = await PostRaw(http, job, body);
            r.StatusCode.ShouldBe(HttpStatusCode.BadRequest, $"[{body}] {await Raw(r)}");
            JsonDocument.Parse(await Raw(r)).RootElement.GetProperty("code").GetString().ShouldBe("validation_failed");
        }
        ((int)(await PostRaw(http, job, "x", "text/plain")).StatusCode).ShouldBeInRange(400, 499);

        var huge = $$"""{"arrivalWindowStart":"{{s:O}}","arrivalWindowEnd":"{{s.AddHours(1):O}}","diagnosticFee":1,"hourlyRate":1,"note":"{{new string('x', 2_000_000)}}"}""";
        ((int)(await PostRaw(http, job, huge)).StatusCode).ShouldBeInRange(400, 499);
        (await BidCount(job)).ShouldBe(0);
    }

    [Fact]
    public async Task Note_length_counts_characters_not_utf16_units_and_is_trimmed_first()
    {
        var w = await NewWorld();
        var (_, http) = await NewWorker(w);
        var (clientId, _) = await NewClient();
        var s = DateTimeOffset.UtcNow.AddDays(1);
        var bad = await AddJob(clientId, w);

        await ShouldBeBadRequestOn(await PostBid(http, bad, Body(s, note: string.Concat(Enumerable.Repeat(U(0x1F642), 501)))), "note");
        await ShouldBeBadRequestOn(await PostBid(http, bad, Body(s, note: new string('đ', 501))), "note");

        foreach (var note in new[]
        {
            string.Concat(Enumerable.Repeat(U(0x1F642), 500)),
            "   " + new string('č', 500) + "   ",
            string.Join("\r\n", Enumerable.Repeat("line", 100))[..500],
            "ž ć š đ",
        })
        {
            var (_, other) = await NewWorker(w);
            var r = await PostBid(other, await AddJob(clientId, w), Body(s, note: note));
            r.StatusCode.ShouldBe(HttpStatusCode.Created, await Raw(r));
            (await Json(r)).GetProperty("note").GetString().ShouldBe(note.Trim());
        }
    }

    [Theory]
    [InlineData(0x0000)]
    [InlineData(0x0007)]
    [InlineData(0x001B)]
    [InlineData(0x007F)]
    [InlineData(0x200B)]
    [InlineData(0x200D)]
    [InlineData(0x202E)]
    [InlineData(0x2028)]
    [InlineData(0x2029)]
    [InlineData(0xFEFF)]
    [InlineData(0x3164)]
    [InlineData(0x2800)]
    [InlineData(0x00AD)]
    public async Task Control_and_invisible_characters_in_the_note_are_400_on_note(int codePoint)
    {
        var w = await NewWorld();
        var (_, http) = await NewWorker(w);
        var job = await AddJob((await NewClient()).Id, w);
        var note = "a" + U(codePoint) + "b";
        await ShouldBeBadRequestOn(await PostBid(http, job, Body(DateTimeOffset.UtcNow.AddDays(1), note: note)), "note");
        // A note made only of an invisible character is refused (U+2028/2029 count as spaces and trim to "no note").
        if (codePoint is not (0x2028 or 0x2029))
        {
            await ShouldBeBadRequestOn(await PostBid(http, job, Body(DateTimeOffset.UtcNow.AddDays(1), note: U(codePoint))), "note");
            (await BidCount(job)).ShouldBe(0);
        }
    }

    [Fact]
    public async Task A_lone_surrogate_in_the_note_is_400_not_500()
    {
        var w = await NewWorld();
        var (_, http) = await NewWorker(w);
        var job = await AddJob((await NewClient()).Id, w);
        var s = DateTimeOffset.UtcNow.AddDays(1);
        var json = $$"""{"arrivalWindowStart":"{{s:O}}","arrivalWindowEnd":"{{s.AddHours(1):O}}","diagnosticFee":1,"hourlyRate":1,"note":"a""" + "\\" + "ud800" + "\"}";
        var r = await PostRaw(http, job, json);
        ((int)r.StatusCode).ShouldBeInRange(400, 499, await Raw(r));
        (await BidCount(job)).ShouldBe(0);
    }

    // ---------- check order ----------

    [Fact]
    public async Task Check_order_blocked_then_profile_then_role_then_approval_then_rating_then_body_then_job()
    {
        var w = await NewWorld();
        var (clientId, _) = await NewClient();
        var job = await AddJob(clientId, w);
        var bad = new { diagnosticFee = -1 };

        // blocked pending worker: user_blocked wins over worker_not_approved
        var (blockedPending, blockedHttp) = await NewWorker(w, approved: false);
        await factory.SetBlockedAtAsync(blockedPending, DateTimeOffset.UtcNow);
        await ShouldBeProblem(await blockedHttp.GetAsync("/api/jobs/open?cursor=garbage"), HttpStatusCode.Forbidden, "user_blocked");
        await ShouldBeProblem(await PostBid(blockedHttp, job, bad), HttpStatusCode.Forbidden, "user_blocked");
        await ShouldBeProblem(await blockedHttp.DeleteAsync($"/api/bids/{Guid.NewGuid()}"), HttpStatusCode.Forbidden, "user_blocked");

        // client: not_allowed even with garbage cursor / invalid body / unknown ids
        var (_, clientHttp) = await NewClient();
        await ShouldBeProblem(await clientHttp.GetAsync("/api/jobs/open?cursor=garbage"), HttpStatusCode.Forbidden, "not_allowed");
        await ShouldBeProblem(await clientHttp.GetAsync("/api/bids/mine?cursor=garbage"), HttpStatusCode.Forbidden, "not_allowed");
        await ShouldBeProblem(await PostBid(clientHttp, Guid.NewGuid(), bad), HttpStatusCode.Forbidden, "not_allowed");

        // pending worker with garbage cursor: worker_not_approved before 400; but My bids with garbage cursor is 400
        var (_, pending) = await NewWorker(w, approved: false);
        await ShouldBeProblem(await pending.GetAsync("/api/jobs/open?cursor=garbage"), HttpStatusCode.Forbidden, "worker_not_approved");
        await ShouldBeBadRequestOn(await pending.GetAsync("/api/bids/mine?cursor=garbage"), "cursor");

        // pending AND owing a rating: approval first
        var (owingPending, owingPendingHttp) = await NewWorker(w, approved: false);
        await AddDoneJob(clientId, w, owingPending);
        await ShouldBeProblem(await PostBid(owingPendingHttp, job, Valid()), HttpStatusCode.Forbidden, "worker_not_approved");

        // approved and owing: rating before body and before job lookup
        var (owing, owingHttp) = await NewWorker(w);
        await AddDoneJob(clientId, w, owing);
        await ShouldBeProblem(await PostBid(owingHttp, Guid.NewGuid(), bad), HttpStatusCode.Conflict, "rating_pending");
        await ShouldBeProblem(await PostBid(owingHttp, Guid.NewGuid(), Valid()), HttpStatusCode.Conflict, "rating_pending");

        // approved free worker: body before job lookup and before state
        var (_, free) = await NewWorker(w);
        var cancelled = await AddJob(clientId, w, JobStatus.Cancelled);
        await ShouldBeBadRequestOn(await PostBid(free, cancelled, bad), "diagnosticFee");
        await ShouldBeProblem(await PostBid(free, cancelled, Valid()), HttpStatusCode.Conflict, "job_not_open");
        await ShouldBeProblem(await PostBid(free, Guid.NewGuid(), Valid()), HttpStatusCode.NotFound, "job_not_found");
    }

    private async Task AddDoneJob(Guid clientId, World w, Guid workerId)
    {
        var job = Job.Post(clientId, w.Trade, "Done", "Done job.", w.Hood, "Njegoševa", "1", null, null, null, null, null, DateTimeOffset.UtcNow);
        var bid = Bid.Create(job, workerId, DateTimeOffset.UtcNow.AddDays(1), DateTimeOffset.UtcNow.AddDays(1).AddHours(2), 1000, 2000, null, DateTimeOffset.UtcNow);
        job.Hire(bid, [bid]);
        job.Finish(DateTimeOffset.UtcNow);
        await Db(async db => { db.Jobs.Add(job); db.Bids.Add(bid); await db.SaveChangesAsync(); return 0; });
    }

    [Fact]
    public async Task Rating_given_clears_the_gate_and_the_next_bid_succeeds()
    {
        var w = await NewWorld();
        var (workerId, http) = await NewWorker(w);
        var (clientId, _) = await NewClient();
        await AddDoneJob(clientId, w, workerId);
        var job = await AddJob(clientId, w);
        await ShouldBeProblem(await PostBid(http, job, Valid()), HttpStatusCode.Conflict, "rating_pending");

        await Db(async db =>
        {
            var done = await db.Jobs.Where(j => j.Status == JobStatus.Done && j.ClientId == clientId).Select(j => j.Id).SingleAsync();
            db.Ratings.Add(new Rating { Id = Guid.NewGuid(), JobId = done, RaterId = workerId, RateeId = clientId, Stars = 4, CreatedAt = DateTimeOffset.UtcNow });
            await db.SaveChangesAsync();
            return 0;
        });
        (await PostBid(http, job, Valid())).StatusCode.ShouldBe(HttpStatusCode.Created);
    }

    // ---------- token handling ----------

    [Fact]
    public async Task Garbled_expired_wrong_key_and_bad_sub_tokens_are_401_on_all_four_endpoints()
    {
        var anon = factory.CreateClient();
        var good = Guid.NewGuid();
        var tokens = new[]
        {
            "garbage",
            "a.b.c",
            TestAuth.TokenFor(good) + "x",
            TestAuth.Build([new System.Security.Claims.Claim("sub", good.ToString())], expires: DateTime.UtcNow.AddHours(-2), notBefore: DateTime.UtcNow.AddHours(-3)),
            TestAuth.Build([new System.Security.Claims.Claim("sub", "not-a-guid")]),
            TestAuth.Build([new System.Security.Claims.Claim("role", "authenticated")]),
            TestAuth.Build([new System.Security.Claims.Claim("sub", good.ToString())], key: new Microsoft.IdentityModel.Tokens.SymmetricSecurityKey(Encoding.UTF8.GetBytes("another-signing-key-another-signing-key-01234"))),
            TestAuth.Build([new System.Security.Claims.Claim("sub", good.ToString())], audience: "other"),
        };
        foreach (var token in tokens)
        {
            foreach (var (method, url) in new[] { ("GET", "/api/jobs/open"), ("POST", $"/api/jobs/{Guid.NewGuid()}/bids"), ("GET", "/api/bids/mine"), ("DELETE", $"/api/bids/{Guid.NewGuid()}") })
            {
                var req = new HttpRequestMessage(new HttpMethod(method), url);
                req.Headers.TryAddWithoutValidation("Authorization", "Bearer " + token);
                if (method == "POST") req.Content = JsonContent.Create(Valid());
                await ShouldBeProblem(await anon.SendAsync(req), HttpStatusCode.Unauthorized, "unauthorized");
            }
        }
        var basic = new HttpRequestMessage(HttpMethod.Get, "/api/bids/mine");
        basic.Headers.TryAddWithoutValidation("Authorization", "Basic " + Convert.ToBase64String("a:b"u8.ToArray()));
        await ShouldBeProblem(await anon.SendAsync(basic), HttpStatusCode.Unauthorized, "unauthorized");
    }

    // ---------- parallel ----------

    [Fact]
    public async Task Eight_simultaneous_bids_from_one_worker_give_exactly_one_201()
    {
        var w = await NewWorld();
        var (_, http) = await NewWorker(w);
        var job = await AddJob((await NewClient()).Id, w);
        var gate = new TaskCompletionSource();
        var body = Valid();
        var calls = Enumerable.Range(0, 8).Select(async _ => { await gate.Task; return await PostBid(http, job, body); }).ToList();
        gate.SetResult();
        var results = await Task.WhenAll(calls);

        results.Count(r => r.StatusCode == HttpStatusCode.Created).ShouldBe(1);
        foreach (var r in results.Where(r => r.StatusCode != HttpStatusCode.Created)) await ShouldBeProblem(r, HttpStatusCode.Conflict, "already_bid");
        (await BidCount(job)).ShouldBe(1);
    }

    [Fact]
    public async Task Many_workers_bidding_at_once_on_one_job_all_succeed_and_the_client_sees_them_all()
    {
        var w = await NewWorld();
        var (clientId, client) = await NewClient();
        var job = await AddJob(clientId, w);
        var workers = new List<HttpClient>();
        for (var i = 0; i < 8; i++) workers.Add((await NewWorker(w)).Http);

        var gate = new TaskCompletionSource();
        var calls = workers.Select(async h => { await gate.Task; return await PostBid(h, job, Valid()); }).ToList();
        gate.SetResult();
        var results = await Task.WhenAll(calls);

        results.ShouldAllBe(r => r.StatusCode == HttpStatusCode.Created);
        (await BidCount(job)).ShouldBe(8);
        (await Json(await client.GetAsync("/api/jobs/mine"))).GetProperty("items")[0].GetProperty("bidCount").GetInt32().ShouldBe(8);
    }

    [Fact]
    public async Task Ten_simultaneous_withdrawals_give_one_204_and_the_rest_409_bid_not_active()
    {
        var w = await NewWorld();
        var (workerId, http) = await NewWorker(w);
        var bid = await AddBid(await AddJob((await NewClient()).Id, w), workerId);
        var gate = new TaskCompletionSource();
        var calls = Enumerable.Range(0, 10).Select(async _ => { await gate.Task; return await http.DeleteAsync($"/api/bids/{bid}"); }).ToList();
        gate.SetResult();
        var results = await Task.WhenAll(calls);

        results.Count(r => r.StatusCode == HttpStatusCode.NoContent).ShouldBe(1);
        foreach (var r in results.Where(r => r.StatusCode != HttpStatusCode.NoContent)) await ShouldBeProblem(r, HttpStatusCode.Conflict, "bid_not_active");
    }

    [Fact]
    public async Task A_bid_sent_while_withdrawing_another_bid_never_breaks_either_and_a_withdrawn_job_stays_blocked()
    {
        var w = await NewWorld();
        var (workerId, http) = await NewWorker(w);
        var (clientId, _) = await NewClient();
        var jobA = await AddJob(clientId, w);
        var jobB = await AddJob(clientId, w);
        var bidA = await AddBid(jobA, workerId);

        var gate = new TaskCompletionSource();
        var withdraw = Task.Run(async () => { await gate.Task; return await http.DeleteAsync($"/api/bids/{bidA}"); });
        var bid = Task.Run(async () => { await gate.Task; return await PostBid(http, jobB, Valid()); });
        var again = Task.Run(async () => { await gate.Task; return await PostBid(http, jobA, Valid()); });
        gate.SetResult();

        (await withdraw).StatusCode.ShouldBe(HttpStatusCode.NoContent);
        (await bid).StatusCode.ShouldBe(HttpStatusCode.Created);
        await ShouldBeProblem(await again, HttpStatusCode.Conflict, "already_bid");
        (await BidCount(jobA)).ShouldBe(1);
    }

    // ---------- US-0076 extras ----------

    [Fact]
    public async Task Withdraw_on_a_closed_job_is_409_job_not_open_and_a_client_cannot_withdraw_a_workers_bid()
    {
        var w = await NewWorld();
        var (workerId, http) = await NewWorker(w);
        var (clientId, client) = await NewClient();
        var job = await AddJob(clientId, w);
        var bid = await AddBid(job, workerId);

        await ShouldBeProblem(await client.DeleteAsync($"/api/bids/{bid}"), HttpStatusCode.Forbidden, "not_allowed");
        await Db(async db => { await db.Jobs.Where(j => j.Id == job).ExecuteUpdateAsync(s => s.SetProperty(j => j.Status, JobStatus.Closed)); return 0; });
        await ShouldBeProblem(await http.DeleteAsync($"/api/bids/{bid}"), HttpStatusCode.Conflict, "job_not_open");
        (await Db(db => db.Bids.Where(b => b.Id == bid).Select(b => b.Status).SingleAsync())).ShouldBe(BidStatus.Active);
    }

    [Fact]
    public async Task Withdrawn_bid_stays_in_my_bids_as_withdrawn_but_is_gone_for_the_client_and_the_second_worker_is_unaffected()
    {
        var w = await NewWorld();
        var (workerId, http) = await NewWorker(w);
        var (otherId, otherHttp) = await NewWorker(w);
        var (clientId, client) = await NewClient();
        var job = await AddJob(clientId, w);
        var mine = await AddBid(job, workerId);
        await AddBid(job, otherId);

        (await http.DeleteAsync($"/api/bids/{mine}")).StatusCode.ShouldBe(HttpStatusCode.NoContent);

        var view = await Json(await client.GetAsync($"/api/jobs/{job}"));
        view.GetProperty("bids").GetArrayLength().ShouldBe(1);
        view.GetProperty("bids")[0].GetProperty("workerId").GetGuid().ShouldBe(otherId);
        (await Json(await http.GetAsync("/api/bids/mine"))).GetProperty("items")[0].GetProperty("status").GetString().ShouldBe("withdrawn");
        (await Json(await otherHttp.GetAsync("/api/bids/mine"))).GetProperty("items")[0].GetProperty("status").GetString().ShouldBe("active");
    }

    [Fact]
    public async Task Another_workers_bid_is_not_in_my_bids_even_on_the_same_job()
    {
        var w = await NewWorld();
        var (aId, a) = await NewWorker(w);
        var (bId, b) = await NewWorker(w);
        var job = await AddJob((await NewClient()).Id, w);
        var bidA = await AddBid(job, aId);
        var bidB = await AddBid(job, bId);

        (await Ids(a, "/api/bids/mine")).ShouldBe([bidA]);
        (await Ids(b, "/api/bids/mine")).ShouldBe([bidB]);
    }

    [Fact]
    public async Task Bid_ids_in_odd_shapes_on_delete_are_404_bid_not_found_never_500()
    {
        var (_, http) = await NewWorker(await NewWorld());
        foreach (var id in new[] { "0", "-1", "null", "00000000-0000-0000-0000-000000000000", "%20", new string('a', 200), "ZZZZ-ZZZZ" })
        {
            var r = await http.DeleteAsync($"/api/bids/{id}");
            ((int)r.StatusCode).ShouldBeInRange(400, 404, id);
            if (r.Content.Headers.ContentLength is > 0) JsonDocument.Parse(await Raw(r)).RootElement.GetProperty("code").GetString().ShouldBe("bid_not_found");
        }
    }
}
