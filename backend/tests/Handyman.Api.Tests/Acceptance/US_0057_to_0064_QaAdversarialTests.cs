using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using Handyman.Api.Data;
using Handyman.Api.Domain.Entities;
using Handyman.Api.Features.Jobs;
using Handyman.Api.Infrastructure;
using Handyman.Api.Tests.Infrastructure;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Shouldly;

namespace Handyman.Api.Tests.Acceptance;

/// <summary>
/// QA adversarial checks for US-0057 to US-0064 (epic E04), added on top of US_0057_to_0064_PostARequestTests:
/// cursor edge cases, text and character rules, body shapes, parallel first posts, photo path attacks, parallel photo confirms
/// and storage failures. Tests marked "BUG-" fail until the bug is fixed.
/// </summary>
public class US_0057_to_0064_QaAdversarialTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    private sealed record Ref(int Trade, int Hood, int Hood2, int Hood3, int Municipality, int City);

    private Ref? _ref;

    private async Task<Ref> RefAsync()
    {
        if (_ref is not null) return _ref;
        return _ref = await Db(async db =>
        {
            var trade = await db.Trades.OrderBy(t => t.Id).Select(t => t.Id).FirstAsync();
            var hoods = await db.Areas.Where(a => a.Kind == AreaKind.Neighborhood).OrderBy(a => a.Id).Take(3).ToListAsync();
            var city = await db.Areas.Where(a => a.Kind == AreaKind.City).Select(a => a.Id).FirstAsync();
            return new Ref(trade, hoods[0].Id, hoods[1].Id, hoods[2].Id, hoods[0].ParentId!.Value, city);
        });
    }

    // ---------- helpers ----------

    private async Task<T> Db<T>(Func<AppDbContext, Task<T>> work)
    {
        using var scope = factory.Services.CreateScope();
        return await work(scope.ServiceProvider.GetRequiredService<AppDbContext>());
    }

    private async Task<(Guid Id, HttpClient Http)> NewClient(int? homeArea = null)
    {
        var id = await factory.SeedUserAsync(role: UserRole.Client);
        await Db(db => db.Users.Where(u => u.Id == id).ExecuteUpdateAsync(s => s.SetProperty(u => u.HomeAreaId, homeArea)));
        return (id, factory.ClientFor(id));
    }

    private async Task<Guid> AddJob(Guid clientId, JobStatus status = JobStatus.Open, DateTimeOffset? createdAt = null, string title = "Leaking tap under the sink")
    {
        var r = await RefAsync();
        var job = Job.Post(clientId, r.Trade, title, "The tap leaks all day long.", r.Hood, "Njegoševa", "24", null, null, null,
            null, null, createdAt ?? DateTimeOffset.UtcNow);
        Bid? bid = null;
        if (status is JobStatus.Assigned or JobStatus.Done)
        {
            var worker = await factory.SeedUserAsync(role: UserRole.Worker);
            bid = new Bid
            {
                Id = Guid.NewGuid(), JobId = job.Id, WorkerId = worker,
                ArrivalWindowStart = DateTimeOffset.UtcNow.AddDays(1), ArrivalWindowEnd = DateTimeOffset.UtcNow.AddDays(1).AddHours(3),
                DiagnosticFee = 1500, HourlyRate = 2500, Note = "Tomorrow.", CreatedAt = DateTimeOffset.UtcNow,
            };
            job.Hire(bid, [bid]);
            if (status == JobStatus.Done) job.Finish(DateTimeOffset.UtcNow);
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

    private async Task<int> JobCount(Guid clientId) => await Db(db => db.Jobs.CountAsync(j => j.ClientId == clientId));

    private async Task<int?> HomeArea(Guid userId) => await Db(db => db.Users.Where(u => u.Id == userId).Select(u => u.HomeAreaId).SingleAsync());

    private static async Task ShouldBeValidationFailed(HttpResponseMessage r, params string[] fields)
    {
        r.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        var body = await Json(r);
        body.GetProperty("code").GetString().ShouldBe("validation_failed");
        if (fields.Length > 0)
            body.GetProperty("errors").EnumerateObject().Select(p => p.Name).OrderBy(x => x).ToArray().ShouldBe(fields.OrderBy(x => x).ToArray());
    }

    private async Task<(string Path, string Url)> RequestUpload(HttpClient http, Guid jobId, string type = "image/jpeg", long size = 2000)
    {
        var response = await http.PostAsJsonAsync($"/api/jobs/{jobId}/photos/upload-url", new { contentType = type, sizeBytes = size });
        response.StatusCode.ShouldBe(HttpStatusCode.OK);
        var body = await Json(response);
        return (body.GetProperty("path").GetString()!, body.GetProperty("uploadUrl").GetString()!);
    }

    private async Task<HttpResponseMessage> Confirm(HttpClient http, Guid jobId, string path) =>
        await http.PostAsJsonAsync($"/api/jobs/{jobId}/photos", new { path });

    private async Task<string> AddPhoto(HttpClient http, Guid jobId, string type = "image/jpeg", long size = 2000)
    {
        var (path, _) = await RequestUpload(http, jobId, type, size);
        factory.Blobs.SimulateUpload(JobPhotoRules.Bucket, path, type, size);
        (await Confirm(http, jobId, path)).StatusCode.ShouldBe(HttpStatusCode.Created);
        return path;
    }

    private async Task<int> PhotoCount(Guid jobId) => await Db(db => db.JobPhotos.CountAsync(p => p.JobId == jobId));

    private static string Base64Url(string text) =>
        Convert.ToBase64String(Encoding.ASCII.GetBytes(text)).TrimEnd('=').Replace('+', '-').Replace('/', '_');

    // ---------- US-0057 AC5: cursor edge cases ----------

    [Fact]
    public async Task Cursor_variants_of_a_real_cursor_are_refused_with_400_never_500_and_the_real_one_still_works()
    {
        var (clientId, http) = await NewClient();
        for (var i = 0; i < 21; i++) await AddJob(clientId, createdAt: DateTimeOffset.UtcNow.AddMinutes(-i));
        var first = await Json(await http.GetAsync("/api/jobs/mine"));
        var cursor = first.GetProperty("nextCursor").GetString()!;

        (await http.GetAsync($"/api/jobs/mine?cursor={cursor}")).StatusCode.ShouldBe(HttpStatusCode.OK);
        foreach (var bad in new[]
                 {
                     cursor + "=", cursor + "A", cursor[..^1], " " + cursor, cursor + "%0A", cursor.ToUpperInvariant(), cursor.Replace('-', '+'),
                     cursor + "&cursor=" + cursor, "%00" + cursor, new string('A', 101),
                 }.Where(v => v != cursor))
        {
            var response = await http.GetAsync($"/api/jobs/mine?cursor={(bad.Contains('%') || bad.Contains('&') ? bad : Uri.EscapeDataString(bad))}");
            // "&cursor=" repeats the parameter: either the first value wins (valid, 200) or it is refused; never 500.
            if (bad.Contains('&')) { ((int)response.StatusCode).ShouldBeInRange(200, 499); continue; }
            await ShouldBeValidationFailed(response, "cursor");
        }
    }

    [Theory]
    [InlineData("12345")]
    [InlineData("123_")]
    [InlineData("_00000000000000000000000000000000")]
    [InlineData("99999999999999999999_00000000000000000000000000000000")]
    [InlineData("4000000000000000000_00000000000000000000000000000000")]
    [InlineData("-5_00000000000000000000000000000000")]
    [InlineData("+5_00000000000000000000000000000000")]
    [InlineData("639000000000000000_0198C0DE-0000-7000-8000-000000000000")]
    [InlineData("639000000000000000_0198c0de-0000-7000-8000-000000000000")]
    [InlineData("639000000000000000_00000000000000000000000000000000_1")]
    [InlineData("0639000000000000000_00000000000000000000000000000000")]
    public async Task Well_formed_base64_with_the_wrong_content_is_400_naming_cursor(string text)
    {
        var (_, http) = await NewClient();

        await ShouldBeValidationFailed(await http.GetAsync($"/api/jobs/mine?cursor={Base64Url(text)}"), "cursor");
    }

    [Fact]
    public async Task Cursor_of_the_page_boundary_never_repeats_or_skips_jobs_when_45_jobs_share_one_created_time()
    {
        var (clientId, http) = await NewClient();
        var same = DateTimeOffset.UtcNow.AddHours(-1);
        var expected = new List<Guid>();
        for (var i = 0; i < 45; i++) expected.Add(await AddJob(clientId, createdAt: same));

        var seen = new List<Guid>();
        string? cursor = null;
        var pages = 0;
        do
        {
            var page = await Json(await http.GetAsync("/api/jobs/mine" + (cursor is null ? "" : $"?cursor={cursor}")));
            seen.AddRange(page.GetProperty("items").EnumerateArray().Select(j => j.GetProperty("id").GetGuid()));
            cursor = page.GetProperty("nextCursor").GetString();
            pages++;
        } while (cursor is not null && pages < 10);

        pages.ShouldBe(3);
        seen.Count.ShouldBe(45);
        seen.Distinct().Count().ShouldBe(45);
        seen.OrderBy(x => x).ToList().ShouldBe(expected.OrderBy(x => x).ToList());
        seen.ShouldBe(seen.OrderByDescending(x => x).ToList()); // same time: id descending
    }

    [Fact]
    public async Task A_job_deleted_between_pages_does_not_break_the_next_page()
    {
        var (clientId, http) = await NewClient();
        for (var i = 0; i < 25; i++) await AddJob(clientId, createdAt: DateTimeOffset.UtcNow.AddMinutes(-i));
        var first = await Json(await http.GetAsync("/api/jobs/mine"));
        var lastOfFirst = first.GetProperty("items").EnumerateArray().Last().GetProperty("id").GetGuid();
        await Db(db => db.Jobs.Where(j => j.Id == lastOfFirst).ExecuteDeleteAsync());

        var second = await Json(await http.GetAsync($"/api/jobs/mine?cursor={first.GetProperty("nextCursor").GetString()}"));

        second.GetProperty("items").GetArrayLength().ShouldBe(5);
        second.GetProperty("nextCursor").ValueKind.ShouldBe(JsonValueKind.Null);
    }

    // ---------- US-0058 AC4/AC5: text and body rules ----------

    [Fact]
    public async Task Title_counts_characters_not_UTF16_units_100_emoji_pass_and_101_do_not()
    {
        var (clientId, http) = await NewClient();

        (await Post(http, ("title", string.Concat(Enumerable.Repeat("😀", 100))))).StatusCode.ShouldBe(HttpStatusCode.Created);
        await ShouldBeValidationFailed(await Post(http, ("title", string.Concat(Enumerable.Repeat("😀", 101)))), "title");
        (await JobCount(clientId)).ShouldBe(1);
    }

    [Theory]
    [InlineData(0x202E)] // right-to-left override
    [InlineData(0x00AD)] // soft hyphen
    [InlineData(0x2028)] // line separator
    [InlineData(0x2029)] // paragraph separator
    [InlineData(0x0085)] // next line
    [InlineData(0xFEFF)] // BOM
    [InlineData(0x200D)] // zero-width joiner
    [InlineData(0x0007)] // bell
    [InlineData(0x0009)] // tab
    [InlineData(0x000A)] // line feed
    [InlineData(0x000D)] // carriage return
    [InlineData(0x007F)] // DEL
    public async Task Single_line_fields_refuse_invisible_and_control_characters(int codePoint)
    {
        var (clientId, http) = await NewClient();
        var value = "abc" + (char)codePoint + "def";

        await ShouldBeValidationFailed(await Post(http, ("title", value)), "title");
        await ShouldBeValidationFailed(await Post(http, ("street", value)), "street");
        await ShouldBeValidationFailed(await Post(http, ("houseNumber", "5" + (char)codePoint + "6")), "houseNumber");
        await ShouldBeValidationFailed(await Post(http, ("floor", value)), "floor");
        (await JobCount(clientId)).ShouldBe(0);
    }

    [Fact]
    public async Task Multi_line_fields_keep_line_breaks_but_refuse_other_control_characters()
    {
        var (clientId, http) = await NewClient();

        var ok = await Post(http, ("description", "Line one of the problem.\r\nLine two\twith tab."), ("addressNote", "Ring twice\nthen wait"));
        ok.StatusCode.ShouldBe(HttpStatusCode.Created);
        var job = await Json(ok);
        job.GetProperty("description").GetString().ShouldBe("Line one of the problem.\r\nLine two\twith tab.");
        job.GetProperty("addressNote").GetString().ShouldBe("Ring twice\nthen wait");
        await ShouldBeValidationFailed(await Post(http, ("description", "Ten chars \u0000 and more")), "description");
        await ShouldBeValidationFailed(await Post(http, ("addressNote", "Bell \u001B[31m")), "addressNote");
        (await JobCount(clientId)).ShouldBe(1);
    }

    [Fact]
    public async Task BUG_0058_Invisible_letters_such_as_hangul_filler_and_braille_blank_do_not_make_a_visible_title_or_street()
    {
        var (clientId, http) = await NewClient();

        await ShouldBeValidationFailed(await Post(http, ("title", new string((char)0x3164, 3))), "title");
        await ShouldBeValidationFailed(await Post(http, ("street", new string((char)0x2800, 2))), "street");
        (await JobCount(clientId)).ShouldBe(0);
    }

    [Fact]
    public async Task BUG_0059_The_message_for_an_invisible_character_in_the_house_number_does_not_talk_about_length()
    {
        var (_, http) = await NewClient();

        var response = await Post(http, ("houseNumber", "5" + (char)0x200B));

        response.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        var detail = (await Json(response)).GetProperty("errors").GetProperty("houseNumber")[0].GetString()!;
        detail.ShouldNotContain("at most");
    }

    [Fact]
    public async Task House_numbers_are_trimmed_text_and_street_may_hold_quotes_and_sql_looking_text_which_is_stored_as_typed()
    {
        var (clientId, http) = await NewClient();

        var response = await Post(http, ("houseNumber", "  17/3a  "), ("street", "Str'eet\"; DROP TABLE jobs;--"),
            ("title", "x'); DELETE FROM jobs;--"), ("description", "' OR 1=1; SELECT pg_sleep(5)--"));

        response.StatusCode.ShouldBe(HttpStatusCode.Created);
        var job = await Json(response);
        job.GetProperty("houseNumber").GetString().ShouldBe("17/3a");
        job.GetProperty("street").GetString().ShouldBe("Str'eet\"; DROP TABLE jobs;--");
        (await Json(await http.GetAsync("/api/jobs/mine"))).GetProperty("items")[0].GetProperty("title").GetString().ShouldBe("x'); DELETE FROM jobs;--");
        (await JobCount(clientId)).ShouldBe(1);
    }

    [Theory]
    [InlineData("""{"tradeId":1,"title":"Valid title","description":"Valid description","areaId":1.5,"street":"Street","houseNumber":"1"}""")]
    [InlineData("""{"tradeId":1,"title":"Valid title","description":"Valid description","areaId":99999999999,"street":"Street","houseNumber":"1"}""")]
    [InlineData("""{"tradeId":1,"title":"Valid title","description":"Valid description","areaId":"abc","street":"Street","houseNumber":"1"}""")]
    [InlineData("""{"tradeId":null,"title":"Valid title","description":"Valid description","areaId":1,"street":"Street","houseNumber":"1"}""")]
    [InlineData("""{"tradeId":1,"title":["a"],"description":"Valid description","areaId":1,"street":"Street","houseNumber":"1"}""")]
    [InlineData("""{"tradeId":1,"title":{"a":1},"description":"Valid description","areaId":1,"street":"Street","houseNumber":"1"}""")]
    [InlineData("""{"tradeId":1,"title":12345,"description":"Valid description","areaId":1,"street":"Street","houseNumber":"1"}""")]
    [InlineData("""{"tradeId":1,"title":true,"description":"Valid description","areaId":1,"street":"Street","houseNumber":"1"}""")]
    [InlineData("""{"tradeId":1,"title":"Valid \ud800 title","description":"Valid description","areaId":1,"street":"Street","houseNumber":"1"}""")]
    [InlineData("[]")]
    [InlineData("null")]
    [InlineData("\"text\"")]
    [InlineData("{")]
    [InlineData("")]
    public async Task Wrong_json_shapes_are_400_validation_failed_never_500_and_create_nothing(string body)
    {
        var (clientId, http) = await NewClient();

        var response = await http.PostAsync("/api/jobs", new StringContent(body, Encoding.UTF8, "application/json"));

        await ShouldBeValidationFailed(response);
        (await JobCount(clientId)).ShouldBe(0);
    }

    [Fact]
    public async Task A_body_that_is_not_json_is_a_problem_answer_not_a_500()
    {
        var (clientId, http) = await NewClient();

        var response = await http.PostAsync("/api/jobs", new StringContent("title=x", Encoding.UTF8, "application/x-www-form-urlencoded"));

        ((int)response.StatusCode).ShouldBeInRange(400, 499);
        (await Json(response)).GetProperty("code").GetString().ShouldNotBeNullOrEmpty();
        (await JobCount(clientId)).ShouldBe(0);
    }

    [Fact]
    public async Task A_one_megabyte_title_is_a_clean_400_and_a_huge_body_is_refused_before_it_is_read()
    {
        var (clientId, http) = await NewClient();

        await ShouldBeValidationFailed(await Post(http, ("title", new string('a', 1_000_000))), "title");
        var huge = await http.PostAsync("/api/jobs", new StringContent("{\"title\":\"" + new string('a', 40_000_000) + "\"}", Encoding.UTF8, "application/json"));

        ((int)huge.StatusCode).ShouldBeInRange(400, 413);
        (await JobCount(clientId)).ShouldBe(0);
    }

    [Fact]
    public async Task Client_supplied_id_created_time_photo_count_and_bids_are_ignored()
    {
        var (clientId, http) = await NewClient();
        var forged = Guid.NewGuid();

        var response = await Post(http, ("id", forged), ("createdAt", "2001-01-01T00:00:00Z"), ("photoCount", 9), ("bids", new object[0]),
            ("clientId", Guid.NewGuid()), ("area", new { id = 1 }), ("trade", new { id = 99999 }));

        response.StatusCode.ShouldBe(HttpStatusCode.Created);
        var job = await Json(response);
        job.GetProperty("id").GetGuid().ShouldNotBe(forged);
        job.GetProperty("createdAt").GetDateTimeOffset().ShouldBeGreaterThan(DateTimeOffset.UtcNow.AddMinutes(-5));
        job.GetProperty("photoCount").GetInt32().ShouldBe(0);
        (await JobCount(clientId)).ShouldBe(1);
    }

    [Fact]
    public async Task BUG_0060_The_created_time_in_the_post_answer_is_the_one_read_back_later()
    {
        var (_, http) = await NewClient();

        var posted = await Json(await Post(http));
        var read = await Json(await http.GetAsync($"/api/jobs/{posted.GetProperty("id").GetGuid()}"));

        read.GetProperty("createdAt").GetDateTimeOffset().ShouldBe(posted.GetProperty("createdAt").GetDateTimeOffset());
    }

    // ---------- US-0058 AC3: home neighborhood, concurrency ----------

    [Fact]
    public async Task Six_parallel_first_posts_create_six_jobs_with_distinct_numbers_and_one_of_their_areas_as_home()
    {
        var r = await RefAsync();
        var (clientId, http) = await NewClient(homeArea: null);
        var areas = new[] { r.Hood, r.Hood2, r.Hood3, r.Hood, r.Hood2, r.Hood3 };

        var responses = await Task.WhenAll(areas.Select(a => Post(http, ("areaId", a))));

        responses.ShouldAllBe(x => x.StatusCode == HttpStatusCode.Created);
        var numbers = new List<int>();
        foreach (var x in responses) numbers.Add((await Json(x)).GetProperty("number").GetInt32());
        numbers.Distinct().Count().ShouldBe(6);
        (await JobCount(clientId)).ShouldBe(6);
        areas.ShouldContain((await HomeArea(clientId))!.Value);
        // The home neighborhood belongs to the job that was committed first (posts are serialized per client).
        var firstJobArea = await Db(db => db.Jobs.Where(j => j.ClientId == clientId).OrderBy(j => j.CreatedAt).ThenBy(j => j.Id).Select(j => j.AreaId).FirstAsync());
        (await HomeArea(clientId)).ShouldBe(firstJobArea);
    }

    [Fact]
    public async Task A_client_who_owes_a_rating_and_has_no_home_neighborhood_stays_without_one_after_the_409()
    {
        var (clientId, http) = await NewClient(homeArea: null);
        await AddJob(clientId, JobStatus.Done);

        var response = await Post(http);

        response.StatusCode.ShouldBe(HttpStatusCode.Conflict);
        (await Code(response)).ShouldBe("rating_pending");
        (await HomeArea(clientId)).ShouldBeNull();
        (await JobCount(clientId)).ShouldBe(1);
    }

    [Fact]
    public async Task Home_neighborhood_is_set_by_a_later_post_when_it_was_still_empty_even_if_the_client_has_older_jobs()
    {
        var r = await RefAsync();
        var (clientId, http) = await NewClient(homeArea: null);
        await AddJob(clientId); // an older job created without the API

        (await Post(http, ("areaId", r.Hood2))).StatusCode.ShouldBe(HttpStatusCode.Created);

        (await HomeArea(clientId)).ShouldBe(r.Hood2);
    }

    // ---------- US-0057 / US-0062: what the client's responses may contain ----------

    [Fact]
    public async Task List_and_job_never_contain_storage_paths_keys_or_the_worker_phone_and_the_list_has_no_photo_urls()
    {
        var (clientId, http) = await NewClient();
        var jobId = await AddJob(clientId);
        var path = await AddPhoto(http, jobId);
        var worker = await factory.SeedUserAsync(role: UserRole.Worker);
        var workerPhone = await Db(db => db.Users.Where(u => u.Id == worker).Select(u => u.Phone).SingleAsync());
        await Db(async db =>
        {
            db.Bids.Add(new Bid
            {
                Id = Guid.NewGuid(), JobId = jobId, WorkerId = worker, ArrivalWindowStart = DateTimeOffset.UtcNow.AddDays(1),
                ArrivalWindowEnd = DateTimeOffset.UtcNow.AddDays(1).AddHours(2), DiagnosticFee = 100, HourlyRate = 200, CreatedAt = DateTimeOffset.UtcNow,
            });
            await db.SaveChangesAsync();
            return 0;
        });

        var list = await (await http.GetAsync("/api/jobs/mine")).Content.ReadAsStringAsync();
        var single = await (await http.GetAsync($"/api/jobs/{jobId}")).Content.ReadAsStringAsync();

        foreach (var text in new[] { list, single })
        {
            text.ShouldNotContain(workerPhone.TrimStart('+'));
            text.ShouldNotContain("phone", Case.Insensitive);
            text.ShouldNotContain("storagePath", Case.Insensitive);
            text.ShouldNotContain("service", Case.Insensitive);
            text.ShouldNotContain("\"path\"", Case.Insensitive);
        }
        list.ShouldNotContain(path);
        using var listJson = JsonDocument.Parse(list);
        var item = listJson.RootElement.GetProperty("items")[0];
        item.GetProperty("photoCount").GetInt32().ShouldBe(1);
        item.GetProperty("photos").ValueKind.ShouldBe(JsonValueKind.Null);
    }

    [Fact]
    public async Task Photos_of_a_job_carry_only_id_url_and_expiry_and_the_url_lives_about_an_hour()
    {
        var (clientId, http) = await NewClient();
        var jobId = await AddJob(clientId);
        await AddPhoto(http, jobId);

        var job = await Json(await http.GetAsync($"/api/jobs/{jobId}"));

        var photo = job.GetProperty("photos")[0];
        photo.EnumerateObject().Select(p => p.Name).OrderBy(x => x).ToArray().ShouldBe(["expiresAt", "id", "url"]);
        photo.GetProperty("expiresAt").GetDateTimeOffset().ShouldBeInRange(DateTimeOffset.UtcNow.AddMinutes(55), DateTimeOffset.UtcNow.AddMinutes(65));
    }

    [Fact]
    public async Task Photos_come_back_in_the_order_they_were_confirmed_and_survive_the_job_leaving_Open()
    {
        var (clientId, http) = await NewClient();
        var jobId = await AddJob(clientId);
        var paths = new List<string>();
        for (var i = 0; i < 3; i++) paths.Add(await AddPhoto(http, jobId, "image/png"));
        await Db(db => db.Jobs.Where(j => j.Id == jobId).ExecuteUpdateAsync(s => s.SetProperty(j => j.Status, JobStatus.Assigned)));

        var job = await Json(await http.GetAsync($"/api/jobs/{jobId}"));

        job.GetProperty("photos").EnumerateArray().Select(p => p.GetProperty("url").GetString()!)
            .Select(u => paths.FindIndex(u.Contains)).ToArray().ShouldBe([0, 1, 2]);
    }

    // ---------- US-0063 / US-0064: photo attacks ----------

    [Fact]
    public async Task Confirming_an_empty_object_is_refused_and_deleted()
    {
        var (clientId, http) = await NewClient();
        var jobId = await AddJob(clientId);
        var (path, _) = await RequestUpload(http, jobId);
        factory.Blobs.SimulateUpload(JobPhotoRules.Bucket, path, "image/jpeg", 0);

        await ShouldBeValidationFailed(await Confirm(http, jobId, path), "path");

        (await PhotoCount(jobId)).ShouldBe(0);
        factory.Blobs.Deleted.ShouldContain($"{JobPhotoRules.Bucket}/{path}");
    }

    [Theory]
    [InlineData("UPPER")]  // upper case hex
    [InlineData("EXT")]    // upper case extension
    [InlineData("NEWLINE")]
    [InlineData("SPACE")]
    [InlineData("DOUBLESLASH")]
    [InlineData("BACKSLASH")]
    [InlineData("TRAVERSAL")]
    [InlineData("OTHERJOB")]
    [InlineData("SHORTHEX")]
    [InlineData("NOEXT")]
    [InlineData("BADEXT")]
    [InlineData("URLENCODED")]
    [InlineData("BUCKETPREFIX")]
    [InlineData("EMPTY")]
    public async Task Malformed_or_foreign_paths_are_400_naming_path_and_nothing_is_deleted_or_attached(string kind)
    {
        var (clientId, http) = await NewClient();
        var jobId = await AddJob(clientId);
        var otherJob = await AddJob(clientId);
        var (real, _) = await RequestUpload(http, jobId);
        var hex = real.Split('/')[2].Split('.')[0];
        var path = kind switch
        {
            "UPPER" => $"jobs/{jobId}/{hex.ToUpperInvariant()}.jpg",
            "EXT" => $"jobs/{jobId}/{hex}.JPG",
            "NEWLINE" => real + "\n",
            "SPACE" => " " + real,
            "DOUBLESLASH" => $"jobs/{jobId}//{hex}.jpg",
            "BACKSLASH" => $"jobs\\{jobId}\\{hex}.jpg",
            "TRAVERSAL" => $"jobs/{jobId}/../{otherJob}/{hex}.jpg",
            "OTHERJOB" => $"jobs/{otherJob}/{hex}.jpg",
            "SHORTHEX" => $"jobs/{jobId}/{hex[..31]}.jpg",
            "NOEXT" => $"jobs/{jobId}/{hex}",
            "BADEXT" => $"jobs/{jobId}/{hex}.svg",
            "URLENCODED" => $"jobs/{jobId}/%2e%2e/{hex}.jpg",
            "BUCKETPREFIX" => $"job-photos/{real}",
            _ => "",
        };
        foreach (var candidate in new[] { path, real })
            factory.Blobs.SimulateUpload(JobPhotoRules.Bucket, candidate, "application/pdf", 10); // would be deleted if the path were trusted
        var deleted = factory.Blobs.Deleted.Count;

        await ShouldBeValidationFailed(await Confirm(http, jobId, path), "path");

        (await PhotoCount(jobId)).ShouldBe(0);
        factory.Blobs.Deleted.Count.ShouldBe(deleted);
    }

    [Fact]
    public async Task A_path_that_belongs_to_another_clients_photo_cannot_be_used_to_delete_or_steal_it()
    {
        var (anaId, ana) = await NewClient();
        var (milanId, milan) = await NewClient();
        var anaJob = await AddJob(anaId);
        var milanJob = await AddJob(milanId);
        var anaPath = await AddPhoto(ana, anaJob);
        var deleted = factory.Blobs.Deleted.Count;

        await ShouldBeValidationFailed(await Confirm(milan, milanJob, anaPath), "path");
        (await Confirm(milan, anaJob, anaPath)).StatusCode.ShouldBe(HttpStatusCode.NotFound);

        (await PhotoCount(anaJob)).ShouldBe(1);
        (await PhotoCount(milanJob)).ShouldBe(0);
        factory.Blobs.Deleted.Count.ShouldBe(deleted);
        factory.Blobs.Infos.ContainsKey($"{JobPhotoRules.Bucket}/{anaPath}").ShouldBeTrue();
    }

    [Fact]
    public async Task Confirm_ignores_extra_body_fields_that_try_to_pick_another_job_or_client()
    {
        var (aId, a) = await NewClient();
        var (bId, _) = await NewClient();
        var jobA = await AddJob(aId);
        var jobB = await AddJob(bId);
        var (path, _) = await RequestUpload(a, jobA);
        factory.Blobs.SimulateUpload(JobPhotoRules.Bucket, path, "image/jpeg", 100);

        var response = await a.PostAsJsonAsync($"/api/jobs/{jobA}/photos", new { path, jobId = jobB, clientId = bId, storagePath = "x" });

        response.StatusCode.ShouldBe(HttpStatusCode.Created);
        (await PhotoCount(jobA)).ShouldBe(1);
        (await PhotoCount(jobB)).ShouldBe(0);
    }

    [Theory]
    [InlineData("{}")]
    [InlineData("""{"path":null}""")]
    [InlineData("""{"path":123}""")]
    [InlineData("""{"path":["a"]}""")]
    [InlineData("null")]
    [InlineData("[]")]
    [InlineData("")]
    public async Task Confirm_with_a_missing_or_wrong_typed_path_is_400_never_500(string body)
    {
        var (clientId, http) = await NewClient();
        var jobId = await AddJob(clientId);

        var response = await http.PostAsync($"/api/jobs/{jobId}/photos", new StringContent(body, Encoding.UTF8, "application/json"));

        await ShouldBeValidationFailed(response);
    }

    [Theory]
    [InlineData("{}")]
    [InlineData("""{"contentType":"image/jpeg","sizeBytes":"abc"}""")]
    [InlineData("""{"contentType":"image/jpeg","sizeBytes":99999999999999999999}""")]
    [InlineData("""{"contentType":["image/jpeg"],"sizeBytes":5}""")]
    [InlineData("null")]
    [InlineData("[]")]
    public async Task Upload_url_with_a_missing_or_wrong_typed_body_is_400_never_500_and_issues_nothing(string body)
    {
        var (clientId, http) = await NewClient();
        var jobId = await AddJob(clientId);
        var issued = factory.Blobs.IssuedUploads.Count;

        var response = await http.PostAsync($"/api/jobs/{jobId}/photos/upload-url", new StringContent(body, Encoding.UTF8, "application/json"));

        await ShouldBeValidationFailed(response);
        factory.Blobs.IssuedUploads.Count.ShouldBe(issued);
    }

    [Theory]
    [InlineData("image/jpeg; charset=utf-8", "jpg")]
    [InlineData(" Image/PNG ", "png")]
    [InlineData("image/jpeg, text/html", null)]
    [InlineData("image/jpeg\r\nX-Evil: 1", null)]
    [InlineData("image/jpegx", null)]
    [InlineData("text/html;image/jpeg", null)]
    public async Task Content_type_is_matched_exactly_after_removing_parameters(string type, string? extension)
    {
        var (clientId, http) = await NewClient();
        var jobId = await AddJob(clientId);

        var response = await http.PostAsJsonAsync($"/api/jobs/{jobId}/photos/upload-url", new { contentType = type, sizeBytes = 1000 });

        if (extension is null) await ShouldBeValidationFailed(response, "contentType");
        else
        {
            response.StatusCode.ShouldBe(HttpStatusCode.OK);
            (await Json(response)).GetProperty("path").GetString().ShouldEndWith("." + extension);
        }
    }

    [Fact]
    public async Task Twelve_parallel_confirms_and_twelve_parallel_url_requests_end_with_exactly_5_photos()
    {
        var (clientId, http) = await NewClient();
        var jobId = await AddJob(clientId);
        var paths = new List<string>();
        for (var i = 0; i < 12; i++)
        {
            var (path, _) = await RequestUpload(http, jobId);
            factory.Blobs.SimulateUpload(JobPhotoRules.Bucket, path, "image/jpeg", 100);
            paths.Add(path);
        }

        var confirms = paths.Select(p => Confirm(http, jobId, p));
        var urls = Enumerable.Range(0, 12).Select(_ => http.PostAsJsonAsync($"/api/jobs/{jobId}/photos/upload-url", new { contentType = "image/jpeg", sizeBytes = 100 }));
        var all = await Task.WhenAll(confirms.Concat(urls));

        all.Take(12).Count(r => r.StatusCode == HttpStatusCode.Created).ShouldBe(5);
        all.Take(12).Count(r => r.StatusCode == HttpStatusCode.Conflict).ShouldBe(7);
        all.ShouldAllBe(r => (int)r.StatusCode < 500);
        (await PhotoCount(jobId)).ShouldBe(5);
        await Code(await http.PostAsJsonAsync($"/api/jobs/{jobId}/photos/upload-url", new { contentType = "image/jpeg", sizeBytes = 100 })).ContinueWith(t => t.Result.ShouldBe("photo_limit_reached"));
    }

    [Fact]
    public async Task Eight_parallel_confirms_of_the_same_path_make_one_photo_and_all_answer_with_it()
    {
        var (clientId, http) = await NewClient();
        var jobId = await AddJob(clientId);
        var (path, _) = await RequestUpload(http, jobId);
        factory.Blobs.SimulateUpload(JobPhotoRules.Bucket, path, "image/jpeg", 100);

        var responses = await Task.WhenAll(Enumerable.Range(0, 8).Select(_ => Confirm(http, jobId, path)));

        responses.ShouldAllBe(r => r.StatusCode == HttpStatusCode.Created);
        var ids = new HashSet<Guid>();
        foreach (var r in responses) ids.Add((await Json(r)).GetProperty("id").GetGuid());
        ids.Count.ShouldBe(1);
        (await PhotoCount(jobId)).ShouldBe(1);
    }

    [Fact]
    public async Task Confirming_an_already_attached_photo_still_works_at_the_limit_but_a_new_path_does_not()
    {
        var (clientId, http) = await NewClient();
        var jobId = await AddJob(clientId);
        var (extra, _) = await RequestUpload(http, jobId);
        factory.Blobs.SimulateUpload(JobPhotoRules.Bucket, extra, "image/jpeg", 100);
        string last = "";
        for (var i = 0; i < 5; i++) last = await AddPhoto(http, jobId);

        (await Confirm(http, jobId, last)).StatusCode.ShouldBe(HttpStatusCode.Created);
        (await Confirm(http, jobId, extra)).StatusCode.ShouldBe(HttpStatusCode.Conflict);
        (await PhotoCount(jobId)).ShouldBe(5);
    }

    [Fact]
    public async Task A_job_that_stops_being_open_after_the_url_was_issued_cannot_confirm_and_the_file_is_not_attached()
    {
        var (clientId, http) = await NewClient();
        var jobId = await AddJob(clientId);
        var (path, _) = await RequestUpload(http, jobId);
        factory.Blobs.SimulateUpload(JobPhotoRules.Bucket, path, "image/jpeg", 100);
        await Db(db => db.Jobs.Where(j => j.Id == jobId).ExecuteUpdateAsync(s => s.SetProperty(j => j.Status, JobStatus.Cancelled)));

        var response = await Confirm(http, jobId, path);

        response.StatusCode.ShouldBe(HttpStatusCode.Conflict);
        (await Code(response)).ShouldBe("job_not_open");
        (await PhotoCount(jobId)).ShouldBe(0);
    }

    [Fact]
    public async Task Photo_endpoints_for_a_missing_job_or_malformed_id_never_500()
    {
        var (_, http) = await NewClient();

        foreach (var id in new[] { Guid.Empty.ToString(), Guid.NewGuid().ToString() })
        {
            (await http.PostAsJsonAsync($"/api/jobs/{id}/photos/upload-url", new { contentType = "image/jpeg", sizeBytes = 5 })).StatusCode.ShouldBe(HttpStatusCode.NotFound);
            (await http.PostAsJsonAsync($"/api/jobs/{id}/photos", new { path = "x" })).StatusCode.ShouldBe(HttpStatusCode.NotFound);
            (await http.GetAsync($"/api/jobs/{id}")).StatusCode.ShouldBe(HttpStatusCode.NotFound);
        }
        foreach (var id in new[] { "abc", "1", "%00", "' OR 1=1", new string('a', 5000) })
        {
            ((int)(await http.PostAsJsonAsync($"/api/jobs/{Uri.EscapeDataString(id)}/photos/upload-url", new { contentType = "image/jpeg", sizeBytes = 5 })).StatusCode)
                .ShouldBeInRange(400, 404);
            ((int)(await http.GetAsync($"/api/jobs/{Uri.EscapeDataString(id)}")).StatusCode).ShouldBeInRange(400, 404);
        }
    }

    // ---------- storage failures ----------

    private sealed class MissingObjectStorage(FakeBlobStorage inner, HashSet<string> missing) : IBlobStorage
    {
        public Task<string> UploadAsync(string bucket, string path, Stream content, string contentType, CancellationToken ct = default) =>
            inner.UploadAsync(bucket, path, content, contentType, ct);

        /// <summary>Like Supabase Storage: signing an object that no longer exists is a 400.</summary>
        public Task<string> GetSignedUrlAsync(string bucket, string path, TimeSpan lifetime, CancellationToken ct = default) =>
            missing.Contains(path) ? throw new HttpRequestException("Storage answered 400 (object not found).") : inner.GetSignedUrlAsync(bucket, path, lifetime, ct);

        public Task DeleteAsync(string bucket, string path, CancellationToken ct = default) => inner.DeleteAsync(bucket, path, ct);
        public Task<SignedUpload> CreateSignedUploadUrlAsync(string bucket, string path, CancellationToken ct = default) => inner.CreateSignedUploadUrlAsync(bucket, path, ct);
        public Task<BlobInfo?> GetInfoAsync(string bucket, string path, CancellationToken ct = default) => inner.GetInfoAsync(bucket, path, ct);
        public Task<byte[]?> ReadHeadAsync(string bucket, string path, int count, CancellationToken ct = default) => inner.ReadHeadAsync(bucket, path, count, ct);
    }

    [Fact]
    public async Task BUG_0057_One_photo_whose_file_is_gone_from_storage_does_not_make_the_whole_request_page_fail()
    {
        var (clientId, http) = await NewClient();
        var jobId = await AddJob(clientId);
        var good = await AddPhoto(http, jobId);
        var gone = await AddPhoto(http, jobId);
        var failing = factory.WithWebHostBuilder(b => b.ConfigureServices(s =>
        {
            s.RemoveAll<IBlobStorage>();
            s.AddSingleton<IBlobStorage>(new MissingObjectStorage(factory.Blobs, [gone]));
        }));
        var client = failing.CreateClient();
        client.DefaultRequestHeaders.Authorization = http.DefaultRequestHeaders.Authorization;

        var response = await client.GetAsync($"/api/jobs/{jobId}");

        response.StatusCode.ShouldBe(HttpStatusCode.OK);
        var job = await Json(response);
        job.GetProperty("title").GetString().ShouldNotBeNullOrEmpty();
        job.GetProperty("photos").EnumerateArray().Select(p => p.GetProperty("url").GetString()!).ShouldContain(u => u.Contains(good));
        job.GetProperty("photos").EnumerateArray().Select(p => p.GetProperty("url").GetString()!).ShouldNotContain(u => u.Contains(gone));
    }
}
