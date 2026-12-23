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
/// QA (qa-api) adversarial checks for epic E06, on top of US_0077_to_0082_HireTests: hostile bodies, the answer equals the next
/// page load, exact worker key sets, photos for every kind of bidder, rejected bidders on every job status, revoked approval,
/// cross-job races with shared workers, and leaks through the lists. Own trade and neighborhood per test, fixed instants only.
/// </summary>
public class US_0077_to_0082_QaAdversarialTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    private static readonly DateTimeOffset Base = new(2030, 6, 1, 8, 0, 0, TimeSpan.Zero);

    private sealed record World(int Trade, int Hood);

    private sealed record Worker(Guid Id, HttpClient Http, string Phone);

    private sealed record Client(Guid Id, HttpClient Http, string Phone, string Name);

    private sealed record Scene(Client Client, World World, Guid Job, Worker Jelena, Guid JelenaBid, Worker Nikola, Guid NikolaBid);

    private async Task<T> Db<T>(Func<AppDbContext, Task<T>> work)
    {
        using var scope = factory.Services.CreateScope();
        return await work(scope.ServiceProvider.GetRequiredService<AppDbContext>());
    }

    private async Task<World> NewWorld() => await Db(async db =>
    {
        var municipality = await db.Areas.Where(a => a.Kind == AreaKind.Municipality).OrderBy(a => a.Id).FirstAsync();
        var hood = new Area { Name = "QHood " + Guid.NewGuid().ToString("N")[..8], Kind = AreaKind.Neighborhood, ParentId = municipality.Id };
        var trade = new Trade { Name = "QTrade " + Guid.NewGuid().ToString("N")[..8] };
        db.Areas.Add(hood);
        db.Trades.Add(trade);
        await db.SaveChangesAsync();
        return new World(trade.Id, hood.Id);
    });

    private static string NewPhone() => "+38161" + Random.Shared.NextInt64(1_000_000, 9_999_999);

    private async Task<Worker> NewWorker(World w, bool approved = true, string name = "Jelena Petrović")
    {
        var id = await factory.SeedUserAsync(role: UserRole.Worker);
        var phone = NewPhone();
        await Db(async db =>
        {
            await db.Users.Where(u => u.Id == id).ExecuteUpdateAsync(s => s.SetProperty(u => u.Phone, phone).SetProperty(u => u.Name, name));
            var profile = WorkerProfile.Create(id, "Bio");
            if (approved) profile.ApprovedAt = Base;
            db.WorkerProfiles.Add(profile);
            db.WorkerTrades.Add(new WorkerTrade { WorkerId = id, TradeId = w.Trade });
            db.WorkerAreas.Add(new WorkerArea { WorkerId = id, AreaId = w.Hood });
            await db.SaveChangesAsync();
            return 0;
        });
        return new Worker(id, factory.ClientFor(id), phone);
    }

    private async Task<Client> NewClient(string name = "Ana Marković")
    {
        var id = await factory.SeedUserAsync(role: UserRole.Client);
        var phone = NewPhone();
        await Db(db => db.Users.Where(u => u.Id == id).ExecuteUpdateAsync(s => s.SetProperty(u => u.Phone, phone).SetProperty(u => u.Name, name)));
        return new Client(id, factory.ClientFor(id), phone, name);
    }

    private async Task<Guid> AddJob(Guid clientId, World w)
    {
        var job = Job.Post(clientId, w.Trade, "Socket does not work", "The socket in the kitchen is dead.", w.Hood, "Bežanijska kosa", "24", "2", "3", "12",
            "QA secret note", null, Base);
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
        var bid = Bid.Create(new Job { Id = jobId }, workerId, Base.AddDays(1), Base.AddDays(1).AddHours(3), 1500, 2500, "Test note", Base);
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
        var jelena = await NewWorker(w, name: "Jelena Petrović");
        var nikola = await NewWorker(w, name: "Nikola Jovanović");
        return new Scene(ana, w, job, jelena, await AddBid(job, jelena.Id), nikola, await AddBid(job, nikola.Id));
    }

    private Task SetJobStatus(Guid jobId, JobStatus status) =>
        Db(db => db.Jobs.Where(j => j.Id == jobId).ExecuteUpdateAsync(s => s.SetProperty(j => j.Status, status)));

    private Task<BidStatus> StatusOf(Guid bidId) => Db(db => db.Bids.Where(b => b.Id == bidId).Select(b => b.Status).SingleAsync());

    private static Task<HttpResponseMessage> Hire(HttpClient http, Guid jobId, Guid bidId) => http.PostAsJsonAsync($"/api/jobs/{jobId}/hire", new { bidId });

    private static async Task<string> Raw(HttpResponseMessage r) => await r.Content.ReadAsStringAsync();

    private static bool HasKey(JsonElement e, string name)
    {
        if (e.ValueKind == JsonValueKind.Object)
            foreach (var p in e.EnumerateObject())
                if (p.Name == name || HasKey(p.Value, name)) return true;
        if (e.ValueKind == JsonValueKind.Array)
            foreach (var i in e.EnumerateArray())
                if (HasKey(i, name)) return true;
        return false;
    }

    private static readonly string[] Private = ["houseNumber", "entrance", "floor", "apartment", "addressNote", "client", "clientId", "clientName", "phone", "workerPhone"];

    private static void ShouldBeStreetOnly(string raw)
    {
        var root = JsonDocument.Parse(raw).RootElement;
        foreach (var k in Private) HasKey(root, k).ShouldBeFalse($"key {k} leaked: {raw}");
        raw.ShouldNotContain("QA secret note");
        raw.ShouldNotContain("+3816");
        raw.ShouldNotContain("Ana Marković");
    }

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

    private static object BidBody() => new
    {
        arrivalWindowStart = DateTimeOffset.UtcNow.AddHours(26), arrivalWindowEnd = DateTimeOffset.UtcNow.AddHours(28), diagnosticFee = 1000, hourlyRate = 2000,
    };

    // ---------- US-0077 / US-0078: body and answer ----------

    [Theory]
    [InlineData("{\"bidId\":\"__LONG__\"}")]
    [InlineData("{\"bidId\":\"abc\\u0000def\"}")]
    [InlineData("{\"bidId\":[\"a\"]}")]
    [InlineData("{\"bidId\":{\"x\":1}}")]
    [InlineData("{\"bidId\":1e400}")]
    [InlineData("{\"bidId\":\"{00000000-0000-0000-0000-000000000000}\"}")]
    [InlineData("null")]
    [InlineData("\"text\"")]
    [InlineData("{\"bidId\":")]
    public async Task Hire_with_hostile_bodies_is_a_400_validation_failed_never_a_500_and_changes_nothing(string body)
    {
        var s = await NewScene();
        body = body.Replace("__LONG__", new string('a', 200_000));

        var r = await s.Client.Http.PostAsync($"/api/jobs/{s.Job}/hire", new StringContent(body, Encoding.UTF8, "application/json"));

        var raw = await Raw(r);
        r.StatusCode.ShouldBe(HttpStatusCode.BadRequest, raw.Length > 400 ? raw[..400] : raw);
        JsonDocument.Parse(raw).RootElement.GetProperty("code").GetString().ShouldBe("validation_failed");
        (await StatusOf(s.JelenaBid)).ShouldBe(BidStatus.Active);
    }

    [Fact]
    public async Task Hire_without_a_json_content_type_is_refused_and_changes_nothing()
    {
        var s = await NewScene();

        var r = await s.Client.Http.PostAsync($"/api/jobs/{s.Job}/hire", new StringContent($"{{\"bidId\":\"{s.JelenaBid}\"}}", Encoding.UTF8, "text/plain"));

        ((int)r.StatusCode).ShouldBeInRange(400, 499);
        (await StatusOf(s.JelenaBid)).ShouldBe(BidStatus.Active);
    }

    [Fact]
    public async Task Hire_accepts_an_upper_case_guid_in_the_body_and_the_route()
    {
        var s = await NewScene();

        var r = await s.Client.Http.PostAsJsonAsync($"/api/jobs/{s.Job.ToString().ToUpperInvariant()}/hire", new { bidId = s.JelenaBid.ToString().ToUpperInvariant() });

        r.StatusCode.ShouldBe(HttpStatusCode.OK, await Raw(r));
    }

    [Fact]
    public async Task The_hire_answer_is_the_same_job_the_next_page_load_returns()
    {
        var s = await NewScene();

        var answer = await Raw(await Hire(s.Client.Http, s.Job, s.JelenaBid));
        var page = await Raw(await s.Client.Http.GetAsync($"/api/jobs/{s.Job}"));

        JsonSerializer.Serialize(JsonDocument.Parse(answer).RootElement).ShouldBe(JsonSerializer.Serialize(JsonDocument.Parse(page).RootElement));
    }

    [Fact]
    public async Task A_bid_of_a_blocked_worker_and_an_unknown_bid_cannot_be_told_apart_and_the_job_stays_open()
    {
        var s = await NewScene();
        await factory.SetBlockedAtAsync(s.Nikola.Id, Base);

        var blocked = await Hire(s.Client.Http, s.Job, s.NikolaBid);
        var unknown = await Hire(s.Client.Http, s.Job, Guid.NewGuid());

        blocked.StatusCode.ShouldBe(HttpStatusCode.NotFound);
        (await Raw(blocked)).ShouldBe(await Raw(unknown));
        (await StatusOf(s.JelenaBid)).ShouldBe(BidStatus.Active);
    }

    [Fact]
    public async Task Hire_never_touches_another_job_of_the_same_client_or_the_same_worker()
    {
        var s = await NewScene();
        var otherJob = await AddJob(s.Client.Id, s.World);
        var otherBid = await AddBid(otherJob, s.Jelena.Id);

        (await Hire(s.Client.Http, s.Job, s.JelenaBid)).StatusCode.ShouldBe(HttpStatusCode.OK);

        (await StatusOf(otherBid)).ShouldBe(BidStatus.Active);
        (await Db(db => db.Jobs.Where(j => j.Id == otherJob).Select(j => j.Status).SingleAsync())).ShouldBe(JobStatus.Open);
    }

    // ---------- US-0082: the phone for the client ----------

    [Theory]
    [InlineData(JobStatus.Assigned, true)]
    [InlineData(JobStatus.Done, true)]
    [InlineData(JobStatus.Closed, false)]
    [InlineData(JobStatus.Cancelled, false)]
    public async Task My_jobs_never_has_a_worker_phone_on_any_job_status(JobStatus status, bool phoneOnPage)
    {
        var s = await NewScene();
        (await Hire(s.Client.Http, s.Job, s.JelenaBid)).StatusCode.ShouldBe(HttpStatusCode.OK);
        await SetJobStatus(s.Job, status);

        var mine = await Raw(await s.Client.Http.GetAsync("/api/jobs/mine"));
        var page = await Raw(await s.Client.Http.GetAsync($"/api/jobs/{s.Job}"));

        mine.ShouldNotContain(s.Jelena.Phone);
        mine.ShouldNotContain(s.Nikola.Phone);
        HasKey(JsonDocument.Parse(mine).RootElement, "workerPhone").ShouldBeFalse();
        page.Contains(s.Jelena.Phone).ShouldBe(phoneOnPage);
        page.ShouldNotContain(s.Nikola.Phone);
    }

    // ---------- US-0080 / US-0081: worker view ----------

    [Fact]
    public async Task The_hired_workers_page_has_exactly_the_documented_keys_and_no_client_id()
    {
        var s = await NewScene();
        await Hire(s.Client.Http, s.Job, s.JelenaBid);

        var root = JsonDocument.Parse(await Raw(await s.Jelena.Http.GetAsync($"/api/jobs/{s.Job}"))).RootElement;

        root.EnumerateObject().Select(p => p.Name).Order().ToList().ShouldBe(
            ["addressNote", "apartment", "area", "client", "createdAt", "description", "entrance", "floor", "houseNumber", "id", "myBid", "number", "photoCount", "photos", "status", "street", "title", "trade"]);
        root.GetProperty("client").EnumerateObject().Select(p => p.Name).Order().ToList().ShouldBe(["name", "phone"]);
        HasKey(root, "clientId").ShouldBeFalse();
        HasKey(root.GetProperty("myBid"), "workerPhone").ShouldBeFalse();
    }

    [Theory]
    [InlineData(JobStatus.Assigned)]
    [InlineData(JobStatus.Done)]
    [InlineData(JobStatus.Closed)]
    [InlineData(JobStatus.Cancelled)]
    public async Task A_rejected_bidder_never_sees_more_than_the_street_on_any_job_status(JobStatus status)
    {
        var s = await NewScene();
        await Hire(s.Client.Http, s.Job, s.JelenaBid);
        await SetJobStatus(s.Job, status);

        var raw = await Raw(await s.Nikola.Http.GetAsync($"/api/jobs/{s.Job}"));

        ShouldBeStreetOnly(raw);
        JsonDocument.Parse(raw).RootElement.GetProperty("myBid").GetProperty("status").GetString().ShouldBe("rejected");
    }

    [Fact]
    public async Task Photos_are_signed_for_the_hired_a_rejected_a_withdrawn_and_a_matched_worker()
    {
        var s = await NewScene();
        var withdrawn = await NewWorker(s.World);
        await AddBid(s.Job, withdrawn.Id, BidStatus.Withdrawn);
        var matched = await NewWorker(s.World);
        await Db(async db =>
        {
            db.JobPhotos.Add(new JobPhoto { Id = Guid.NewGuid(), JobId = s.Job, StoragePath = $"jobs/{s.Job}/a.jpg" });
            await db.SaveChangesAsync();
            return 0;
        });
        var before = await Raw(await matched.Http.GetAsync($"/api/jobs/{s.Job}"));
        JsonDocument.Parse(before).RootElement.GetProperty("photos").GetArrayLength().ShouldBe(1);
        await Hire(s.Client.Http, s.Job, s.JelenaBid);

        foreach (var w in new[] { s.Jelena, s.Nikola, withdrawn })
        {
            var photos = JsonDocument.Parse(await Raw(await w.Http.GetAsync($"/api/jobs/{s.Job}"))).RootElement.GetProperty("photos").EnumerateArray().ToList();
            photos.Count.ShouldBe(1);
            photos[0].GetProperty("url").GetString().ShouldNotBeNullOrEmpty();
        }
    }

    [Fact]
    public async Task A_hired_worker_whose_approval_was_revoked_or_coverage_removed_still_opens_the_job_they_were_hired_for()
    {
        var s = await NewScene();
        await Hire(s.Client.Http, s.Job, s.JelenaBid);
        await Db(async db =>
        {
            await db.WorkerProfiles.Where(p => p.UserId == s.Jelena.Id).ExecuteUpdateAsync(u => u.SetProperty(p => p.ApprovedAt, (DateTimeOffset?)null));
            await db.WorkerAreas.Where(a => a.WorkerId == s.Jelena.Id).ExecuteDeleteAsync();
            return 0;
        });

        var r = await s.Jelena.Http.GetAsync($"/api/jobs/{s.Job}");

        var raw = await Raw(r);
        r.StatusCode.ShouldBe(HttpStatusCode.OK, raw);
        JsonDocument.Parse(raw).RootElement.GetProperty("houseNumber").GetString().ShouldBe("24");
    }

    [Fact]
    public async Task A_pending_worker_without_a_bid_gets_403_but_a_wrong_role_or_unknown_job_is_not_masked_as_403()
    {
        var s = await NewScene();
        var pending = await NewWorker(s.World, approved: false);

        (await pending.Http.GetAsync($"/api/jobs/{s.Job}")).StatusCode.ShouldBe(HttpStatusCode.Forbidden);
        (await pending.Http.GetAsync($"/api/jobs/{Guid.NewGuid()}")).StatusCode.ShouldBe(HttpStatusCode.NotFound);
    }

    [Fact]
    public async Task Open_jobs_and_my_bids_never_leak_for_any_job_status_even_for_the_hired_worker()
    {
        var s = await NewScene();
        var marko = await NewWorker(s.World);
        foreach (var status in new[] { JobStatus.Open, JobStatus.Assigned, JobStatus.Done, JobStatus.Closed, JobStatus.Cancelled })
        {
            if (status == JobStatus.Assigned) await Hire(s.Client.Http, s.Job, s.JelenaBid);
            else if (status != JobStatus.Open) await SetJobStatus(s.Job, status);

            ShouldBeStreetOnly(await Raw(await s.Jelena.Http.GetAsync("/api/bids/mine")));
            ShouldBeStreetOnly(await Raw(await s.Nikola.Http.GetAsync("/api/bids/mine")));
            ShouldBeStreetOnly(await Raw(await marko.Http.GetAsync("/api/jobs/open")));
        }
    }

    // ---------- US-0079: more races ----------

    [Fact]
    public async Task One_client_hiring_many_jobs_with_shared_workers_while_they_bid_and_withdraw_never_gives_a_500_or_a_stuck_active_bid()
    {
        for (var round = 0; round < 5; round++)
        {
            var w = await NewWorld();
            var ana = await NewClient();
            var jelena = await NewWorker(w);
            var nikola = await NewWorker(w);
            var jobs = new List<(Guid Job, Guid JelenaBid, Guid NikolaBid)>();
            for (var i = 0; i < 4; i++)
            {
                var job = await AddJob(ana.Id, w);
                jobs.Add((job, await AddBid(job, jelena.Id), await AddBid(job, nikola.Id)));
            }
            var fresh = await AddJob(ana.Id, w);

            var calls = new List<Func<Task<HttpResponseMessage>>>();
            foreach (var j in jobs)
            {
                calls.Add(() => Hire(ana.Http, j.Job, j.JelenaBid));
                calls.Add(() => Hire(ana.Http, j.Job, j.NikolaBid));
                calls.Add(() => nikola.Http.DeleteAsync($"/api/bids/{j.NikolaBid}"));
                calls.Add(() => jelena.Http.DeleteAsync($"/api/bids/{j.JelenaBid}"));
            }
            calls.Add(() => jelena.Http.PostAsJsonAsync($"/api/jobs/{fresh}/bids", BidBody()));
            calls.Add(() => nikola.Http.PostAsJsonAsync($"/api/jobs/{fresh}/bids", BidBody()));
            var answers = await Together(calls.ToArray());

            foreach (var a in answers)
            {
                var raw = await Raw(a);
                ((int)a.StatusCode).ShouldBeLessThan(500, raw);
                if (a.StatusCode == HttpStatusCode.Conflict)
                    JsonDocument.Parse(raw).RootElement.GetProperty("code").GetString().ShouldBeOneOf("job_not_open", "bid_not_active");
            }
            foreach (var j in jobs)
            {
                var (job, bids) = await Db(async db => (await db.Jobs.AsNoTracking().SingleAsync(x => x.Id == j.Job), await db.Bids.AsNoTracking().Where(b => b.JobId == j.Job).ToListAsync()));
                if (job.Status == JobStatus.Assigned)
                {
                    bids.ShouldNotContain(b => b.Status == BidStatus.Active);
                    var accepted = bids.Where(b => b.Status == BidStatus.Accepted).ToList();
                    accepted.Count.ShouldBe(1);
                    job.AcceptedBidId.ShouldBe(accepted[0].Id);
                }
                else
                {
                    job.Status.ShouldBe(JobStatus.Open);
                    bids.ShouldNotContain(b => b.Status == BidStatus.Accepted || b.Status == BidStatus.Rejected);
                    job.AcceptedBidId.ShouldBeNull();
                }
            }
        }
    }

    [Fact]
    public async Task Many_concurrent_hires_of_the_same_job_by_double_taps_all_end_in_one_200_and_conflicts()
    {
        for (var i = 0; i < 5; i++)
        {
            var s = await NewScene();

            var answers = await Together(Enumerable.Range(0, 8).Select(n =>
                (Func<Task<HttpResponseMessage>>)(() => Hire(s.Client.Http, s.Job, n % 2 == 0 ? s.JelenaBid : s.NikolaBid))).ToArray());

            answers.Count(a => a.StatusCode == HttpStatusCode.OK).ShouldBe(1);
            foreach (var a in answers.Where(a => a.StatusCode != HttpStatusCode.OK))
            {
                a.StatusCode.ShouldBe(HttpStatusCode.Conflict, await Raw(a));
                JsonDocument.Parse(await Raw(a)).RootElement.GetProperty("code").GetString().ShouldBe("job_not_open");
            }
        }
    }

    [Fact]
    public async Task A_second_hire_after_a_withdraw_wins_picks_the_other_bid_and_the_withdrawn_one_stays_withdrawn()
    {
        var s = await NewScene();
        (await s.Jelena.Http.DeleteAsync($"/api/bids/{s.JelenaBid}")).StatusCode.ShouldBe(HttpStatusCode.NoContent);

        (await Hire(s.Client.Http, s.Job, s.JelenaBid)).StatusCode.ShouldBe(HttpStatusCode.Conflict);
        (await Hire(s.Client.Http, s.Job, s.NikolaBid)).StatusCode.ShouldBe(HttpStatusCode.OK);

        (await StatusOf(s.JelenaBid)).ShouldBe(BidStatus.Withdrawn);
        (await StatusOf(s.NikolaBid)).ShouldBe(BidStatus.Accepted);
    }
}
