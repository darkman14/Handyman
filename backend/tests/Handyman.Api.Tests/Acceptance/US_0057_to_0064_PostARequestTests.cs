using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Handyman.Api.Data;
using Handyman.Api.Domain.Entities;
using Handyman.Api.Features.Jobs;
using Handyman.Api.Tests.Infrastructure;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Shouldly;

namespace Handyman.Api.Tests.Acceptance;

/// <summary>
/// US-0057 to US-0064 (epic E04): POST /api/jobs, GET /api/jobs/mine, GET /api/jobs/{id} and the photo endpoints,
/// through HTTP against a real Postgres and a fake blob storage.
/// </summary>
public class US_0057_to_0064_PostARequestTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    private sealed record Ref(int Trade, int Trade2, int Hood, int Hood2, int Municipality, int City);

    private Ref? _ref;

    private async Task<Ref> RefAsync()
    {
        if (_ref is not null) return _ref;
        return _ref = await Db(async db =>
        {
            var trades = await db.Trades.OrderBy(t => t.Id).Select(t => t.Id).Take(2).ToListAsync();
            var hoods = await db.Areas.Where(a => a.Kind == AreaKind.Neighborhood).OrderBy(a => a.Id).Take(2).ToListAsync();
            var city = await db.Areas.Where(a => a.Kind == AreaKind.City).Select(a => a.Id).FirstAsync();
            return new Ref(trades[0], trades[1], hoods[0].Id, hoods[1].Id, hoods[0].ParentId!.Value, city);
        });
    }

    // ---------- helpers ----------

    private async Task<T> Db<T>(Func<AppDbContext, Task<T>> work)
    {
        using var scope = factory.Services.CreateScope();
        return await work(scope.ServiceProvider.GetRequiredService<AppDbContext>());
    }

    private async Task<(Guid Id, HttpClient Http)> NewClient(int? homeArea = null, string name = "Test Client")
    {
        var id = await factory.SeedUserAsync(role: UserRole.Client);
        await Db(db => db.Users.Where(u => u.Id == id)
            .ExecuteUpdateAsync(s => s.SetProperty(u => u.HomeAreaId, homeArea).SetProperty(u => u.Name, name)));
        return (id, factory.ClientFor(id));
    }

    private async Task<Guid> NewWorker(string name = "Test Worker", int ratingSum = 0, int ratingCount = 0)
    {
        var id = await factory.SeedUserAsync(role: UserRole.Worker);
        await Db(db => db.Users.Where(u => u.Id == id).ExecuteUpdateAsync(s =>
            s.SetProperty(u => u.Name, name).SetProperty(u => u.RatingSum, ratingSum).SetProperty(u => u.RatingCount, ratingCount)));
        return id;
    }

    private async Task<Guid> AddJob(Guid clientId, JobStatus status = JobStatus.Open, DateTimeOffset? createdAt = null, string title = "Leaking tap under the sink")
    {
        var r = await RefAsync();
        var job = Job.Post(clientId, r.Trade, title, "The tap leaks all day long.", r.Hood, "Njegoševa", "24", "2", "3", "12",
            "Ring the bell", null, createdAt ?? DateTimeOffset.UtcNow);
        var bid = status is JobStatus.Assigned or JobStatus.Done or JobStatus.Closed ? NewBidFor(job, await NewWorker()) : null;
        if (status == JobStatus.Cancelled) job.Cancel(job.ClientId);
        if (bid is not null)
        {
            job.Hire(bid, [bid]);
            if (status != JobStatus.Assigned) job.Finish(DateTimeOffset.UtcNow);
            if (status == JobStatus.Closed)
                typeof(Job).GetProperty(nameof(Job.Status))!.SetValue(job, JobStatus.Closed);
        }
        await Db(async db =>
        {
            db.Jobs.Add(job);
            if (bid is not null) db.Bids.Add(bid);
            await db.SaveChangesAsync();
            return 0;
        });
        return job.Id;
    }

    private static Bid NewBidFor(Job job, Guid workerId, DateTimeOffset? createdAt = null) => new()
    {
        Id = Guid.NewGuid(),
        JobId = job.Id,
        WorkerId = workerId,
        ArrivalWindowStart = DateTimeOffset.UtcNow.AddDays(1),
        ArrivalWindowEnd = DateTimeOffset.UtcNow.AddDays(1).AddHours(3),
        DiagnosticFee = 1500,
        HourlyRate = 2500,
        Note = "I can come tomorrow.",
        CreatedAt = createdAt ?? DateTimeOffset.UtcNow,
    };

    private async Task<Guid> AddBid(Guid jobId, Guid workerId, BidStatus status = BidStatus.Active, DateTimeOffset? createdAt = null)
    {
        var bid = NewBidFor(new Job { Id = jobId }, workerId, createdAt);
        await Db(async db =>
        {
            db.Bids.Add(bid);
            await db.SaveChangesAsync();
            await db.Bids.Where(b => b.Id == bid.Id).ExecuteUpdateAsync(s => s.SetProperty(b => b.Status, status));
            return 0;
        });
        return bid.Id;
    }

    private async Task AddRating(Guid jobId, Guid raterId, Guid rateeId) => await Db(async db =>
    {
        db.Ratings.Add(new Rating { Id = Guid.NewGuid(), JobId = jobId, RaterId = raterId, RateeId = rateeId, Stars = 5, CreatedAt = DateTimeOffset.UtcNow });
        await db.SaveChangesAsync();
        return 0;
    });

    private async Task<int> JobCount(Guid clientId) => await Db(db => db.Jobs.CountAsync(j => j.ClientId == clientId));

    private async Task<int?> HomeArea(Guid userId) => await Db(db => db.Users.Where(u => u.Id == userId).Select(u => u.HomeAreaId).SingleAsync());

    private async Task<int> InsertStore(string code) => await Db(async db =>
    {
        var r = await RefAsync();
        var store = new Store { Name = "Store " + code, AreaId = r.Hood, ReferralCode = code };
        db.Stores.Add(store);
        await db.SaveChangesAsync();
        return store.Id;
    });

    private static string NewCode() => "T" + Guid.NewGuid().ToString("N")[..12].ToUpperInvariant();

    private async Task<int?> StoreOf(Guid jobId) => await Db(db => db.Jobs.Where(j => j.Id == jobId).Select(j => j.StoreId).SingleAsync());

    private async Task<Dictionary<string, object?>> ValidBody(params (string Key, object? Value)[] overrides)
    {
        var r = await RefAsync();
        var body = new Dictionary<string, object?>
        {
            ["tradeId"] = r.Trade,
            ["title"] = "Dishwasher does not drain",
            ["description"] = "It stops mid-cycle and leaves water.",
            ["areaId"] = r.Hood,
            ["street"] = "Maksima Gorkog",
            ["houseNumber"] = "17",
        };
        foreach (var (key, value) in overrides) body[key] = value;
        return body;
    }

    private async Task<HttpResponseMessage> Post(HttpClient http, params (string Key, object? Value)[] overrides) =>
        await http.PostAsJsonAsync("/api/jobs", await ValidBody(overrides));

    private static async Task<JsonElement> Json(HttpResponseMessage r) =>
        JsonDocument.Parse(await r.Content.ReadAsStringAsync()).RootElement.Clone();

    private static async Task<string> Code(HttpResponseMessage r) => (await Json(r)).GetProperty("code").GetString()!;

    private static async Task<string[]> ErrorFields(HttpResponseMessage r)
    {
        r.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        var body = await Json(r);
        body.GetProperty("code").GetString().ShouldBe("validation_failed");
        return body.GetProperty("errors").EnumerateObject().Select(p => p.Name).OrderBy(x => x).ToArray();
    }

    private static async Task ShouldBeProblem(HttpResponseMessage r, HttpStatusCode status, string code)
    {
        r.StatusCode.ShouldBe(status);
        (await Code(r)).ShouldBe(code);
    }

    // ---------- US-0059: who may call ----------

    public static TheoryData<string, string, string?> Endpoints => new()
    {
        { "POST", "/api/jobs", "valid" },
        { "POST", "/api/jobs", "invalid" },
        { "GET", "/api/jobs/mine", null },
        { "GET", "/api/jobs/{id}", null },
        { "POST", "/api/jobs/{id}/photos/upload-url", "photo" },
        { "POST", "/api/jobs/{id}/photos", "confirm" },
    };

    private async Task<HttpResponseMessage> Call(HttpClient http, string method, string url, string? body, Guid jobId)
    {
        url = url.Replace("{id}", jobId.ToString());
        object? content = body switch
        {
            "valid" => await ValidBody(),
            "invalid" => new { title = "x" },
            "photo" => new { contentType = "image/jpeg", sizeBytes = 1000 },
            "confirm" => new { path = $"jobs/{jobId}/{Guid.NewGuid():N}.jpg" },
            _ => null,
        };
        return method == "GET" ? await http.GetAsync(url) : await http.PostAsJsonAsync(url, content);
    }

    [Theory]
    [MemberData(nameof(Endpoints))]
    public async Task Caller_without_a_profile_gets_404_profile_missing_even_with_an_invalid_body(string method, string url, string? body)
    {
        var http = factory.ClientFor(Guid.NewGuid());

        await ShouldBeProblem(await Call(http, method, url, body, Guid.NewGuid()), HttpStatusCode.NotFound, "profile_missing");
    }

    [Theory]
    [MemberData(nameof(Endpoints))]
    public async Task Worker_and_admin_get_403_not_allowed_and_no_job_is_created(string method, string url, string? body)
    {
        foreach (var role in new[] { UserRole.Worker, UserRole.Admin })
        {
            var (id, http) = await factory.SignedInUserAsync(role);
            var before = await Db(db => db.Jobs.CountAsync());

            // E06 Q6: a worker may open a job, so GET /api/jobs/{id} for an unknown job is 404 job_not_found for a worker (admin stays 403).
            if (method == "GET" && url.StartsWith("/api/jobs/{") && role == UserRole.Worker)
                await ShouldBeProblem(await Call(http, method, url, body, Guid.NewGuid()), HttpStatusCode.NotFound, "job_not_found");
            else
                await ShouldBeProblem(await Call(http, method, url, body, Guid.NewGuid()), HttpStatusCode.Forbidden, "not_allowed");

            (await Db(db => db.Jobs.CountAsync())).ShouldBe(before);
            (await JobCount(id)).ShouldBe(0);
        }
    }

    [Theory]
    [MemberData(nameof(Endpoints))]
    public async Task Blocked_user_gets_403_user_blocked_whatever_the_role(string method, string url, string? body)
    {
        foreach (var role in new[] { UserRole.Client, UserRole.Worker })
        {
            var (id, http) = await factory.SignedInUserAsync(role, blockedAt: DateTimeOffset.UtcNow);

            await ShouldBeProblem(await Call(http, method, url, body, Guid.NewGuid()), HttpStatusCode.Forbidden, "user_blocked");

            (await JobCount(id)).ShouldBe(0);
        }
    }

    [Theory]
    [MemberData(nameof(Endpoints))]
    public async Task Missing_or_invalid_token_gets_401_unauthorized(string method, string url, string? body)
    {
        var anonymous = factory.CreateClient();
        await ShouldBeProblem(await Call(anonymous, method, url, body, Guid.NewGuid()), HttpStatusCode.Unauthorized, "unauthorized");

        var badSub = factory.CreateClient();
        badSub.DefaultRequestHeaders.Authorization = new("Bearer",
            TestAuth.Build([new System.Security.Claims.Claim("sub", "not-a-guid"), new System.Security.Claims.Claim("role", "authenticated")]));
        await ShouldBeProblem(await Call(badSub, method, url, body, Guid.NewGuid()), HttpStatusCode.Unauthorized, "unauthorized");
    }

    // ---------- US-0058: post a request ----------

    [Fact]
    public async Task Post_creates_an_open_job_with_every_field_trimmed_and_returns_it_with_the_full_address()
    {
        var r = await RefAsync();
        var (clientId, http) = await NewClient(r.Hood);

        var response = await Post(http, ("title", "  Dishwasher does not drain "), ("entrance", " B "), ("floor", "4"), ("apartment", "15"),
            ("addressNote", "  Intercom broken, call on arrival  "));

        response.StatusCode.ShouldBe(HttpStatusCode.Created);
        var job = await Json(response);
        job.GetProperty("status").GetString().ShouldBe("open");
        job.GetProperty("number").GetInt32().ShouldBeGreaterThan(0);
        job.GetProperty("title").GetString().ShouldBe("Dishwasher does not drain");
        job.GetProperty("entrance").GetString().ShouldBe("B");
        job.GetProperty("addressNote").GetString().ShouldBe("Intercom broken, call on arrival");
        job.GetProperty("area").GetProperty("id").GetInt32().ShouldBe(r.Hood);
        job.GetProperty("area").GetProperty("parentId").GetInt32().ShouldBe(r.Municipality);
        job.GetProperty("trade").GetProperty("id").GetInt32().ShouldBe(r.Trade);
        job.GetProperty("bidCount").GetInt32().ShouldBe(0);

        var list = await Json(await http.GetAsync("/api/jobs/mine"));
        var first = list.GetProperty("items")[0];
        first.GetProperty("id").GetGuid().ShouldBe(job.GetProperty("id").GetGuid());
        first.GetProperty("floor").GetString().ShouldBe("4");
        first.GetProperty("apartment").GetString().ShouldBe("15");
        first.GetProperty("houseNumber").GetString().ShouldBe("17");
        (await JobCount(clientId)).ShouldBe(1);
    }

    [Fact]
    public async Task Optional_address_fields_left_empty_or_blank_come_back_as_null()
    {
        var (_, http) = await NewClient();

        var job = await Json(await Post(http, ("entrance", ""), ("floor", "   "), ("addressNote", null)));

        foreach (var field in new[] { "entrance", "floor", "apartment", "addressNote" })
            job.GetProperty(field).ValueKind.ShouldBe(JsonValueKind.Null, field);
    }

    [Fact]
    public async Task Job_numbers_increase_with_each_post()
    {
        var (_, http) = await NewClient();

        var first = (await Json(await Post(http))).GetProperty("number").GetInt32();
        var second = (await Json(await Post(http))).GetProperty("number").GetInt32();

        second.ShouldBeGreaterThan(first);
    }

    [Fact]
    public async Task Serbian_letters_and_house_number_formats_round_trip()
    {
        var (_, http) = await NewClient();

        var job = await Json(await Post(http, ("street", "Đure Đakovića"), ("houseNumber", "17/3"), ("addressNote", "Njegoševa, spratnost: četvrti\nzvono ne radi")));

        job.GetProperty("street").GetString().ShouldBe("Đure Đakovića");
        job.GetProperty("houseNumber").GetString().ShouldBe("17/3");
        job.GetProperty("addressNote").GetString().ShouldContain("četvrti");
    }

    [Fact]
    public async Task Body_fields_for_client_status_number_store_and_home_area_are_ignored()
    {
        var r = await RefAsync();
        var (clientId, http) = await NewClient();
        var other = Guid.NewGuid();

        var response = await Post(http, ("clientId", other), ("status", "Done"), ("number", 99999), ("storeId", 1), ("homeAreaId", r.Hood2));

        response.StatusCode.ShouldBe(HttpStatusCode.Created);
        var job = await Json(response);
        job.GetProperty("status").GetString().ShouldBe("open");
        job.GetProperty("number").GetInt32().ShouldNotBe(99999);
        (await JobCount(clientId)).ShouldBe(1);
        (await JobCount(other)).ShouldBe(0);
        (await StoreOf(job.GetProperty("id").GetGuid())).ShouldBeNull();
        (await HomeArea(clientId)).ShouldBe(r.Hood);
    }

    [Fact]
    public async Task Missing_or_blank_neighborhood_street_and_house_number_are_400_naming_each_field_and_nothing_is_created()
    {
        var (clientId, http) = await NewClient();

        var fields = await ErrorFields(await Post(http, ("areaId", 0), ("street", "   "), ("houseNumber", "")));

        fields.ShouldBe(["areaId", "houseNumber", "street"]);
        (await JobCount(clientId)).ShouldBe(0);
    }

    [Fact]
    public async Task Empty_body_object_is_400_naming_every_required_field()
    {
        var (clientId, http) = await NewClient();

        var fields = await ErrorFields(await http.PostAsJsonAsync("/api/jobs", new { }));

        fields.ShouldBe(["areaId", "description", "houseNumber", "street", "title", "tradeId"]);
        (await JobCount(clientId)).ShouldBe(0);
    }

    [Fact]
    public async Task Municipality_city_unknown_and_negative_areas_are_refused_and_so_are_unknown_trades()
    {
        var r = await RefAsync();
        var (clientId, http) = await NewClient();

        foreach (var area in new[] { r.Municipality, r.City, 0, -1, 999_999 })
            (await ErrorFields(await Post(http, ("areaId", area)))).ShouldBe(["areaId"]);
        foreach (var trade in new[] { 0, 999, -3 })
            (await ErrorFields(await Post(http, ("tradeId", trade)))).ShouldBe(["tradeId"]);

        (await JobCount(clientId)).ShouldBe(0);
        (await HomeArea(clientId)).ShouldBeNull();
    }

    [Theory]
    [InlineData("title", 3, 100)]
    [InlineData("description", 10, 2000)]
    [InlineData("street", 2, 100)]
    [InlineData("houseNumber", 1, 10)]
    public async Task Required_text_fields_accept_their_limits_and_refuse_one_below_or_above_after_trimming(string field, int min, int max)
    {
        var (_, http) = await NewClient();

        (await Post(http, (field, " " + new string('a', min) + " "))).StatusCode.ShouldBe(HttpStatusCode.Created);
        (await Post(http, (field, new string('Č', max)))).StatusCode.ShouldBe(HttpStatusCode.Created);
        if (min > 1)
            (await ErrorFields(await Post(http, (field, new string('a', min - 1))))).ShouldBe([field]);
        (await ErrorFields(await Post(http, (field, " " + new string('a', max + 1) + " ")))).ShouldBe([field]);
    }

    [Theory]
    [InlineData("entrance", 10)]
    [InlineData("floor", 10)]
    [InlineData("apartment", 10)]
    [InlineData("addressNote", 500)]
    public async Task Optional_text_fields_accept_their_limit_and_refuse_one_above(string field, int max)
    {
        var (_, http) = await NewClient();

        (await Post(http, (field, new string('b', max)))).StatusCode.ShouldBe(HttpStatusCode.Created);
        (await ErrorFields(await Post(http, (field, new string('b', max + 1))))).ShouldBe([field]);
    }

    [Theory]
    [InlineData("title", "Bad\0title")]
    [InlineData("title", "Zero​width")]
    [InlineData("street", "Bad\0street")]
    [InlineData("street", "Zero​width street")]
    [InlineData("houseNumber", "1\u0007")]
    [InlineData("description", "Bad \0 description text")]
    [InlineData("addressNote", "note \0 here")]
    public async Task Control_and_zero_width_characters_are_400_never_500(string field, string value)
    {
        var (clientId, http) = await NewClient();

        (await ErrorFields(await Post(http, (field, value)))).ShouldBe([field]);
        (await JobCount(clientId)).ShouldBe(0);
    }

    [Fact]
    public async Task First_successful_post_sets_the_home_neighborhood_and_later_posts_never_overwrite_it()
    {
        var r = await RefAsync();
        var (clientId, http) = await NewClient(homeArea: null);

        (await Post(http, ("areaId", r.Hood2))).StatusCode.ShouldBe(HttpStatusCode.Created);
        (await HomeArea(clientId)).ShouldBe(r.Hood2);
        (await Post(http, ("areaId", r.Hood))).StatusCode.ShouldBe(HttpStatusCode.Created);

        (await HomeArea(clientId)).ShouldBe(r.Hood2);
        var me = await Json(await http.GetAsync("/api/me"));
        me.GetProperty("homeArea").GetProperty("id").GetInt32().ShouldBe(r.Hood2);
    }

    [Fact]
    public async Task A_client_with_a_home_neighborhood_posting_elsewhere_keeps_the_home_neighborhood()
    {
        var r = await RefAsync();
        var (clientId, http) = await NewClient(r.Hood);

        (await Post(http, ("areaId", r.Hood2))).StatusCode.ShouldBe(HttpStatusCode.Created);

        (await HomeArea(clientId)).ShouldBe(r.Hood);
    }

    [Fact]
    public async Task A_failed_post_never_sets_the_home_neighborhood()
    {
        var r = await RefAsync();
        var (clientId, http) = await NewClient(homeArea: null);

        (await Post(http, ("areaId", r.Hood2), ("street", ""))).StatusCode.ShouldBe(HttpStatusCode.BadRequest);

        (await HomeArea(clientId)).ShouldBeNull();
    }

    [Fact]
    public async Task Two_first_posts_in_parallel_create_two_jobs_and_the_home_neighborhood_ends_up_as_one_of_them()
    {
        var r = await RefAsync();
        var (clientId, http) = await NewClient(homeArea: null);

        var responses = await Task.WhenAll(Post(http, ("areaId", r.Hood)), Post(http, ("areaId", r.Hood2)));

        responses.ShouldAllBe(x => x.StatusCode == HttpStatusCode.Created);
        (await JobCount(clientId)).ShouldBe(2);
        (new[] { r.Hood, r.Hood2 }).ShouldContain((await HomeArea(clientId))!.Value);
    }

    [Fact]
    public async Task Wrongly_typed_field_is_400_naming_it_but_a_client_owing_a_rating_still_gets_409()
    {
        var (clientId, http) = await NewClient(homeArea: null);
        var body = await ValidBody(("tradeId", "abc"), ("areaId", 1.5));

        var bad = await http.PostAsJsonAsync("/api/jobs", body);
        (await ErrorFields(bad)).ShouldBe(["areaId", "tradeId"]);

        await AddJob(clientId, JobStatus.Done);
        await ShouldBeProblem(await http.PostAsJsonAsync("/api/jobs", body), HttpStatusCode.Conflict, "rating_pending");
    }

    // ---------- US-0060: rating gate ----------

    [Fact]
    public async Task Client_with_an_unrated_done_job_gets_409_rating_pending_even_with_an_invalid_body()
    {
        var r = await RefAsync();
        var (clientId, http) = await NewClient(homeArea: null);
        await AddJob(clientId, JobStatus.Done);

        await ShouldBeProblem(await Post(http), HttpStatusCode.Conflict, "rating_pending");
        await ShouldBeProblem(await Post(http, ("houseNumber", ""), ("areaId", r.Hood2)), HttpStatusCode.Conflict, "rating_pending");

        (await JobCount(clientId)).ShouldBe(1);
        (await HomeArea(clientId)).ShouldBeNull();
    }

    [Fact]
    public async Task Client_whose_done_job_already_has_their_own_rating_can_post()
    {
        var (clientId, http) = await NewClient();
        var jobId = await AddJob(clientId, JobStatus.Done);
        var worker = await Db(db => db.Bids.Where(b => b.JobId == jobId).Select(b => b.WorkerId).SingleAsync());
        await AddRating(jobId, raterId: clientId, rateeId: worker);

        (await Post(http)).StatusCode.ShouldBe(HttpStatusCode.Created);
    }

    [Theory]
    [InlineData(JobStatus.Open)]
    [InlineData(JobStatus.Assigned)]
    [InlineData(JobStatus.Closed)]
    [InlineData(JobStatus.Cancelled)]
    public async Task Jobs_that_are_not_done_never_gate_posting(JobStatus status)
    {
        var (clientId, http) = await NewClient();
        await AddJob(clientId, status);

        (await Post(http)).StatusCode.ShouldBe(HttpStatusCode.Created);
    }

    [Fact]
    public async Task Only_the_other_sides_rating_does_not_lift_the_gate_and_one_rated_one_unrated_done_job_still_gates()
    {
        var (clientId, http) = await NewClient();
        var rated = await AddJob(clientId, JobStatus.Done);
        var unrated = await AddJob(clientId, JobStatus.Done);
        var workerOfRated = await Db(db => db.Bids.Where(b => b.JobId == rated).Select(b => b.WorkerId).SingleAsync());
        var workerOfUnrated = await Db(db => db.Bids.Where(b => b.JobId == unrated).Select(b => b.WorkerId).SingleAsync());
        await AddRating(rated, clientId, workerOfRated);
        await AddRating(unrated, workerOfUnrated, clientId); // the worker rated the client, the client did not rate

        await ShouldBeProblem(await Post(http), HttpStatusCode.Conflict, "rating_pending");
    }

    // ---------- US-0061: store code ----------

    [Theory]
    [InlineData("{code}")]
    [InlineData("{lower}")]
    [InlineData("  {code} ")]
    public async Task First_post_with_a_known_store_code_links_the_store_ignoring_case_and_surrounding_spaces(string template)
    {
        var code = NewCode();
        var storeId = await InsertStore(code);
        var (_, http) = await NewClient();

        var response = await Post(http, ("storeCode", template.Replace("{code}", code).Replace("{lower}", code.ToLowerInvariant())));

        response.StatusCode.ShouldBe(HttpStatusCode.Created);
        (await StoreOf((await Json(response)).GetProperty("id").GetGuid())).ShouldBe(storeId);
    }

    [Fact]
    public async Task Store_is_never_linked_to_a_second_job_whatever_the_status_of_the_first()
    {
        var code = NewCode();
        await InsertStore(code);

        foreach (var status in new[] { JobStatus.Open, JobStatus.Cancelled })
        {
            var (clientId, http) = await NewClient();
            await AddJob(clientId, status);

            var response = await Post(http, ("storeCode", code));

            response.StatusCode.ShouldBe(HttpStatusCode.Created);
            (await StoreOf((await Json(response)).GetProperty("id").GetGuid())).ShouldBeNull();
        }
    }

    [Fact]
    public async Task Posting_twice_with_a_store_code_links_only_the_first_job()
    {
        var code = NewCode();
        var storeId = await InsertStore(code);
        var (_, http) = await NewClient();

        var first = await Json(await Post(http, ("storeCode", code)));
        var second = await Json(await Post(http, ("storeCode", code)));

        (await StoreOf(first.GetProperty("id").GetGuid())).ShouldBe(storeId);
        (await StoreOf(second.GetProperty("id").GetGuid())).ShouldBeNull();
    }

    [Theory]
    [InlineData("NOPE99")]
    [InlineData("")]
    [InlineData("   ")]
    [InlineData("TAB\tCODE")]
    [InlineData("NBSP CODE")]
    [InlineData("NUL\0CODE")]
    public async Task Unknown_or_odd_store_codes_are_ignored_with_the_same_success_answer(string code)
    {
        var (_, http) = await NewClient();

        var response = await Post(http, ("storeCode", code));

        response.StatusCode.ShouldBe(HttpStatusCode.Created);
        (await StoreOf((await Json(response)).GetProperty("id").GetGuid())).ShouldBeNull();
    }

    [Fact]
    public async Task Store_code_one_character_off_or_very_long_does_not_link_and_is_never_a_500()
    {
        var code = NewCode();
        await InsertStore(code);
        foreach (var wrong in new[] { code[..^1], code + "1", new string('X', 10_000) })
        {
            var (_, http) = await NewClient();
            var response = await Post(http, ("storeCode", wrong));
            response.StatusCode.ShouldBe(HttpStatusCode.Created);
            (await StoreOf((await Json(response)).GetProperty("id").GetGuid())).ShouldBeNull();
        }
    }

    [Fact]
    public async Task Two_first_posts_in_parallel_with_the_same_store_code_link_at_most_one_job()
    {
        var code = NewCode();
        var storeId = await InsertStore(code);
        var (clientId, http) = await NewClient();

        await Task.WhenAll(Post(http, ("storeCode", code)), Post(http, ("storeCode", code)));

        (await Db(db => db.Jobs.CountAsync(j => j.ClientId == clientId && j.StoreId == storeId))).ShouldBe(1);
    }

    // ---------- US-0057: My requests ----------

    [Fact]
    public async Task List_returns_only_the_callers_jobs_with_every_field_and_the_full_address()
    {
        var (anaId, ana) = await NewClient();
        var (milanId, _) = await NewClient();
        var anaJob = await AddJob(anaId, title: "Dishwasher does not drain");
        await AddJob(milanId);

        var page = await Json(await ana.GetAsync("/api/jobs/mine"));

        page.GetProperty("items").GetArrayLength().ShouldBe(1);
        page.GetProperty("nextCursor").ValueKind.ShouldBe(JsonValueKind.Null);
        var item = page.GetProperty("items")[0];
        item.GetProperty("id").GetGuid().ShouldBe(anaJob);
        item.GetProperty("title").GetString().ShouldBe("Dishwasher does not drain");
        item.GetProperty("street").GetString().ShouldBe("Njegoševa");
        item.GetProperty("entrance").GetString().ShouldBe("2");
        item.GetProperty("addressNote").GetString().ShouldBe("Ring the bell");
        item.GetProperty("status").GetString().ShouldBe("open");
        item.GetProperty("trade").GetProperty("name").GetString().ShouldNotBeNullOrEmpty();
        item.GetProperty("area").GetProperty("parentName").GetString().ShouldNotBeNullOrEmpty();
        item.GetProperty("createdAt").GetDateTimeOffset().Offset.ShouldBe(TimeSpan.Zero);
        item.GetProperty("photos").ValueKind.ShouldBe(JsonValueKind.Null);
    }

    [Fact]
    public async Task List_for_a_client_without_requests_is_an_empty_page()
    {
        var (_, http) = await NewClient();

        var page = await Json(await http.GetAsync("/api/jobs/mine"));

        page.GetProperty("items").GetArrayLength().ShouldBe(0);
        page.GetProperty("nextCursor").ValueKind.ShouldBe(JsonValueKind.Null);
    }

    [Fact]
    public async Task List_pages_25_jobs_as_20_and_5_in_order_without_gaps_or_duplicates_even_when_a_job_is_posted_between_pages()
    {
        var (clientId, http) = await NewClient();
        var start = DateTimeOffset.UtcNow.AddHours(-2);
        var created = new List<Guid>();
        for (var i = 0; i < 25; i++) created.Add(await AddJob(clientId, createdAt: start.AddMinutes(i)));
        created.Reverse(); // newest first

        var first = await Json(await http.GetAsync("/api/jobs/mine"));
        var cursor = first.GetProperty("nextCursor").GetString();
        cursor.ShouldNotBeNullOrEmpty();
        await AddJob(clientId, createdAt: DateTimeOffset.UtcNow); // posted between page 1 and page 2
        var second = await Json(await http.GetAsync("/api/jobs/mine?cursor=" + Uri.EscapeDataString(cursor!)));

        var ids = first.GetProperty("items").EnumerateArray().Concat(second.GetProperty("items").EnumerateArray())
            .Select(i => i.GetProperty("id").GetGuid()).ToList();
        first.GetProperty("items").GetArrayLength().ShouldBe(20);
        second.GetProperty("items").GetArrayLength().ShouldBe(5);
        second.GetProperty("nextCursor").ValueKind.ShouldBe(JsonValueKind.Null);
        ids.ShouldBe(created);

        var refreshed = await Json(await http.GetAsync("/api/jobs/mine"));
        refreshed.GetProperty("items").GetArrayLength().ShouldBe(20); // the new job is first after a refresh
        (await JobCount(clientId)).ShouldBe(26);
    }

    [Fact]
    public async Task List_with_exactly_20_jobs_is_one_page_and_21_jobs_leave_one_for_the_second_page()
    {
        var (clientId, http) = await NewClient();
        for (var i = 0; i < 20; i++) await AddJob(clientId, createdAt: DateTimeOffset.UtcNow.AddMinutes(-i));

        var exact = await Json(await http.GetAsync("/api/jobs/mine"));
        exact.GetProperty("items").GetArrayLength().ShouldBe(20);
        exact.GetProperty("nextCursor").ValueKind.ShouldBe(JsonValueKind.Null);

        await AddJob(clientId, createdAt: DateTimeOffset.UtcNow.AddHours(-3));
        var page1 = await Json(await http.GetAsync("/api/jobs/mine"));
        var page2 = await Json(await http.GetAsync("/api/jobs/mine?cursor=" + Uri.EscapeDataString(page1.GetProperty("nextCursor").GetString()!)));
        page2.GetProperty("items").GetArrayLength().ShouldBe(1);
    }

    [Fact]
    public async Task Jobs_with_the_same_created_time_are_ordered_by_id_and_none_is_lost_or_repeated_across_pages()
    {
        var (clientId, http) = await NewClient();
        var sameTime = DateTimeOffset.UtcNow.AddHours(-1);
        for (var i = 0; i < 45; i++) await AddJob(clientId, createdAt: sameTime);

        var seen = new List<Guid>();
        string? cursor = null;
        do
        {
            var page = await Json(await http.GetAsync("/api/jobs/mine" + (cursor is null ? "" : "?cursor=" + Uri.EscapeDataString(cursor))));
            seen.AddRange(page.GetProperty("items").EnumerateArray().Select(i => i.GetProperty("id").GetGuid()));
            cursor = page.GetProperty("nextCursor").GetString();
        } while (cursor is not null);

        seen.Count.ShouldBe(45);
        seen.Distinct().Count().ShouldBe(45);
    }

    [Fact]
    public async Task Another_clients_cursor_returns_only_the_callers_own_jobs()
    {
        var (anaId, ana) = await NewClient();
        var (milanId, milan) = await NewClient();
        for (var i = 0; i < 21; i++) await AddJob(anaId, createdAt: DateTimeOffset.UtcNow.AddMinutes(-i));
        var milanJob = await AddJob(milanId, createdAt: DateTimeOffset.UtcNow.AddDays(-1));
        var anaCursor = (await Json(await ana.GetAsync("/api/jobs/mine"))).GetProperty("nextCursor").GetString()!;

        var page = await Json(await milan.GetAsync("/api/jobs/mine?cursor=" + Uri.EscapeDataString(anaCursor)));

        page.GetProperty("items").EnumerateArray().Select(i => i.GetProperty("id").GetGuid()).ShouldBe([milanJob]);
    }

    [Fact]
    public async Task Invalid_cursors_are_400_validation_failed_naming_cursor()
    {
        var (clientId, http) = await NewClient();
        for (var i = 0; i < 21; i++) await AddJob(clientId, createdAt: DateTimeOffset.UtcNow.AddMinutes(-i));
        var real = (await Json(await http.GetAsync("/api/jobs/mine"))).GetProperty("nextCursor").GetString()!;
        string B64(string s) => Convert.ToBase64String(System.Text.Encoding.ASCII.GetBytes(s)).TrimEnd('=').Replace('+', '-').Replace('/', '_');

        var bad = new[]
        {
            "random text", "!!!", real[..^4], real + "AAAA", new string('a', 10 * 1024), B64("hello"), B64("123_xyz"),
            B64("-5_" + Guid.NewGuid().ToString("N")), B64("99999999999999999999_" + Guid.NewGuid().ToString("N")),
            B64($"{DateTimeOffset.UtcNow.UtcTicks}_{Guid.NewGuid()}"), "%00", real + "=",
        };
        foreach (var cursor in bad)
            (await ErrorFields(await http.GetAsync("/api/jobs/mine?cursor=" + Uri.EscapeDataString(cursor)))).ShouldBe(["cursor"], cursor.Length > 40 ? "long cursor" : cursor);
    }

    [Fact]
    public async Task Empty_cursor_is_the_first_page_and_unknown_query_parameters_are_ignored()
    {
        var (clientId, http) = await NewClient();
        await AddJob(clientId);

        var page = await Json(await http.GetAsync("/api/jobs/mine?cursor=&pageSize=500&x=1"));

        page.GetProperty("items").GetArrayLength().ShouldBe(1);
    }

    [Fact]
    public async Task Bid_count_and_bids_exclude_withdrawn_bids_and_bids_of_blocked_workers()
    {
        var (clientId, http) = await NewClient();
        var jobId = await AddJob(clientId);
        var active = await NewWorker("Active Worker");
        var rejected = await NewWorker("Rejected Worker");
        var withdrawn = await NewWorker("Withdrawn Worker");
        var blocked = await NewWorker("Blocked Worker");
        await AddBid(jobId, active, BidStatus.Active, DateTimeOffset.UtcNow.AddHours(-1));
        await AddBid(jobId, rejected, BidStatus.Rejected, DateTimeOffset.UtcNow.AddHours(-2));
        await AddBid(jobId, withdrawn, BidStatus.Withdrawn, DateTimeOffset.UtcNow.AddHours(-3));
        await AddBid(jobId, blocked, BidStatus.Active, DateTimeOffset.UtcNow.AddHours(-4));
        await factory.SetBlockedAtAsync(blocked, DateTimeOffset.UtcNow);

        var item = (await Json(await http.GetAsync("/api/jobs/mine"))).GetProperty("items")[0];

        item.GetProperty("bidCount").GetInt32().ShouldBe(2);
        item.GetProperty("bids").EnumerateArray().Select(b => b.GetProperty("workerName").GetString())
            .ShouldBe(["Active Worker", "Rejected Worker"]); // newest first
    }

    [Fact]
    public async Task One_accepted_and_two_rejected_bids_count_as_three()
    {
        var (clientId, http) = await NewClient();
        var jobId = await AddJob(clientId);
        await AddBid(jobId, await NewWorker(), BidStatus.Accepted);
        await AddBid(jobId, await NewWorker(), BidStatus.Rejected);
        await AddBid(jobId, await NewWorker(), BidStatus.Rejected);

        var item = (await Json(await http.GetAsync("/api/jobs/mine"))).GetProperty("items")[0];

        item.GetProperty("bidCount").GetInt32().ShouldBe(3);
    }

    // ---------- US-0062: one request ----------

    [Fact]
    public async Task Get_job_returns_the_full_address_and_the_bids_newest_first_with_ratings_and_never_a_worker_phone()
    {
        var (clientId, http) = await NewClient();
        var jobId = await AddJob(clientId);
        var jelena = await NewWorker("Jelena", ratingSum: 23, ratingCount: 5);
        var nikola = await NewWorker("Nikola");
        await AddBid(jobId, jelena, createdAt: DateTimeOffset.UtcNow.AddHours(-4));
        await AddBid(jobId, nikola, createdAt: DateTimeOffset.UtcNow.AddHours(-3));
        var phones = await Db(db => db.Users.Where(u => u.Id == jelena || u.Id == nikola).Select(u => u.Phone).ToListAsync());

        var response = await http.GetAsync($"/api/jobs/{jobId}");

        response.StatusCode.ShouldBe(HttpStatusCode.OK);
        var text = await response.Content.ReadAsStringAsync();
        phones.ShouldNotBeEmpty();
        foreach (var phone in phones) text.ShouldNotContain(phone.TrimStart('+'));
        var job = JsonDocument.Parse(text).RootElement;
        job.GetProperty("houseNumber").GetString().ShouldBe("24");
        job.GetProperty("apartment").GetString().ShouldBe("12");
        var bids = job.GetProperty("bids").EnumerateArray().ToList();
        bids.Select(b => b.GetProperty("workerName").GetString()).ShouldBe(["Nikola", "Jelena"]);
        bids[1].GetProperty("workerRatingAverage").GetDouble().ShouldBe(4.6);
        bids[1].GetProperty("workerRatingCount").GetInt32().ShouldBe(5);
        bids[0].GetProperty("workerRatingAverage").ValueKind.ShouldBe(JsonValueKind.Null);
        bids[0].GetProperty("status").GetString().ShouldBe("active");
        bids[0].GetProperty("diagnosticFee").GetInt32().ShouldBe(1500);
        bids[0].GetProperty("arrivalWindowEnd").GetDateTimeOffset().ShouldBeGreaterThan(bids[0].GetProperty("arrivalWindowStart").GetDateTimeOffset());
        bids[0].EnumerateObject().Select(p => p.Name).ShouldNotContain("phone");
        job.GetProperty("bidCount").GetInt32().ShouldBe(2);
    }

    [Fact]
    public async Task Get_job_hides_a_withdrawn_bid_and_a_blocked_workers_bid()
    {
        var (clientId, http) = await NewClient();
        var jobId = await AddJob(clientId);
        var nikola = await NewWorker("Nikola");
        var jelena = await NewWorker("Jelena");
        var blocked = await NewWorker("Blocked");
        await AddBid(jobId, nikola, BidStatus.Withdrawn);
        await AddBid(jobId, jelena);
        await AddBid(jobId, blocked);
        await factory.SetBlockedAtAsync(blocked, DateTimeOffset.UtcNow);

        var job = await Json(await http.GetAsync($"/api/jobs/{jobId}"));

        job.GetProperty("bids").EnumerateArray().Select(b => b.GetProperty("workerName").GetString()).ShouldBe(["Jelena"]);
        job.GetProperty("bidCount").GetInt32().ShouldBe(1);
    }

    [Fact]
    public async Task Get_job_of_another_client_or_a_missing_job_is_404_job_not_found_and_shows_nothing()
    {
        var (anaId, _) = await NewClient();
        var (_, milan) = await NewClient();
        var anaJob = await AddJob(anaId, title: "Ana secret title");

        var other = await milan.GetAsync($"/api/jobs/{anaJob}");
        var missing = await milan.GetAsync($"/api/jobs/{Guid.NewGuid()}");

        await ShouldBeProblem(other, HttpStatusCode.NotFound, "job_not_found");
        await ShouldBeProblem(missing, HttpStatusCode.NotFound, "job_not_found");
        (await other.Content.ReadAsStringAsync()).ShouldNotContain("secret");
    }

    [Fact]
    public async Task Get_job_with_an_id_that_is_not_a_guid_is_404_never_500()
    {
        var (_, http) = await NewClient();

        (await http.GetAsync("/api/jobs/not-an-id")).StatusCode.ShouldBe(HttpStatusCode.NotFound);
        (await http.GetAsync("/api/jobs/123")).StatusCode.ShouldBe(HttpStatusCode.NotFound);
    }

    [Fact]
    public async Task Get_job_without_optional_fields_and_bids_has_nulls_and_an_empty_bid_list()
    {
        var (_, http) = await NewClient();
        var created = await Json(await Post(http));

        var job = await Json(await http.GetAsync($"/api/jobs/{created.GetProperty("id").GetGuid()}"));

        job.GetProperty("entrance").ValueKind.ShouldBe(JsonValueKind.Null);
        job.GetProperty("addressNote").ValueKind.ShouldBe(JsonValueKind.Null);
        job.GetProperty("bids").GetArrayLength().ShouldBe(0);
        job.GetProperty("photos").GetArrayLength().ShouldBe(0);
    }

    // ---------- US-0063 / US-0064: photos ----------

    private async Task<(string Path, string Url)> RequestUpload(HttpClient http, Guid jobId, string type = "image/jpeg", long size = 2000)
    {
        var response = await http.PostAsJsonAsync($"/api/jobs/{jobId}/photos/upload-url", new { contentType = type, sizeBytes = size });
        response.StatusCode.ShouldBe(HttpStatusCode.OK);
        var body = await Json(response);
        return (body.GetProperty("path").GetString()!, body.GetProperty("uploadUrl").GetString()!);
    }

    private async Task<HttpResponseMessage> Confirm(HttpClient http, Guid jobId, string path) =>
        await http.PostAsJsonAsync($"/api/jobs/{jobId}/photos", new { path });

    /// <summary>The whole happy flow: ask for a URL, "upload" the file to the fake storage, confirm.</summary>
    private async Task<string> AddPhoto(HttpClient http, Guid jobId, string type = "image/jpeg", long size = 2000)
    {
        var (path, _) = await RequestUpload(http, jobId, type, size);
        factory.Blobs.SimulateUpload(JobPhotoRules.Bucket, path, type, size);
        (await Confirm(http, jobId, path)).StatusCode.ShouldBe(HttpStatusCode.Created);
        return path;
    }

    private async Task<int> PhotoCount(Guid jobId) => await Db(db => db.JobPhotos.CountAsync(p => p.JobId == jobId));

    [Fact]
    public async Task Upload_url_is_issued_for_a_new_path_inside_the_private_bucket_under_the_jobs_own_folder()
    {
        var (clientId, http) = await NewClient();
        var jobId = await AddJob(clientId);

        var (path, url) = await RequestUpload(http, jobId, "image/png");
        var (path2, _) = await RequestUpload(http, jobId, "image/png");

        JobPhotoRules.BelongsToJob(path, jobId).ShouldBeTrue();
        path.ShouldEndWith(".png");
        path2.ShouldNotBe(path);
        url.ShouldContain(path);
        factory.Blobs.IssuedUploads.ShouldContain($"{JobPhotoRules.Bucket}/{path}");
        (await PhotoCount(jobId)).ShouldBe(0); // nothing is a photo until it is confirmed
    }

    [Theory]
    [InlineData("image/jpeg")]
    [InlineData("image/png")]
    [InlineData("image/webp")]
    [InlineData("image/heic")]
    [InlineData("image/heif")]
    [InlineData("IMAGE/JPEG")]
    public async Task Allowed_image_types_get_an_upload_url(string type)
    {
        var (clientId, http) = await NewClient();
        var jobId = await AddJob(clientId);

        await RequestUpload(http, jobId, type);
    }

    [Theory]
    [InlineData("application/pdf", 1000, "contentType")]
    [InlineData("image/svg+xml", 1000, "contentType")]
    [InlineData("image/gif", 1000, "contentType")]
    [InlineData("", 1000, "contentType")]
    [InlineData("image/jpeg", 0, "sizeBytes")]
    [InlineData("image/jpeg", -5, "sizeBytes")]
    [InlineData("image/jpeg", 10_485_761, "sizeBytes")]
    public async Task Wrong_type_or_size_is_400_naming_the_field_and_no_url_is_issued(string type, long size, string field)
    {
        var (clientId, http) = await NewClient();
        var jobId = await AddJob(clientId);
        var issued = factory.Blobs.IssuedUploads.Count;

        var response = await http.PostAsJsonAsync($"/api/jobs/{jobId}/photos/upload-url", new { contentType = type, sizeBytes = size });

        (await ErrorFields(response)).ShouldBe([field]);
        factory.Blobs.IssuedUploads.Count.ShouldBe(issued);
    }

    [Fact]
    public async Task A_file_of_exactly_10_MB_is_accepted_and_one_byte_more_is_refused()
    {
        var (clientId, http) = await NewClient();
        var jobId = await AddJob(clientId);

        await RequestUpload(http, jobId, size: 10_485_760);
        var tooBig = await http.PostAsJsonAsync($"/api/jobs/{jobId}/photos/upload-url", new { contentType = "image/jpeg", sizeBytes = 10_485_761 });

        (await ErrorFields(tooBig)).ShouldBe(["sizeBytes"]);
    }

    [Fact]
    public async Task Upload_url_for_another_clients_or_a_missing_job_is_404_job_not_found_and_issues_nothing()
    {
        var (anaId, _) = await NewClient();
        var (_, milan) = await NewClient();
        var anaJob = await AddJob(anaId);
        var issued = factory.Blobs.IssuedUploads.Count;

        foreach (var id in new[] { anaJob, Guid.NewGuid() })
            await ShouldBeProblem(await milan.PostAsJsonAsync($"/api/jobs/{id}/photos/upload-url", new { contentType = "image/jpeg", sizeBytes = 100 }),
                HttpStatusCode.NotFound, "job_not_found");

        factory.Blobs.IssuedUploads.Count.ShouldBe(issued);
    }

    [Theory]
    [InlineData(JobStatus.Assigned)]
    [InlineData(JobStatus.Done)]
    [InlineData(JobStatus.Closed)]
    [InlineData(JobStatus.Cancelled)]
    public async Task Upload_url_for_a_job_that_is_not_open_is_409_job_not_open(JobStatus status)
    {
        var (clientId, http) = await NewClient();
        var jobId = await AddJob(clientId, status);
        var issued = factory.Blobs.IssuedUploads.Count;

        var response = await http.PostAsJsonAsync($"/api/jobs/{jobId}/photos/upload-url", new { contentType = "image/jpeg", sizeBytes = 100 });

        await ShouldBeProblem(response, HttpStatusCode.Conflict, "job_not_open");
        factory.Blobs.IssuedUploads.Count.ShouldBe(issued);
    }

    [Fact]
    public async Task Confirmed_photos_show_on_the_job_with_signed_urls_and_on_the_list_as_a_count()
    {
        var (clientId, http) = await NewClient();
        var jobId = await AddJob(clientId);
        var first = await AddPhoto(http, jobId);
        var second = await AddPhoto(http, jobId, "image/webp");

        var job = await Json(await http.GetAsync($"/api/jobs/{jobId}"));
        var photos = job.GetProperty("photos").EnumerateArray().ToList();

        photos.Count.ShouldBe(2);
        photos[0].GetProperty("url").GetString().ShouldContain(first);
        photos[1].GetProperty("url").GetString().ShouldContain(second);
        photos[0].GetProperty("expiresAt").GetDateTimeOffset().ShouldBeGreaterThan(DateTimeOffset.UtcNow);
        job.GetProperty("photoCount").GetInt32().ShouldBe(2);
        var listed = (await Json(await http.GetAsync("/api/jobs/mine"))).GetProperty("items")[0];
        listed.GetProperty("photoCount").GetInt32().ShouldBe(2);
        listed.GetProperty("photos").ValueKind.ShouldBe(JsonValueKind.Null);
    }

    [Fact]
    public async Task Photo_urls_are_never_shown_to_another_client()
    {
        var (anaId, ana) = await NewClient();
        var (_, milan) = await NewClient();
        var jobId = await AddJob(anaId);
        var path = await AddPhoto(ana, jobId);

        var asMilan = await milan.GetAsync($"/api/jobs/{jobId}");
        var milanList = await (await milan.GetAsync("/api/jobs/mine")).Content.ReadAsStringAsync();

        asMilan.StatusCode.ShouldBe(HttpStatusCode.NotFound);
        (await asMilan.Content.ReadAsStringAsync()).ShouldNotContain(path);
        milanList.ShouldNotContain(path);
    }

    [Fact]
    public async Task Upload_url_on_a_job_with_5_confirmed_photos_is_409_photo_limit_reached_and_a_sixth_cannot_be_confirmed()
    {
        var (clientId, http) = await NewClient();
        var jobId = await AddJob(clientId);
        var (extraPath, _) = await RequestUpload(http, jobId); // asked while still room
        for (var i = 0; i < 5; i++) await AddPhoto(http, jobId);
        var issued = factory.Blobs.IssuedUploads.Count;

        var upload = await http.PostAsJsonAsync($"/api/jobs/{jobId}/photos/upload-url", new { contentType = "image/jpeg", sizeBytes = 100 });
        factory.Blobs.SimulateUpload(JobPhotoRules.Bucket, extraPath, "image/jpeg", 100);
        var confirm = await Confirm(http, jobId, extraPath);

        await ShouldBeProblem(upload, HttpStatusCode.Conflict, "photo_limit_reached");
        await ShouldBeProblem(confirm, HttpStatusCode.Conflict, "photo_limit_reached");
        factory.Blobs.IssuedUploads.Count.ShouldBe(issued);
        (await PhotoCount(jobId)).ShouldBe(5);
    }

    [Fact]
    public async Task Six_parallel_uploads_confirmed_together_end_with_at_most_5_photos()
    {
        var (clientId, http) = await NewClient();
        var jobId = await AddJob(clientId);
        var paths = new List<string>();
        for (var i = 0; i < 6; i++)
        {
            var (path, _) = await RequestUpload(http, jobId);
            factory.Blobs.SimulateUpload(JobPhotoRules.Bucket, path, "image/jpeg", 100);
            paths.Add(path);
        }

        var responses = await Task.WhenAll(paths.Select(p => Confirm(http, jobId, p)));

        responses.Count(r => r.StatusCode == HttpStatusCode.Created).ShouldBe(5);
        responses.Count(r => r.StatusCode == HttpStatusCode.Conflict).ShouldBe(1);
        (await PhotoCount(jobId)).ShouldBe(5);
    }

    [Fact]
    public async Task Confirming_the_same_path_twice_returns_the_same_photo_once()
    {
        var (clientId, http) = await NewClient();
        var jobId = await AddJob(clientId);
        var (path, _) = await RequestUpload(http, jobId);
        factory.Blobs.SimulateUpload(JobPhotoRules.Bucket, path, "image/jpeg", 100);

        var first = await Json(await Confirm(http, jobId, path));
        var second = await Json(await Confirm(http, jobId, path));

        second.GetProperty("id").GetGuid().ShouldBe(first.GetProperty("id").GetGuid());
        (await PhotoCount(jobId)).ShouldBe(1);
    }

    [Fact]
    public async Task Confirming_a_file_that_was_never_uploaded_is_400_naming_path()
    {
        var (clientId, http) = await NewClient();
        var jobId = await AddJob(clientId);
        var (path, _) = await RequestUpload(http, jobId);

        (await ErrorFields(await Confirm(http, jobId, path))).ShouldBe(["path"]);
        (await PhotoCount(jobId)).ShouldBe(0);
    }

    [Theory]
    [InlineData("application/pdf", 100)]
    [InlineData("image/svg+xml", 100)]
    [InlineData("image/jpeg", 10_485_761)]
    public async Task Confirming_an_uploaded_file_of_a_wrong_type_or_size_deletes_it_and_it_never_becomes_a_photo(string type, long size)
    {
        var (clientId, http) = await NewClient();
        var jobId = await AddJob(clientId);
        var (path, _) = await RequestUpload(http, jobId);
        factory.Blobs.SimulateUpload(JobPhotoRules.Bucket, path, type, size); // e.g. a .jpg name with PDF content

        (await ErrorFields(await Confirm(http, jobId, path))).ShouldBe(["path"]);

        (await PhotoCount(jobId)).ShouldBe(0);
        factory.Blobs.Deleted.ShouldContain($"{JobPhotoRules.Bucket}/{path}");
        factory.Blobs.Infos.ContainsKey($"{JobPhotoRules.Bucket}/{path}").ShouldBeFalse();
    }

    [Fact]
    public async Task A_10_MB_file_is_confirmed()
    {
        var (clientId, http) = await NewClient();
        var jobId = await AddJob(clientId);

        await AddPhoto(http, jobId, size: 10_485_760);

        (await PhotoCount(jobId)).ShouldBe(1);
    }

    [Theory]
    [InlineData("../../etc/passwd")]
    [InlineData("")]
    [InlineData("jobs/{other}/0123456789abcdef0123456789abcdef.jpg")]
    [InlineData("jobs/{job}/0123456789abcdef0123456789abcdef.exe")]
    [InlineData("jobs/{job}/../{other}/0123456789abcdef0123456789abcdef.jpg")]
    [InlineData("jobs/{job}/0123456789abcdef0123456789abcdef.jpg/extra")]
    public async Task Confirming_a_path_that_does_not_belong_to_the_job_is_400_naming_path(string template)
    {
        var (clientId, http) = await NewClient();
        var jobId = await AddJob(clientId);
        var path = template.Replace("{job}", jobId.ToString()).Replace("{other}", Guid.NewGuid().ToString());
        factory.Blobs.SimulateUpload(JobPhotoRules.Bucket, path, "image/jpeg", 100);

        (await ErrorFields(await Confirm(http, jobId, path))).ShouldBe(["path"]);
        (await http.PostAsJsonAsync($"/api/jobs/{jobId}/photos", new { })).StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        (await PhotoCount(jobId)).ShouldBe(0);
    }

    [Fact]
    public async Task Another_clients_upload_path_cannot_be_confirmed_on_my_job_and_not_on_theirs_by_me()
    {
        var (anaId, ana) = await NewClient();
        var (milanId, milan) = await NewClient();
        var anaJob = await AddJob(anaId);
        var milanJob = await AddJob(milanId);
        var (anaPath, _) = await RequestUpload(ana, anaJob);
        factory.Blobs.SimulateUpload(JobPhotoRules.Bucket, anaPath, "image/jpeg", 100);

        (await ErrorFields(await Confirm(milan, milanJob, anaPath))).ShouldBe(["path"]);
        await ShouldBeProblem(await Confirm(milan, anaJob, anaPath), HttpStatusCode.NotFound, "job_not_found");

        (await PhotoCount(anaJob)).ShouldBe(0);
        (await PhotoCount(milanJob)).ShouldBe(0);
    }

    [Fact]
    public async Task Confirm_on_a_job_that_is_not_open_is_409_job_not_open()
    {
        var (clientId, http) = await NewClient();
        var jobId = await AddJob(clientId, JobStatus.Done);
        var path = $"jobs/{jobId}/{Guid.NewGuid():N}.jpg";
        factory.Blobs.SimulateUpload(JobPhotoRules.Bucket, path, "image/jpeg", 100);

        await ShouldBeProblem(await Confirm(http, jobId, path), HttpStatusCode.Conflict, "job_not_open");

        (await PhotoCount(jobId)).ShouldBe(0);
    }

    [Theory]
    [InlineData("image/jpeg", "%PDF-1.4 fake pdf content here")]
    [InlineData("image/png", "ÿØÿà jpeg bytes declared as png")]
    [InlineData("image/webp", "RIFF1234WAVE")]
    [InlineData("image/heic", "plain text declared as heic")]
    public async Task Confirming_a_file_whose_real_content_is_not_the_declared_image_type_is_400_and_the_file_is_deleted(string type, string content)
    {
        var (clientId, http) = await NewClient();
        var jobId = await AddJob(clientId);
        var (path, _) = await RequestUpload(http, jobId, type);
        factory.Blobs.SimulateUpload(JobPhotoRules.Bucket, path, type, 100, System.Text.Encoding.Latin1.GetBytes(content));

        (await ErrorFields(await Confirm(http, jobId, path))).ShouldBe(["path"]);

        (await PhotoCount(jobId)).ShouldBe(0);
        factory.Blobs.Deleted.ShouldContain($"{JobPhotoRules.Bucket}/{path}");
    }

    [Theory]
    [InlineData("image/jpeg")]
    [InlineData("image/png")]
    [InlineData("image/webp")]
    [InlineData("image/heic")]
    [InlineData("image/heif")]
    public async Task Confirming_a_file_whose_content_matches_its_declared_type_works(string type)
    {
        var (clientId, http) = await NewClient();
        var jobId = await AddJob(clientId);

        await AddPhoto(http, jobId, type);

        (await PhotoCount(jobId)).ShouldBe(1);
    }

    [Theory]
    [InlineData("title", 0x3164)]
    [InlineData("street", 0x2800)]
    [InlineData("title", 0x115F)]
    [InlineData("street", 0xFFA0)]
    public async Task Invisible_letters_are_400_even_next_to_visible_text(string field, int invisible)
    {
        var (_, http) = await NewClient();

        (await ErrorFields(await Post(http, (field, "Ab" + (char)invisible + "c")))).ShouldBe([field]);
        (await ErrorFields(await Post(http, (field, new string((char)invisible, 5))))).ShouldBe([field]);
    }

    [Fact]
    public async Task Created_time_in_the_post_answer_has_microsecond_precision_like_every_later_read()
    {
        var (_, http) = await NewClient();

        var posted = (await Json(await Post(http))).GetProperty("createdAt").GetDateTimeOffset();

        (posted.Ticks % 10).ShouldBe(0);
    }
}
