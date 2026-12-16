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
/// QA (api) adversarial checks for US-0022 to US-0027 that the story tests in US_0022_to_0027_ProfileTests do not cover:
/// raw JSON bodies, control characters, stored-as-sent strings, huge inputs, races, and what a failed save leaves behind.
/// </summary>
public class US_0022_to_0027_QaAdversarialTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    private int[] _trades = [];
    private int[] _hoods = [];
    private int _municipality;

    private async Task Ref()
    {
        if (_trades.Length > 0) return;
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        _trades = await db.Trades.OrderBy(t => t.Id).Select(t => t.Id).ToArrayAsync();
        var hoods = await db.Areas.Where(a => a.Kind == AreaKind.Neighborhood).OrderBy(a => a.Id).ToListAsync();
        _hoods = hoods.Select(h => h.Id).ToArray();
        _municipality = hoods[0].ParentId!.Value;
    }

    private (Guid Id, string Phone, HttpClient Client) NewCaller()
    {
        var id = Guid.NewGuid();
        var phone = "38168" + Random.Shared.NextInt64(1_000_000, 9_999_999);
        return (id, phone, factory.ClientFor(id, phone));
    }

    private static Task<HttpResponseMessage> Raw(HttpClient c, string json) =>
        c.PutAsync("/api/me", new StringContent(json, Encoding.UTF8, "application/json"));

    private static Task<HttpResponseMessage> Put(HttpClient c, object body) => c.PutAsJsonAsync("/api/me", body);

    private static async Task<JsonElement> Json(HttpResponseMessage r) =>
        JsonDocument.Parse(await r.Content.ReadAsStringAsync()).RootElement.Clone();

    private async Task<T> Db<T>(Func<AppDbContext, Task<T>> read)
    {
        using var scope = factory.Services.CreateScope();
        return await read(scope.ServiceProvider.GetRequiredService<AppDbContext>());
    }

    private Task<bool> HasUser(Guid id) => Db(db => db.Users.AnyAsync(u => u.Id == id));

    private async Task<(Guid Id, HttpClient Client)> Worker(int[]? trades = null, int[]? areas = null)
    {
        await Ref();
        var (id, _, client) = NewCaller();
        (await Put(client, new { role = "worker", name = "Marko Jovanović", tradeIds = trades ?? [_trades[0]], areaIds = areas ?? [_hoods[0]] }))
            .StatusCode.ShouldBe(HttpStatusCode.OK);
        return (id, client);
    }

    private Task Approve(Guid id) => Db(async db =>
    {
        await db.WorkerProfiles.Where(p => p.UserId == id).ExecuteUpdateAsync(s => s.SetProperty(p => p.ApprovedAt, DateTimeOffset.UtcNow));
        return 0;
    });

    // ---------- US-0022 AC3/AC4: bodies the API must reject cleanly ----------

    [Theory]
    [InlineData("{\"role\":\"client\",\"name\":123}")]
    [InlineData("{\"role\":\"client\",\"name\":[\"Ana\"]}")]
    [InlineData("{\"role\":5,\"name\":\"Ana\"}")]
    [InlineData("{\"role\":\"worker\",\"name\":\"Marko\",\"tradeIds\":\"1\",\"areaIds\":[1]}")]
    [InlineData("{\"role\":\"worker\",\"name\":\"Marko\",\"tradeIds\":[1,null],\"areaIds\":[1]}")]
    [InlineData("{\"role\":\"worker\",\"name\":\"Marko\",\"tradeIds\":[1.5],\"areaIds\":[1]}")]
    [InlineData("{\"role\":\"worker\",\"name\":\"Marko\",\"tradeIds\":[1],\"areaIds\":[99999999999]}")]
    [InlineData("{\"role\":\"worker\",\"name\":\"Marko\",\"bio\":5,\"tradeIds\":[1],\"areaIds\":[1]}")]
    [InlineData("[1]")]
    [InlineData("null")]
    [InlineData("not json")]
    public async Task Wrong_json_types_and_malformed_bodies_are_400_validation_failed_and_create_nothing(string json)
    {
        var (id, _, client) = NewCaller();
        var response = await Raw(client, json);
        response.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        (await Json(response)).GetProperty("code").GetString().ShouldBe("validation_failed");
        (await HasUser(id)).ShouldBeFalse();
    }

    [Fact]
    public async Task Null_and_omitted_sets_are_the_same_and_empty_string_role_is_refused()
    {
        var (id, _, client) = NewCaller();
        var response = await Raw(client, "{\"role\":\"worker\",\"name\":\"Marko\",\"tradeIds\":null,\"areaIds\":null}");
        response.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        var errors = (await Json(response)).GetProperty("errors").EnumerateObject().Select(p => p.Name).OrderBy(x => x).ToArray();
        errors.ShouldBe(["areaIds", "tradeIds"]);
        (await Raw(client, "{\"role\":\"\",\"name\":\"Marko\"}")).StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        (await HasUser(id)).ShouldBeFalse();
    }

    [Fact]
    public async Task Client_sending_empty_bio_or_empty_arrays_is_still_400()
    {
        foreach (var (json, field) in new[]
        {
            ("{\"role\":\"client\",\"name\":\"Ana\",\"bio\":\"\"}", "bio"),
            ("{\"role\":\"client\",\"name\":\"Ana\",\"tradeIds\":[]}", "tradeIds"),
            ("{\"role\":\"client\",\"name\":\"Ana\",\"areaIds\":[]}", "areaIds"),
        })
        {
            var (id, _, client) = NewCaller();
            var response = await Raw(client, json);
            response.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
            (await Json(response)).GetProperty("errors").EnumerateObject().Select(p => p.Name).ShouldBe([field]);
            (await HasUser(id)).ShouldBeFalse();
        }
    }

    [Fact]
    public async Task Client_sending_null_worker_fields_is_a_normal_create()
    {
        var (_, _, client) = NewCaller();
        (await Raw(client, "{\"role\":\"client\",\"name\":\"Ana\",\"bio\":null,\"tradeIds\":null,\"areaIds\":null}"))
            .StatusCode.ShouldBe(HttpStatusCode.OK);
    }

    [Fact]
    public async Task Role_is_matched_ignoring_case_and_padding_but_never_admin()
    {
        var (_, _, a) = NewCaller();
        (await Raw(a, "{\"role\":\" CLIENT \",\"name\":\"Ana\"}")).StatusCode.ShouldBe(HttpStatusCode.OK);
        var (id, _, b) = NewCaller();
        (await Raw(b, "{\"role\":\"Admin\",\"name\":\"Ana\"}")).StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        (await HasUser(id)).ShouldBeFalse();
    }

    // ---------- US-0022 edge cases: name ----------

    [Theory]
    [InlineData("Ana\\u0000Mar")]
    [InlineData("\\u0000\\u0000")]
    public async Task Name_with_a_nul_character_is_a_400_not_a_500(string escaped)
    {
        var (id, _, client) = NewCaller();
        var response = await Raw(client, "{\"role\":\"client\",\"name\":\"" + escaped + "\"}");
        response.StatusCode.ShouldBe(HttpStatusCode.BadRequest); // BUG-0046: answers 500 server_error
        (await HasUser(id)).ShouldBeFalse();
    }

    [Fact]
    public async Task Bio_with_a_nul_character_is_a_400_not_a_500_and_creates_nothing()
    {
        await Ref();
        var (id, _, client) = NewCaller();
        var response = await Raw(client, "{\"role\":\"worker\",\"name\":\"Marko\",\"bio\":\"x\\u0000y\",\"tradeIds\":[" + _trades[0] + "],\"areaIds\":[" + _hoods[0] + "]}");
        response.StatusCode.ShouldBe(HttpStatusCode.BadRequest); // BUG-0046: answers 500 server_error
        (await HasUser(id)).ShouldBeFalse();
    }

    [Fact]
    public async Task Name_made_only_of_zero_width_or_control_characters_beside_one_letter_is_refused()
    {
        // "a" + zero-width space looks like one character; "\n\n" + "ab" has a line break inside the name.
        foreach (var json in new[] { "\"a\\u200B\"", "\"\\u200B\\u200Bab\"", "\"Ana\\nMar\"" })
        {
            var (id, _, client) = NewCaller();
            var response = await Raw(client, "{\"role\":\"client\",\"name\":" + json + "}");
            response.StatusCode.ShouldBe(HttpStatusCode.BadRequest, json); // BUG-0047: accepted and stored
            (await HasUser(id)).ShouldBeFalse(json);
        }
    }

    [Theory]
    [InlineData("Ana\\tMar")]
    [InlineData("Ana\\u0007Mar")]
    [InlineData("An\\uFEFFa")]
    [InlineData("An\\u200Da")]
    public async Task Name_with_a_tab_control_or_format_character_inside_is_refused(string escaped)
    {
        var (id, _, client) = NewCaller();
        var response = await Raw(client, "{\"role\":\"client\",\"name\":\"" + escaped + "\"}");
        response.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        (await HasUser(id)).ShouldBeFalse();
    }

    [Theory]
    [InlineData("Đorđe Šćepanović-O'Neil")]
    [InlineData("Жељко Ђукић")]
    [InlineData("Ana 😀")]
    public async Task Names_with_serbian_letters_apostrophe_hyphen_space_and_emoji_still_pass(string name)
    {
        var (_, _, client) = NewCaller();
        var response = await Raw(client, "{\"role\":\"client\",\"name\":\"" + name + "\"}");
        response.StatusCode.ShouldBe(HttpStatusCode.OK);
    }

    [Fact]
    public async Task Bio_with_other_control_characters_is_a_400_but_newlines_and_tabs_pass()
    {
        await Ref();
        var (id, _, client) = NewCaller();
        var body = "{\"role\":\"worker\",\"name\":\"Marko\",\"bio\":\"BIO\",\"tradeIds\":[" + _trades[0] + "],\"areaIds\":[" + _hoods[0] + "]}";
        var bad = await Raw(client, body.Replace("BIO", "x\\u0007y"));
        bad.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        (await HasUser(id)).ShouldBeFalse();
        var ok = await Raw(client, body.Replace("BIO", "line1\\nline2\\tend"));
        ok.StatusCode.ShouldBe(HttpStatusCode.OK);
    }

    [Fact]
    public async Task Non_breaking_spaces_around_a_name_are_trimmed()
    {
        var (_, _, client) = NewCaller();
        var response = await Raw(client, "{\"role\":\"client\",\"name\":\"\\u00A0 Ana\\u00A0\"}");
        response.StatusCode.ShouldBe(HttpStatusCode.OK);
        (await Json(response)).GetProperty("name").GetString().ShouldBe("Ana");
    }

    [Theory]
    [InlineData("Ana'; DROP TABLE app.users;--")]
    [InlineData("<script>alert(1)</script>")]
    [InlineData("Robert'); DELETE FROM app.worker_profiles; --")]
    [InlineData("李雷")]
    public async Task Injection_looking_names_are_stored_and_returned_verbatim(string name)
    {
        var (id, _, client) = NewCaller();
        (await Put(client, new { role = "client", name })).StatusCode.ShouldBe(HttpStatusCode.OK);
        (await Json(await client.GetAsync("/api/me"))).GetProperty("name").GetString().ShouldBe(name);
        (await Db(db => db.Users.CountAsync())).ShouldBeGreaterThan(0);
        (await HasUser(id)).ShouldBeTrue();
    }

    [Fact]
    public async Task Injection_looking_bio_is_stored_and_returned_verbatim_with_line_breaks()
    {
        await Ref();
        var bio = "Prvi red\n<b>x</b> '; DROP TABLE app.worker_profiles;--";
        var (_, _, client) = NewCaller();
        var response = await Put(client, new { role = "worker", name = "Marko", bio, tradeIds = new[] { _trades[0] }, areaIds = new[] { _hoods[0] } });
        response.StatusCode.ShouldBe(HttpStatusCode.OK);
        (await Json(await client.GetAsync("/api/me"))).GetProperty("worker").GetProperty("bio").GetString().ShouldBe(bio);
    }

    [Fact]
    public async Task Bio_of_500_emoji_passes_and_501_fails_and_padding_does_not_count()
    {
        await Ref();
        object Body(string bio) => new { role = "worker", name = "Marko", bio, tradeIds = new[] { _trades[0] }, areaIds = new[] { _hoods[0] } };
        (await Put(NewCaller().Client, Body(string.Concat(Enumerable.Repeat("😀", 500))))).StatusCode.ShouldBe(HttpStatusCode.OK);
        (await Put(NewCaller().Client, Body(string.Concat(Enumerable.Repeat("😀", 501))))).StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        (await Put(NewCaller().Client, Body("  " + new string('š', 500) + "  "))).StatusCode.ShouldBe(HttpStatusCode.OK);
    }

    [Fact]
    public async Task Whitespace_only_bio_is_stored_as_no_bio()
    {
        var (_, client) = await Worker();
        var me = await Json(await Put(client, new { name = "Marko", bio = "   " }));
        me.GetProperty("worker").GetProperty("bio").ValueKind.ShouldBe(JsonValueKind.Null);
    }

    // ---------- size limits ----------

    [Fact]
    public async Task More_than_500_distinct_ids_is_400_and_many_duplicates_collapse()
    {
        await Ref();
        var (id, _, client) = NewCaller();
        var many = string.Join(",", Enumerable.Range(1, 600));
        (await Raw(client, "{\"role\":\"worker\",\"name\":\"Marko\",\"tradeIds\":[" + many + "],\"areaIds\":[" + _hoods[0] + "]}"))
            .StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        (await HasUser(id)).ShouldBeFalse();

        var dups = string.Join(",", Enumerable.Repeat(_trades[0], 5000));
        var ok = await Raw(client, "{\"role\":\"worker\",\"name\":\"Marko\",\"tradeIds\":[" + dups + "],\"areaIds\":[" + _hoods[0] + "]}");
        ok.StatusCode.ShouldBe(HttpStatusCode.OK);
        (await Json(ok)).GetProperty("worker").GetProperty("trades").GetArrayLength().ShouldBe(1);
    }

    [Fact]
    public async Task A_huge_bio_is_refused_without_a_server_error()
    {
        await Ref();
        var (id, _, client) = NewCaller();
        var response = await Raw(client, "{\"role\":\"worker\",\"name\":\"Marko\",\"bio\":\"" + new string('a', 3_000_000) + "\",\"tradeIds\":[" + _trades[0] + "],\"areaIds\":[" + _hoods[0] + "]}");
        ((int)response.StatusCode).ShouldBeInRange(400, 413);
        (await HasUser(id)).ShouldBeFalse();
    }

    // ---------- US-0022 AC5: blocked, concurrency ----------

    [Fact]
    public async Task Blocked_caller_without_a_profile_cannot_create_one()
    {
        await Ref();
        var id = Guid.NewGuid();
        await factory.SeedUserAsync(id, blockedAt: DateTimeOffset.UtcNow.AddDays(-1));
        var client = factory.ClientFor(id, "38168" + Random.Shared.NextInt64(1_000_000, 9_999_999));
        var response = await Put(client, new { name = "Hack Hack", role = "client" });
        response.StatusCode.ShouldBe(HttpStatusCode.Forbidden);
        (await Json(response)).GetProperty("code").GetString().ShouldBe("user_blocked");
        (await Json(await client.GetAsync("/api/me"))).GetProperty("code").GetString().ShouldBe("user_blocked");
    }

    [Fact]
    public async Task Two_first_calls_with_different_roles_give_one_profile_and_one_400_naming_role()
    {
        await Ref();
        for (var round = 0; round < 3; round++)
        {
            var (id, _, client) = NewCaller();
            var a = Put(client, new { role = "client", name = "Race One" });
            var b = Put(client, new { role = "worker", name = "Race Two", tradeIds = new[] { _trades[0] }, areaIds = new[] { _hoods[0] } });
            var responses = await Task.WhenAll(a, b);

            responses.Count(r => r.StatusCode == HttpStatusCode.OK).ShouldBe(1);
            var failed = responses.Single(r => r.StatusCode != HttpStatusCode.OK);
            failed.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
            (await Json(failed)).GetProperty("errors").EnumerateObject().Select(p => p.Name).ShouldBe(["role"]);
            (await Db(db => db.Users.CountAsync(u => u.Id == id))).ShouldBe(1);
            var role = await Db(db => db.Users.Where(u => u.Id == id).Select(u => u.Role).SingleAsync());
            (await Db(db => db.WorkerProfiles.CountAsync(p => p.UserId == id))).ShouldBe(role == UserRole.Worker ? 1 : 0);
        }
    }

    [Fact]
    public async Task Two_devices_saving_different_coverage_at_once_end_with_exactly_one_of_them()
    {
        await Ref();
        for (var round = 0; round < 3; round++)
        {
            var (id, client) = await Worker(trades: [_trades[0]], areas: [_hoods[0]]);
            var setA = new[] { _hoods[1], _hoods[2] };
            var setB = new[] { _hoods[3], _hoods[4], _hoods[5] };
            var responses = await Task.WhenAll(
                Put(client, new { name = "Marko", areaIds = setA, tradeIds = new[] { _trades[1] } }),
                Put(client, new { name = "Marko", areaIds = setB, tradeIds = new[] { _trades[2] } }));
            responses.ShouldAllBe(r => r.StatusCode == HttpStatusCode.OK);

            var areas = (await Db(db => db.WorkerAreas.Where(w => w.WorkerId == id).Select(w => w.AreaId).ToListAsync())).OrderBy(x => x).ToArray();
            var trades = await Db(db => db.WorkerTrades.Where(w => w.WorkerId == id).Select(w => w.TradeId).ToListAsync());
            var aWon = areas.SequenceEqual(setA.OrderBy(x => x));
            var bWon = areas.SequenceEqual(setB.OrderBy(x => x));
            (aWon ^ bWon).ShouldBeTrue("coverage must be exactly one of the two sets, never a mix");
            trades.ShouldBe([aWon ? _trades[1] : _trades[2]]);
        }
    }

    // ---------- US-0027: re-approval, failed saves ----------

    [Fact]
    public async Task Failed_saves_of_every_kind_leave_name_bio_sets_and_approval_untouched()
    {
        await Ref();
        var (id, client) = await Worker(trades: [_trades[0]], areas: [_hoods[0]]);
        await Put(client, new { name = "Marko Jovanović", bio = "Stari bio" });
        await Approve(id);

        var bad = new object[]
        {
            new { name = "Novo", bio = "Novi", tradeIds = new[] { _trades[1], 99999 }, areaIds = new[] { _hoods[1] } },
            new { name = "Novo", bio = "Novi", tradeIds = new[] { _trades[1] }, areaIds = new[] { _hoods[1], 99999 } },
            new { name = "Novo", bio = "Novi", tradeIds = new[] { _trades[1] }, areaIds = new[] { _hoods[1], _municipality } },
            new { name = "Novo", bio = "Novi", tradeIds = new int[0], areaIds = new[] { _hoods[1] } },
            new { name = "Novo", bio = new string('a', 501), tradeIds = new[] { _trades[1] }, areaIds = new[] { _hoods[1] } },
            new { name = "N", bio = "Novi", tradeIds = new[] { _trades[1] }, areaIds = new[] { _hoods[1] } },
            new { name = "Novo", bio = "Novi", role = "client", tradeIds = new[] { _trades[1] }, areaIds = new[] { _hoods[1] } },
        };
        foreach (var body in bad)
            (await Put(client, body)).StatusCode.ShouldBe(HttpStatusCode.BadRequest);

        var me = await Json(await client.GetAsync("/api/me"));
        me.GetProperty("name").GetString().ShouldBe("Marko Jovanović");
        var worker = me.GetProperty("worker");
        worker.GetProperty("bio").GetString().ShouldBe("Stari bio");
        worker.GetProperty("approved").GetBoolean().ShouldBeTrue();
        worker.GetProperty("trades").EnumerateArray().Select(t => t.GetProperty("id").GetInt32()).ShouldBe([_trades[0]]);
        worker.GetProperty("areas").EnumerateArray().Select(t => t.GetProperty("id").GetInt32()).ShouldBe([_hoods[0]]);
        (await Db(db => db.WorkerTrades.CountAsync(w => w.WorkerId == id))).ShouldBe(1);
        (await Db(db => db.WorkerAreas.CountAsync(w => w.WorkerId == id))).ShouldBe(1);
    }

    [Fact]
    public async Task Body_that_sets_approved_cannot_approve_a_pending_worker_or_keep_a_changed_one_approved()
    {
        await Ref();
        var (id, client) = await Worker(trades: [_trades[0]], areas: [_hoods[0]]);
        var pending = await Json(await Raw(client, "{\"name\":\"Marko\",\"approved\":true,\"approvedAt\":\"2020-01-01T00:00:00Z\"}"));
        pending.GetProperty("worker").GetProperty("approved").GetBoolean().ShouldBeFalse();

        await Approve(id);
        var changed = await Json(await Raw(client, "{\"name\":\"Marko\",\"approved\":true,\"approvedAt\":\"2020-01-01T00:00:00Z\",\"areaIds\":[" + _hoods[1] + "]}"));
        changed.GetProperty("worker").GetProperty("approved").GetBoolean().ShouldBeFalse();
    }

    [Fact]
    public async Task Re_approval_reset_is_idempotent_and_a_second_identical_save_does_not_matter()
    {
        await Ref();
        var (id, client) = await Worker(trades: [_trades[0]], areas: [_hoods[0]]);
        await Approve(id);
        var body = new { name = "Marko", tradeIds = new[] { _trades[0], _trades[1] } };
        (await Json(await Put(client, body))).GetProperty("worker").GetProperty("approved").GetBoolean().ShouldBeFalse();
        (await Json(await Put(client, body))).GetProperty("worker").GetProperty("approved").GetBoolean().ShouldBeFalse();
        (await Db(db => db.WorkerTrades.CountAsync(w => w.WorkerId == id))).ShouldBe(2);
    }

    [Fact]
    public async Task Narrowing_coverage_to_a_subset_resets_approval_and_widening_from_a_subset_also_resets()
    {
        await Ref();
        var (id, client) = await Worker(areas: [_hoods[0], _hoods[1], _hoods[2]]);
        await Approve(id);
        (await Json(await Put(client, new { name = "Marko", areaIds = new[] { _hoods[0], _hoods[1] } })))
            .GetProperty("worker").GetProperty("approved").GetBoolean().ShouldBeFalse();
        await Approve(id);
        (await Json(await Put(client, new { name = "Marko", areaIds = new[] { _hoods[0], _hoods[1], _hoods[2] } })))
            .GetProperty("worker").GetProperty("approved").GetBoolean().ShouldBeFalse();
    }

    // ---------- US-0025 AC4: no leakage between users ----------

    [Fact]
    public async Task One_users_save_never_touches_another_users_profile()
    {
        await Ref();
        var (idA, a) = await Worker(trades: [_trades[0]], areas: [_hoods[0]]);
        var (idB, b) = await Worker(trades: [_trades[1]], areas: [_hoods[1]]);
        await Approve(idB);

        await Put(a, new { name = "Promenjen A", bio = "bio A", tradeIds = new[] { _trades[2] }, areaIds = new[] { _hoods[2] } });

        var meB = await Json(await b.GetAsync("/api/me"));
        meB.GetProperty("id").GetGuid().ShouldBe(idB);
        meB.GetProperty("name").GetString().ShouldBe("Marko Jovanović");
        meB.GetProperty("worker").GetProperty("approved").GetBoolean().ShouldBeTrue();
        meB.GetProperty("worker").GetProperty("trades")[0].GetProperty("id").GetInt32().ShouldBe(_trades[1]);
        meB.GetProperty("worker").GetProperty("areas")[0].GetProperty("id").GetInt32().ShouldBe(_hoods[1]);
        meB.GetRawText().ShouldNotContain(idA.ToString());
    }

    [Fact]
    public async Task Get_me_exposes_only_the_documented_fields_for_each_role()
    {
        var (_, _, clientCaller) = NewCaller();
        await Put(clientCaller, new { role = "client", name = "Ana" });
        var client = await Json(await clientCaller.GetAsync("/api/me"));
        client.EnumerateObject().Select(p => p.Name).OrderBy(x => x).ShouldBe(["homeArea", "id", "name", "phone", "role", "worker"]);

        var (_, workerCaller) = await Worker();
        var worker = await Json(await workerCaller.GetAsync("/api/me"));
        worker.EnumerateObject().Select(p => p.Name).OrderBy(x => x).ShouldBe(["homeArea", "id", "name", "phone", "role", "worker"]);
        worker.GetProperty("worker").EnumerateObject().Select(p => p.Name).OrderBy(x => x).ShouldBe(["approved", "areas", "bio", "trades"]);
        worker.GetProperty("worker").GetProperty("areas")[0].EnumerateObject().Select(p => p.Name).OrderBy(x => x)
            .ShouldBe(["id", "name", "parentId", "parentName"]);
    }

    [Fact]
    public async Task Admin_cannot_get_worker_fields_and_unsupported_media_type_is_415()
    {
        await Ref();
        var (_, admin) = await factory.SignedInUserAsync(UserRole.Admin);
        foreach (var json in new[] { "{\"name\":\"Admin\",\"bio\":\"x\"}", "{\"name\":\"Admin\",\"tradeIds\":[" + _trades[0] + "]}", "{\"name\":\"Admin\",\"areaIds\":[" + _hoods[0] + "]}" })
            (await Raw(admin, json)).StatusCode.ShouldBe(HttpStatusCode.BadRequest);

        var (_, _, client) = NewCaller();
        var text = await client.PutAsync("/api/me", new StringContent("{\"role\":\"client\",\"name\":\"Ana\"}", Encoding.UTF8, "text/plain"));
        text.StatusCode.ShouldBe(HttpStatusCode.UnsupportedMediaType);
    }
}
