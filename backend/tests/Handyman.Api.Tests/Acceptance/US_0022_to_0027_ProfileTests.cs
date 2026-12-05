using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Handyman.Api.Data;
using Handyman.Api.Domain.Entities;
using Handyman.Api.Features.Areas;
using Handyman.Api.Tests.Infrastructure;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Shouldly;

namespace Handyman.Api.Tests.Acceptance;

/// <summary>US-0022 to US-0027: GET and PUT /api/me, through HTTP against a real Postgres.</summary>
public class US_0022_to_0027_ProfileTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    private sealed record Ref(int[] TradeIds, int MunicipalityId, int CityId, int[] Neighborhoods, int[] OtherMunicipalityNeighborhoods);

    private Ref? _ref;

    private async Task<Ref> RefAsync()
    {
        if (_ref is not null) return _ref;
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var tradeIds = await db.Trades.OrderBy(t => t.Id).Select(t => t.Id).ToArrayAsync();
        var city = await db.Areas.Where(a => a.Kind == AreaKind.City).Select(a => a.Id).FirstAsync();
        var hoods = await db.Areas.Where(a => a.Kind == AreaKind.Neighborhood).OrderBy(a => a.Id).ToListAsync();
        var firstParent = hoods[0].ParentId;
        return _ref = new Ref(tradeIds, firstParent!.Value, city,
            hoods.Where(h => h.ParentId == firstParent).Select(h => h.Id).ToArray(),
            hoods.Where(h => h.ParentId != firstParent).Select(h => h.Id).ToArray());
    }

    private static string NewPhone() => "38169" + Random.Shared.NextInt64(1_000_000, 9_999_999);

    private (Guid Id, string Phone, HttpClient Client) NewCaller()
    {
        var id = Guid.NewGuid();
        var phone = NewPhone();
        return (id, phone, factory.ClientFor(id, phone));
    }

    private static Task<HttpResponseMessage> Put(HttpClient c, object body) => c.PutAsJsonAsync("/api/me", body);

    private static async Task<JsonElement> Json(HttpResponseMessage r) =>
        JsonDocument.Parse(await r.Content.ReadAsStringAsync()).RootElement.Clone();

    private static async Task<string[]> ErrorFields(HttpResponseMessage r)
    {
        r.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        var body = await Json(r);
        body.GetProperty("code").GetString().ShouldBe("validation_failed");
        return body.GetProperty("errors").EnumerateObject().Select(p => p.Name).OrderBy(x => x).ToArray();
    }

    private async Task<T> Db<T>(Func<AppDbContext, Task<T>> read)
    {
        using var scope = factory.Services.CreateScope();
        return await read(scope.ServiceProvider.GetRequiredService<AppDbContext>());
    }

    private async Task<bool> HasUser(Guid id) => await Db(db => db.Users.AnyAsync(u => u.Id == id));

    private async Task SetApproved(Guid id, bool approved) => await Db(async db =>
    {
        await db.WorkerProfiles.Where(p => p.UserId == id)
            .ExecuteUpdateAsync(s => s.SetProperty(p => p.ApprovedAt, approved ? DateTimeOffset.UtcNow : (DateTimeOffset?)null));
        return 0;
    });

    private async Task<DateTimeOffset?> ApprovedAt(Guid id) =>
        await Db(db => db.WorkerProfiles.Where(p => p.UserId == id).Select(p => p.ApprovedAt).SingleAsync());

    private async Task<(Guid Id, string Phone, HttpClient Client)> CreateWorker(string name = "Marko Jovanović", int[]? trades = null, int[]? areas = null)
    {
        var r = await RefAsync();
        var caller = NewCaller();
        var response = await Put(caller.Client, new { role = "worker", name, tradeIds = trades ?? [r.TradeIds[0]], areaIds = areas ?? [r.Neighborhoods[0]] });
        response.StatusCode.ShouldBe(HttpStatusCode.OK);
        return caller;
    }

    private static string[] Fields(params string[] names) => names.OrderBy(x => x).ToArray();

    // ---------- US-0022 client ----------

    [Fact]
    public async Task Client_is_created_with_trimmed_name_and_phone_from_token()
    {
        var (id, phone, client) = NewCaller();

        var response = await Put(client, new { role = "client", name = "  Ana Marković  " });

        response.StatusCode.ShouldBe(HttpStatusCode.OK);
        var me = await Json(response);
        me.GetProperty("id").GetGuid().ShouldBe(id);
        me.GetProperty("phone").GetString().ShouldBe("+" + phone);
        me.GetProperty("role").GetString().ShouldBe("client");
        me.GetProperty("name").GetString().ShouldBe("Ana Marković");
        me.GetProperty("worker").ValueKind.ShouldBe(JsonValueKind.Null);

        var get = await Json(await client.GetAsync("/api/me"));
        get.GetProperty("name").GetString().ShouldBe("Ana Marković");
        get.GetProperty("worker").ValueKind.ShouldBe(JsonValueKind.Null);
        get.TryGetProperty("bio", out _).ShouldBeFalse();
    }

    [Theory]
    [InlineData("Đorđević Čubura")]
    [InlineData("Šćepan Žarković")]
    [InlineData("Ana-Marija O'Neil")]
    public async Task Names_with_serbian_letters_apostrophes_and_hyphens_round_trip(string name)
    {
        var (_, _, client) = NewCaller();
        (await Put(client, new { role = "client", name })).StatusCode.ShouldBe(HttpStatusCode.OK);
        (await Json(await client.GetAsync("/api/me"))).GetProperty("name").GetString().ShouldBe(name);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("   ")]
    [InlineData("A")]
    [InlineData(" A ")]
    public async Task Name_too_short_empty_or_missing_is_400_name_and_creates_nothing(string? name)
    {
        var (id, _, client) = NewCaller();
        (await ErrorFields(await Put(client, new { role = "client", name }))).ShouldBe(Fields("name"));
        (await HasUser(id)).ShouldBeFalse();
    }

    [Fact]
    public async Task Name_length_boundaries_2_and_60_pass_61_fails()
    {
        (await Put(NewCaller().Client, new { role = "client", name = "Ab" })).StatusCode.ShouldBe(HttpStatusCode.OK);
        (await Put(NewCaller().Client, new { role = "client", name = new string('a', 60) })).StatusCode.ShouldBe(HttpStatusCode.OK);
        (await Put(NewCaller().Client, new { role = "client", name = " " + new string('a', 60) + " " })).StatusCode.ShouldBe(HttpStatusCode.OK);
        (await ErrorFields(await Put(NewCaller().Client, new { role = "client", name = new string('a', 61) }))).ShouldBe(Fields("name"));
        (await ErrorFields(await Put(NewCaller().Client, new { role = "client", name = new string('Č', 61) }))).ShouldBe(Fields("name"));
    }

    [Fact]
    public async Task Name_of_only_emoji_or_digits_is_refused_and_an_emoji_counts_as_one_character()
    {
        (await ErrorFields(await Put(NewCaller().Client, new { role = "client", name = "😀😀" }))).ShouldBe(Fields("name"));
        (await ErrorFields(await Put(NewCaller().Client, new { role = "client", name = "12" }))).ShouldBe(Fields("name"));
        (await Put(NewCaller().Client, new { role = "client", name = new string('a', 59) + "😀" })).StatusCode.ShouldBe(HttpStatusCode.OK);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("admin")]
    [InlineData("superuser")]
    [InlineData("")]
    public async Task Create_with_missing_admin_or_unknown_role_is_400_role_and_creates_nothing(string? role)
    {
        var (id, _, client) = NewCaller();
        (await ErrorFields(await Put(client, new { role, name = "Ana Marković" }))).ShouldBe(Fields("role"));
        (await HasUser(id)).ShouldBeFalse();
    }

    [Fact]
    public async Task Client_sending_bio_trades_or_areas_is_400_naming_each_field()
    {
        var r = await RefAsync();
        (await ErrorFields(await Put(NewCaller().Client, new { role = "client", name = "Ana", bio = "hi" }))).ShouldBe(Fields("bio"));
        (await ErrorFields(await Put(NewCaller().Client, new { role = "client", name = "Ana", tradeIds = new[] { r.TradeIds[0] } }))).ShouldBe(Fields("tradeIds"));
        (await ErrorFields(await Put(NewCaller().Client, new { role = "client", name = "Ana", areaIds = new[] { r.Neighborhoods[0] } }))).ShouldBe(Fields("areaIds"));
        (await ErrorFields(await Put(NewCaller().Client, new { role = "client", name = "A", bio = "x", tradeIds = new int[0], areaIds = new int[0] })))
            .ShouldBe(Fields("name", "bio", "tradeIds", "areaIds"));
    }

    [Fact]
    public async Task Body_phone_id_and_approved_are_ignored()
    {
        var (id, phone, client) = NewCaller();
        var other = Guid.NewGuid();

        var response = await Put(client, new { role = "client", name = "Ana Marković", phone = "+381699999999", id = other, approved = true });

        response.StatusCode.ShouldBe(HttpStatusCode.OK);
        var me = await Json(response);
        me.GetProperty("id").GetGuid().ShouldBe(id);
        me.GetProperty("phone").GetString().ShouldBe("+" + phone);
        (await HasUser(other)).ShouldBeFalse();
    }

    [Fact]
    public async Task Token_without_phone_cannot_create_a_profile_but_can_update()
    {
        var id = Guid.NewGuid();
        var noPhone = factory.ClientFor(id);
        (await Put(noPhone, new { role = "client", name = "Ana" })).StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
        (await HasUser(id)).ShouldBeFalse();

        await factory.SeedUserAsync(id);
        (await Put(noPhone, new { name = "Ana Nova" })).StatusCode.ShouldBe(HttpStatusCode.OK);
    }

    [Fact]
    public async Task Put_and_get_without_token_are_401()
    {
        var anonymous = factory.CreateClient();
        (await anonymous.PutAsJsonAsync("/api/me", new { role = "client", name = "Ana" })).StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
        (await anonymous.GetAsync("/api/me")).StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
    }

    [Fact]
    public async Task Blocked_user_gets_403_user_blocked_and_nothing_is_saved()
    {
        var (id, client) = await factory.SignedInUserAsync(blockedAt: DateTimeOffset.UtcNow.AddDays(-1));

        var response = await Put(client, new { name = "Changed Name" });

        response.StatusCode.ShouldBe(HttpStatusCode.Forbidden);
        (await Json(response)).GetProperty("code").GetString().ShouldBe("user_blocked");
        (await Db(db => db.Users.Where(u => u.Id == id).Select(u => u.Name).SingleAsync())).ShouldBe("Test User");
    }

    [Fact]
    public async Task Repeated_identical_put_gives_the_same_profile_and_one_row()
    {
        var (id, _, client) = NewCaller();
        var body = new { role = "client", name = "Ana Marković" };

        var first = await Json(await Put(client, body));
        var second = await Json(await Put(client, body));

        second.GetRawText().ShouldBe(first.GetRawText());
        (await Db(db => db.Users.CountAsync(u => u.Id == id))).ShouldBe(1);
    }

    [Fact]
    public async Task Concurrent_first_calls_create_exactly_one_profile_and_all_succeed()
    {
        var r = await RefAsync();
        var (id, _, client) = NewCaller();
        var body = new { role = "worker", name = "Marko Jovanović", tradeIds = new[] { r.TradeIds[0], r.TradeIds[1] }, areaIds = new[] { r.Neighborhoods[0] } };

        var responses = await Task.WhenAll(Enumerable.Range(0, 4).Select(_ => Put(client, body)));

        responses.ShouldAllBe(x => x.StatusCode == HttpStatusCode.OK);
        var texts = await Task.WhenAll(responses.Select(x => x.Content.ReadAsStringAsync()));
        texts.Distinct().Count().ShouldBe(1);
        (await Db(db => db.Users.CountAsync(u => u.Id == id))).ShouldBe(1);
        (await Db(db => db.WorkerProfiles.CountAsync(p => p.UserId == id))).ShouldBe(1);
        (await Db(db => db.WorkerTrades.CountAsync(w => w.WorkerId == id))).ShouldBe(2);
    }

    // ---------- US-0023 worker ----------

    [Fact]
    public async Task Worker_is_created_pending_with_trades_in_trades_endpoint_order_and_trimmed_bio()
    {
        var r = await RefAsync();
        var (_, _, client) = NewCaller();
        var apiTrades = await Json(await factory.CreateClient().GetAsync("/api/trades"));
        var ordered = apiTrades.EnumerateArray().Select(t => t.GetProperty("id").GetInt32()).ToArray();
        var picked = ordered.Reverse().Take(3).ToArray(); // sent in reverse display order

        var response = await Put(client, new { role = "worker", name = "Marko Jovanović", bio = "  Električar, 10 godina.\nRadim vikendom.  ", tradeIds = picked, areaIds = new[] { r.Neighborhoods[0] } });

        response.StatusCode.ShouldBe(HttpStatusCode.OK);
        var worker = (await Json(response)).GetProperty("worker");
        worker.GetProperty("approved").GetBoolean().ShouldBeFalse();
        worker.GetProperty("bio").GetString().ShouldBe("Električar, 10 godina.\nRadim vikendom.");
        worker.GetProperty("trades").EnumerateArray().Select(t => t.GetProperty("id").GetInt32())
            .ShouldBe(ordered.Where(picked.Contains).ToArray());
    }

    [Fact]
    public async Task Worker_without_bio_gets_null_bio()
    {
        var (_, _, client) = await CreateWorker();
        (await Json(await client.GetAsync("/api/me"))).GetProperty("worker").GetProperty("bio").ValueKind.ShouldBe(JsonValueKind.Null);
    }

    [Fact]
    public async Task Worker_body_cannot_set_approved()
    {
        var r = await RefAsync();
        var (id, _, client) = NewCaller();
        await Put(client, new { role = "worker", name = "Marko", tradeIds = new[] { r.TradeIds[0] }, areaIds = new[] { r.Neighborhoods[0] }, approved = true, approvedAt = DateTimeOffset.UtcNow });
        (await ApprovedAt(id)).ShouldBeNull();
    }

    [Fact]
    public async Task Worker_create_needs_at_least_one_trade_and_one_area_and_saves_nothing()
    {
        var r = await RefAsync();
        var h = r.Neighborhoods[0];
        var t = r.TradeIds[0];
        foreach (var (body, field) in new (object, string)[]
        {
            (new { role = "worker", name = "Marko", areaIds = new[] { h } }, "tradeIds"),
            (new { role = "worker", name = "Marko", tradeIds = new int[0], areaIds = new[] { h } }, "tradeIds"),
            (new { role = "worker", name = "Marko", tradeIds = new[] { t } }, "areaIds"),
            (new { role = "worker", name = "Marko", tradeIds = new[] { t }, areaIds = new int[0] }, "areaIds"),
        })
        {
            var (id, _, client) = NewCaller();
            (await ErrorFields(await Put(client, body))).ShouldBe(Fields(field));
            (await HasUser(id)).ShouldBeFalse();
        }

        var (id2, _, c2) = NewCaller();
        (await ErrorFields(await Put(c2, new { role = "worker", name = "M" }))).ShouldBe(Fields("name", "tradeIds", "areaIds"));
        (await HasUser(id2)).ShouldBeFalse();
    }

    [Theory]
    [InlineData(0)]
    [InlineData(-1)]
    [InlineData(999999)]
    public async Task Unknown_trade_ids_are_400_tradeIds(int bad)
    {
        var r = await RefAsync();
        var (id, _, client) = NewCaller();
        (await ErrorFields(await Put(client, new { role = "worker", name = "Marko", tradeIds = new[] { r.TradeIds[0], bad }, areaIds = new[] { r.Neighborhoods[0] } })))
            .ShouldBe(Fields("tradeIds"));
        (await HasUser(id)).ShouldBeFalse();
    }

    [Fact]
    public async Task Non_numeric_trade_id_is_400_validation_failed()
    {
        var (_, _, client) = NewCaller();
        var response = await client.PutAsync("/api/me", new StringContent("{\"role\":\"worker\",\"name\":\"Marko\",\"tradeIds\":[\"abc\"],\"areaIds\":[1]}", System.Text.Encoding.UTF8, "application/json"));
        response.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        (await Json(response)).GetProperty("code").GetString().ShouldBe("validation_failed");
    }

    [Fact]
    public async Task Duplicate_ids_are_stored_once()
    {
        var r = await RefAsync();
        var (_, _, client) = NewCaller();
        var response = await Put(client, new { role = "worker", name = "Marko", tradeIds = new[] { r.TradeIds[0], r.TradeIds[0] }, areaIds = new[] { r.Neighborhoods[0], r.Neighborhoods[0], r.Neighborhoods[0] } });
        response.StatusCode.ShouldBe(HttpStatusCode.OK);
        var worker = (await Json(response)).GetProperty("worker");
        worker.GetProperty("trades").GetArrayLength().ShouldBe(1);
        worker.GetProperty("areas").GetArrayLength().ShouldBe(1);
    }

    [Theory]
    [InlineData(500, true)]
    [InlineData(501, false)]
    public async Task Bio_limit_is_500_characters(int length, bool ok)
    {
        var r = await RefAsync();
        var response = await Put(NewCaller().Client, new { role = "worker", name = "Marko", bio = new string('š', length), tradeIds = new[] { r.TradeIds[0] }, areaIds = new[] { r.Neighborhoods[0] } });
        if (ok) response.StatusCode.ShouldBe(HttpStatusCode.OK);
        else (await ErrorFields(response)).ShouldBe(Fields("bio"));
    }

    // ---------- US-0024 coverage ----------

    [Fact]
    public async Task Municipality_city_and_unknown_area_ids_are_400_areaIds()
    {
        var r = await RefAsync();
        foreach (var bad in new[] { r.MunicipalityId, r.CityId, 0, -3, 999999 })
        {
            var (id, _, client) = NewCaller();
            (await ErrorFields(await Put(client, new { role = "worker", name = "Marko", tradeIds = new[] { r.TradeIds[0] }, areaIds = new[] { r.Neighborhoods[0], bad } })))
                .ShouldBe(Fields("areaIds"));
            (await HasUser(id)).ShouldBeFalse();
        }
    }

    [Fact]
    public async Task Areas_are_returned_with_municipality_sorted_by_parent_name_then_name()
    {
        var r = await RefAsync();
        var ids = r.Neighborhoods.Take(6).Concat(r.OtherMunicipalityNeighborhoods.Take(6)).Reverse().ToArray();
        var (_, _, client) = await CreateWorker(areas: ids);

        var areas = (await Json(await client.GetAsync("/api/me"))).GetProperty("worker").GetProperty("areas")
            .EnumerateArray().Select(a => (Parent: a.GetProperty("parentName").GetString()!, Name: a.GetProperty("name").GetString()!,
                Id: a.GetProperty("id").GetInt32(), ParentId: a.GetProperty("parentId").GetInt32())).ToList();

        areas.Count.ShouldBe(ids.Length);
        areas.Select(a => a.Id).OrderBy(x => x).ShouldBe(ids.OrderBy(x => x));
        var sorted = areas.OrderBy(a => a.Parent, SerbianLatinComparer.Instance)
            .ThenBy(a => a.Name, SerbianLatinComparer.Instance).ToList();
        areas.ShouldBe(sorted);
        areas.Select(a => a.ParentId).Distinct().Count().ShouldBeGreaterThan(1);
    }

    // ---------- US-0025 get me ----------

    [Fact]
    public async Task Get_me_without_profile_is_404_profile_missing()
    {
        var response = await factory.ClientFor(Guid.NewGuid()).GetAsync("/api/me");
        response.StatusCode.ShouldBe(HttpStatusCode.NotFound);
        (await Json(response)).GetProperty("code").GetString().ShouldBe("profile_missing");
    }

    [Fact]
    public async Task Get_me_shows_approval_state_from_approved_at()
    {
        var (id, _, client) = await CreateWorker();
        (await Json(await client.GetAsync("/api/me"))).GetProperty("worker").GetProperty("approved").GetBoolean().ShouldBeFalse();

        await SetApproved(id, true);
        (await Json(await client.GetAsync("/api/me"))).GetProperty("worker").GetProperty("approved").GetBoolean().ShouldBeTrue();

        await SetApproved(id, false);
        (await Json(await client.GetAsync("/api/me"))).GetProperty("worker").GetProperty("approved").GetBoolean().ShouldBeFalse();
    }

    [Fact]
    public async Task Get_me_returns_only_the_callers_own_profile()
    {
        var (idA, _, a) = await CreateWorker("Marko Jovanović");
        var (idB, _, b) = await CreateWorker("Jelena Petrović");
        (await Json(await a.GetAsync("/api/me"))).GetProperty("id").GetGuid().ShouldBe(idA);
        (await Json(await b.GetAsync("/api/me"))).GetProperty("id").GetGuid().ShouldBe(idB);
    }

    [Fact]
    public async Task Admin_gets_no_worker_part_and_can_rename_but_not_change_role()
    {
        var (id, client) = await factory.SignedInUserAsync(UserRole.Admin);
        var me = await Json(await client.GetAsync("/api/me"));
        me.GetProperty("role").GetString().ShouldBe("admin");
        me.GetProperty("worker").ValueKind.ShouldBe(JsonValueKind.Null);

        (await Put(client, new { name = "Admin Nova" })).StatusCode.ShouldBe(HttpStatusCode.OK);
        (await ErrorFields(await Put(client, new { role = "client", name = "Admin Nova" }))).ShouldBe(Fields("role"));
        (await Db(db => db.Users.Where(u => u.Id == id).Select(u => u.Role).SingleAsync())).ShouldBe(UserRole.Admin);
    }

    // ---------- US-0026 edit ----------

    [Fact]
    public async Task Update_may_omit_role_or_repeat_it_but_not_change_it()
    {
        var r = await RefAsync();
        var (_, _, client) = await CreateWorker();
        (await Put(client, new { name = "Marko Novi" })).StatusCode.ShouldBe(HttpStatusCode.OK);
        (await Put(client, new { role = "worker", name = "Marko Novi" })).StatusCode.ShouldBe(HttpStatusCode.OK);
        (await ErrorFields(await Put(client, new { role = "client", name = "Marko Novi" }))).ShouldBe(Fields("role"));
        (await ErrorFields(await Put(client, new { role = "admin", name = "Marko Novi" }))).ShouldBe(Fields("role"));

        var (_, _, clientCaller) = NewCaller();
        await Put(clientCaller, new { role = "client", name = "Ana" });
        (await ErrorFields(await Put(clientCaller, new { role = "worker", name = "Ana", tradeIds = new[] { r.TradeIds[0] }, areaIds = new[] { r.Neighborhoods[0] } })))
            .ShouldBe(Fields("role"));
        (await Json(await clientCaller.GetAsync("/api/me"))).GetProperty("role").GetString().ShouldBe("client");
    }

    [Fact]
    public async Task Name_and_bio_edit_keeps_sets_and_approval_and_omitted_bio_is_unchanged()
    {
        var r = await RefAsync();
        var (id, _, client) = await CreateWorker(trades: [r.TradeIds[0], r.TradeIds[1]], areas: [r.Neighborhoods[0], r.Neighborhoods[1]]);
        await Put(client, new { name = "Marko", bio = "Prvi bio" });
        await SetApproved(id, true);

        var response = await Put(client, new { name = "  Marko Novi  " });

        var me = await Json(response);
        me.GetProperty("name").GetString().ShouldBe("Marko Novi");
        var worker = me.GetProperty("worker");
        worker.GetProperty("bio").GetString().ShouldBe("Prvi bio");
        worker.GetProperty("approved").GetBoolean().ShouldBeTrue();
        worker.GetProperty("trades").GetArrayLength().ShouldBe(2);
        worker.GetProperty("areas").GetArrayLength().ShouldBe(2);

        var cleared = await Json(await Put(client, new { name = "Marko Novi", bio = "" }));
        cleared.GetProperty("worker").GetProperty("bio").ValueKind.ShouldBe(JsonValueKind.Null);
    }

    [Fact]
    public async Task Client_name_edit_works_and_invalid_name_changes_nothing()
    {
        var (_, _, client) = NewCaller();
        await Put(client, new { role = "client", name = "Ana Marković" });
        (await Put(client, new { name = "Ana Nikolić" })).StatusCode.ShouldBe(HttpStatusCode.OK);
        (await ErrorFields(await Put(client, new { name = "A" }))).ShouldBe(Fields("name"));
        (await Json(await client.GetAsync("/api/me"))).GetProperty("name").GetString().ShouldBe("Ana Nikolić");
    }

    // ---------- US-0027 re-approval ----------

    [Fact]
    public async Task Failed_save_changes_nothing_not_even_the_name_or_the_other_set()
    {
        var r = await RefAsync();
        var (id, _, client) = await CreateWorker(trades: [r.TradeIds[0]], areas: [r.Neighborhoods[0]]);
        await SetApproved(id, true);

        var response = await Put(client, new { name = "Novo Ime", tradeIds = new[] { r.TradeIds[1] }, areaIds = new[] { r.MunicipalityId } });

        (await ErrorFields(response)).ShouldBe(Fields("areaIds"));
        var me = await Json(await client.GetAsync("/api/me"));
        me.GetProperty("name").GetString().ShouldBe("Marko Jovanović");
        me.GetProperty("worker").GetProperty("trades")[0].GetProperty("id").GetInt32().ShouldBe(r.TradeIds[0]);
        me.GetProperty("worker").GetProperty("approved").GetBoolean().ShouldBeTrue();
    }

    [Fact]
    public async Task Reapproval_matrix_for_an_approved_worker()
    {
        var r = await RefAsync();
        int T(int i) => r.TradeIds[i];
        int H(int i) => r.Neighborhoods[i];

        var cases = new (string Name, int[]? Trades, int[]? Areas, bool StaysApproved)[]
        {
            ("same sets same order", [T(0), T(1)], [H(0), H(1)], true),
            ("same sets other order", [T(1), T(0)], [H(1), H(0)], true),
            ("same sets with duplicates", [T(0), T(0), T(1)], [H(1), H(1), H(0)], true),
            ("omitted sets", null, null, true),
            ("trades omitted, same areas", null, [H(0), H(1)], true),
            ("trade added", [T(0), T(1), T(2)], null, false),
            ("trade removed", [T(0)], null, false),
            ("trade swapped", [T(0), T(2)], null, false),
            ("area added", null, [H(0), H(1), H(2)], false),
            ("area removed", null, [H(0)], false),
            ("area swapped", null, [H(0), H(2)], false),
            ("both changed", [T(2)], [H(2)], false),
        };

        foreach (var c in cases)
        {
            var (id, _, client) = await CreateWorker(trades: [T(0), T(1)], areas: [H(0), H(1)]);
            await SetApproved(id, true);

            var response = await Put(client, new { name = "Marko Jovanović", tradeIds = c.Trades, areaIds = c.Areas });

            response.StatusCode.ShouldBe(HttpStatusCode.OK, c.Name);
            (await Json(response)).GetProperty("worker").GetProperty("approved").GetBoolean().ShouldBe(c.StaysApproved, c.Name);
            ((await ApprovedAt(id)) is not null).ShouldBe(c.StaysApproved, c.Name);
        }
    }

    [Fact]
    public async Task Pending_worker_stays_pending_and_sets_are_replaced_completely()
    {
        var r = await RefAsync();
        var (id, _, client) = await CreateWorker(trades: [r.TradeIds[0], r.TradeIds[1]], areas: [r.Neighborhoods[0], r.Neighborhoods[1]]);

        var response = await Put(client, new { name = "Marko Jovanović", tradeIds = new[] { r.TradeIds[2] }, areaIds = new[] { r.Neighborhoods[2] } });

        var worker = (await Json(response)).GetProperty("worker");
        worker.GetProperty("approved").GetBoolean().ShouldBeFalse();
        worker.GetProperty("trades").EnumerateArray().Select(t => t.GetProperty("id").GetInt32()).ShouldBe([r.TradeIds[2]]);
        worker.GetProperty("areas").EnumerateArray().Select(t => t.GetProperty("id").GetInt32()).ShouldBe([r.Neighborhoods[2]]);
        (await Db(db => db.WorkerTrades.CountAsync(w => w.WorkerId == id))).ShouldBe(1);
        (await Db(db => db.WorkerAreas.CountAsync(w => w.WorkerId == id))).ShouldBe(1);
        (await ApprovedAt(id)).ShouldBeNull();
    }

    [Fact]
    public async Task Worker_update_with_empty_or_invalid_sets_is_400()
    {
        var r = await RefAsync();
        var (_, _, client) = await CreateWorker();
        (await ErrorFields(await Put(client, new { name = "Marko", tradeIds = new int[0] }))).ShouldBe(Fields("tradeIds"));
        (await ErrorFields(await Put(client, new { name = "Marko", areaIds = new int[0] }))).ShouldBe(Fields("areaIds"));
        (await ErrorFields(await Put(client, new { name = "Marko", areaIds = new[] { r.CityId } }))).ShouldBe(Fields("areaIds"));
    }
}
