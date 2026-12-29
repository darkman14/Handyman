using System.Net;
using System.Text.Json;
using Handyman.Api.Domain.Entities;
using Handyman.Api.Tests.Infrastructure;
using Microsoft.EntityFrameworkCore;
using Shouldly;
using static Handyman.Api.Tests.Acceptance.CancelScene;

namespace Handyman.Api.Tests.Acceptance;

/// <summary>QA (API) adversarial checks for US-0088 to US-0091: raw JSON leaks, odd bodies, gates, bid-card averages, three-way races.</summary>
public class US_0088_to_0091_QaAdversarialTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    private const string WorkerSecret = "WORKERSECRETCOMMENT";
    private const string ClientSecret = "CLIENTSECRETCOMMENT";

    private async Task<CancelScene> NamedDone()
    {
        var s = await CancelScene.Done(factory);
        await s.Db(db => db.Users.Where(u => u.Id == s.Ana.Id).ExecuteUpdateAsync(x => x.SetProperty(u => u.Name, "Zorica Qaprezime")));
        return s;
    }

    private static async Task<string> Raw(HttpResponseMessage r) => await r.Content.ReadAsStringAsync();

    // ---- US-0090 AC1/AC5: raw JSON before both rated ----

    [Fact]
    public async Task US0090_AC1_Before_the_client_rates_no_response_of_hers_carries_the_workers_comment_or_a_hint()
    {
        var s = await NamedDone();
        await Ok(await s.Rate(s.Jelena, 1, WorkerSecret));

        var bodies = new List<string>
        {
            await Raw(await s.Get(s.Ana)),
            await Raw(await s.Ana.Http.GetAsync("/api/jobs/mine")),
            await Raw(await s.Ana.Http.GetAsync("/api/me")),
        };
        foreach (var raw in bodies)
        {
            raw.ShouldNotContain(WorkerSecret);
            raw.ShouldNotContain("otherRating");
            raw.ShouldNotContain("myRating");
            raw.ShouldNotContain("isAutomatic");
        }
        // The refusal for a bad body or a stranger does not echo it either.
        (await Raw(await s.RateRaw(s.Ana, """{"stars":0}"""))).ShouldNotContain(WorkerSecret);
        var worker = await Raw(await s.Get(s.Jelena));
        worker.ShouldContain(WorkerSecret); // her own
    }

    [Fact]
    public async Task US0090_AC1_Before_the_worker_rates_no_response_of_hers_carries_the_clients_comment()
    {
        var s = await NamedDone();
        await Ok(await s.Rate(s.Ana, 2, ClientSecret));

        (await Raw(await s.Get(s.Jelena))).ShouldNotContain(ClientSecret);
        (await Raw(await s.Get(s.Nikola))).ShouldNotContain(ClientSecret);
        var later = await Raw(await s.Rate(s.Ana, 1, "again")); // 409
        later.ShouldNotContain(ClientSecret);
        (await Raw(await s.RateRaw(s.Jelena, """{"stars":9}"""))).ShouldNotContain(ClientSecret);
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task US0090_AC5_The_rejected_bidder_sees_no_ratings_no_comments_no_client_name_when_Done_or_Closed(bool closed)
    {
        var s = await NamedDone();
        await Ok(await s.Rate(s.Ana, 5, ClientSecret));
        if (closed) await Ok(await s.Rate(s.Jelena, 4, WorkerSecret));

        var raw = await Raw(await s.Get(s.Nikola));
        foreach (var banned in new[] { ClientSecret, WorkerSecret, "Zorica", "Qaprezime", "myRating", "otherRating", "clientFirstName", s.Ana.Phone, "Ring twice" })
            raw.ShouldNotContain(banned);
        raw.ShouldNotContain("\"houseNumber\"");
        (await Raw(await s.Rate(s.Nikola, 5))).ShouldNotContain(ClientSecret);
    }

    // ---- US-0090 AC4: Closed shapes, raw text ----

    [Fact]
    public async Task US0090_AC4_Closed_worker_json_has_no_private_address_phone_or_surname_and_client_json_no_worker_phone()
    {
        var s = await NamedDone();
        await Ok(await s.Rate(s.Ana, 5, ClientSecret));
        var closed = await Ok(await s.Rate(s.Jelena, 4, WorkerSecret));
        closed.GetProperty("status").GetString().ShouldBe("closed");

        var rawWorkerAnswer = closed.GetRawText();
        var rawWorkerGet = await Raw(await s.Get(s.Jelena));
        foreach (var raw in new[] { rawWorkerAnswer, rawWorkerGet })
        {
            foreach (var banned in new[] { s.Ana.Phone, "Qaprezime", "Ring twice", "\"houseNumber\"", "\"entrance\"", "\"floor\"", "\"apartment\"", "\"addressNote\"", "\"client\"", "\"phone\"" })
                raw.ShouldNotContain(banned);
            raw.ShouldContain("\"clientFirstName\":\"Zorica\"");
            raw.ShouldContain(ClientSecret); // her counterpart's rating is revealed
            raw.ShouldContain(WorkerSecret);
        }

        var rawClient = await Raw(await s.Get(s.Ana));
        rawClient.ShouldNotContain(s.Jelena.Phone);
        rawClient.ShouldNotContain("\"workerPhone\"");
        rawClient.ShouldNotContain(s.Nikola.Phone);
        (await Raw(await s.Ana.Http.GetAsync("/api/jobs/mine"))).ShouldNotContain(s.Jelena.Phone);
    }

    [Fact]
    public async Task US0090_Hired_worker_gets_the_client_first_name_while_Done_but_not_while_Assigned_or_Cancelled()
    {
        var s = await Hired(factory);
        (await Raw(await s.Get(s.Jelena))).ShouldNotContain("clientFirstName");
        await Ok(await s.Finish(s.Ana));
        var done = await Ok(await s.Get(s.Jelena));
        done.GetProperty("clientFirstName").GetString().ShouldNotBeNullOrEmpty();
        done.TryGetProperty("myRating", out _).ShouldBeFalse();

        var t = await Hired(factory);
        await Ok(await t.Cancel(t.Ana));
        (await Raw(await t.Get(t.Jelena))).ShouldNotContain("clientFirstName");
    }

    // ---- US-0089 AC2: odd bodies never 500 ----

    [Fact]
    public async Task US0089_AC2_Odd_bodies_and_encodings_are_never_5xx_and_store_nothing()
    {
        var s = await CancelScene.Done(factory);
        var cases = new[]
        {
            """{"stars":1e0}""", """{"stars":5.0}""", """{"stars":-0}""", """{"stars":1E400}""", """{"stars":"\u0034"}""",
            """{"stars":4,"comment":"\ud800"}""", """{"stars":4,"comment":"a\udc00b"}""", """{"stars":4,"comment":"\u007f"}""",
            """{"stars":4,"comment":"a\u0085b"}""", """{"stars":4,"comment":"a\u001fb"}""",
            """{"stars":,}""", """{"stars":4}{"stars":4}""", """{"stars":4,"stars":"x"}""", """{"stars":4,"comment":"x"} garbage""",
        };
        foreach (var body in cases)
        {
            var r = await s.RateRaw(s.Ana, body);
            ((int)r.StatusCode).ShouldBeLessThan(500, $"{body} -> {(int)r.StatusCode} {await Raw(r)}");
        }
        // Whatever was accepted above is at most one rating; refusals stored nothing.
        (await s.RatingsOf()).Count.ShouldBeLessThanOrEqualTo(1);
    }

    [Fact]
    public async Task US0089_AC2_A_huge_comment_and_a_wrong_content_type_are_refused_not_500()
    {
        var s = await CancelScene.Done(factory);
        var huge = await s.Ana.Http.PostAsync($"/api/jobs/{s.Job}/rating",
            new StringContent("{\"stars\":4,\"comment\":\"" + new string('x', 3_000_000) + "\"}", System.Text.Encoding.UTF8, "application/json"));
        ((int)huge.StatusCode).ShouldBeInRange(400, 499);

        var text = await s.Ana.Http.PostAsync($"/api/jobs/{s.Job}/rating", new StringContent("""{"stars":4}""", System.Text.Encoding.UTF8, "text/plain"));
        ((int)text.StatusCode).ShouldBeInRange(400, 499);
        (await s.RatingsOf()).ShouldBeEmpty();
    }

    [Fact]
    public async Task US0089_AC2_A_refused_body_leaves_the_door_open_for_a_valid_one()
    {
        var s = await CancelScene.Done(factory);
        await Ok(await s.Rate(s.Ana, 3, "first"));
        await s.RateRaw(s.Jelena, """{"stars":6}""");
        (await s.RatingsOf()).Count.ShouldBe(1);
        (await s.StatusOf()).ShouldBe(JobStatus.Done);
        (await s.AverageOf(s.Ana.Id)).ShouldBe((0, 0));
        (await s.AverageOf(s.Jelena.Id)).ShouldBe((0, 0));
        await Ok(await s.Rate(s.Jelena, 5));
        (await s.StatusOf()).ShouldBe(JobStatus.Closed);
    }

    // ---- Gates ----

    private static object NewRequest(CancelScene s) => new
    {
        title = "Another repair", description = "Needs fixing soon.", tradeId = s.W.Trade, areaId = s.W.Hood,
        street = "Bežanijska kosa", houseNumber = "1",
    };

    [Fact]
    public async Task Gate_client_owing_two_ratings_stays_gated_until_both_are_given()
    {
        var s = await CancelScene.Done(factory);
        var second = await s.ExtraDoneJob(s.Ana, s.Jelena);

        await Ok(await s.Rate(s.Ana, 5));
        await Problem(await s.Ana.Http.PostAsJsonAsyncCompat("/api/jobs", NewRequest(s)), HttpStatusCode.Conflict, "rating_pending");

        await Ok(await s.RateRaw(s.Ana, """{"stars":4}""", second));
        var allowed = await s.Ana.Http.PostAsJsonAsyncCompat("/api/jobs", NewRequest(s));
        allowed.StatusCode.ShouldNotBe(HttpStatusCode.Conflict, await Raw(allowed));
    }

    [Fact]
    public async Task Gate_worker_cannot_bid_until_the_rating_is_given_then_can_even_if_the_client_has_not_rated()
    {
        var s = await CancelScene.Done(factory);
        var other = await s.NewUser(UserRole.Client);
        var open = await s.Db(async db =>
        {
            var job = Job.Post(other.Id, s.W.Trade, "Open job", "Something broken.", s.W.Hood, "Bežanijska kosa", "7", null, null, null, null, null, DateTimeOffset.UtcNow);
            db.Jobs.Add(job);
            await db.SaveChangesAsync();
            return job.Id;
        });
        await Problem(await s.Jelena.Http.PostAsync($"/api/jobs/{open}/bids", new StringContent("{}", System.Text.Encoding.UTF8, "application/json")),
            HttpStatusCode.Conflict, "rating_pending");

        await Ok(await s.Rate(s.Jelena, 5));
        (await s.StatusOf()).ShouldBe(JobStatus.Done);
        var after = await s.Jelena.Http.PostAsync($"/api/jobs/{open}/bids", new StringContent("{}", System.Text.Encoding.UTF8, "application/json"));
        after.StatusCode.ShouldNotBe(HttpStatusCode.Conflict, await Raw(after));
    }

    // ---- US-0091: bid cards show the average derived from sum and count ----

    [Fact]
    public async Task US0091_Bid_cards_show_sum_over_count_rounded_and_do_not_move_after_a_single_rating()
    {
        var s = await CancelScene.Done(factory);
        await s.Db(db => db.Users.Where(u => u.Id == s.Jelena.Id).ExecuteUpdateAsync(x => x.SetProperty(u => u.RatingSum, 10).SetProperty(u => u.RatingCount, 3)));
        var other = await s.NewUser(UserRole.Client);
        var (open, bidId) = await s.Db(async db =>
        {
            var job = Job.Post(other.Id, s.W.Trade, "Open job", "Something broken.", s.W.Hood, "Bežanijska kosa", "7", null, null, null, null, null, DateTimeOffset.UtcNow);
            var bid = Bid.Create(job, s.Jelena.Id, DateTimeOffset.UtcNow.AddDays(1), DateTimeOffset.UtcNow.AddDays(1).AddHours(3), 1000, 2000, null, DateTimeOffset.UtcNow);
            db.Jobs.Add(job);
            db.Bids.Add(bid);
            await db.SaveChangesAsync();
            return (job.Id, bid.Id);
        });

        async Task<(double? Avg, int Count)> Card()
        {
            var j = await Ok(await other.Http.GetAsync($"/api/jobs/{open}"));
            var b = j.GetProperty("bids").EnumerateArray().Single(x => x.GetProperty("id").GetGuid() == bidId);
            return (b.GetProperty("workerRatingAverage").ValueKind == JsonValueKind.Null ? null : b.GetProperty("workerRatingAverage").GetDouble(),
                b.GetProperty("workerRatingCount").GetInt32());
        }

        (await Card()).ShouldBe((3.33, 3));
        await Ok(await s.Rate(s.Ana, 5));
        (await Card()).ShouldBe((3.33, 3));
        await Ok(await s.Rate(s.Jelena, 5));
        (await Card()).ShouldBe((3.75, 4)); // (10 + 5) / 4
    }

    // ---- US-0091 AC4 wider: three jobs of one worker closing together ----

    [Fact]
    public async Task US0091_AC4_Three_jobs_of_the_same_worker_closing_together_all_count()
    {
        for (var i = 0; i < 20; i++)
        {
            var s = await CancelScene.Done(factory);
            var c2 = await s.NewUser(UserRole.Client);
            var c3 = await s.NewUser(UserRole.Client);
            var j2 = await s.ExtraDoneJob(c2, s.Jelena);
            var j3 = await s.ExtraDoneJob(c3, s.Jelena);
            await Ok(await s.Rate(s.Jelena, 5));
            await Ok(await s.RateRaw(s.Jelena, """{"stars":4}""", j2));
            await Ok(await s.RateRaw(s.Jelena, """{"stars":3}""", j3));

            var results = await Task.WhenAll(s.Rate(s.Ana, 5), s.RateRaw(c2, """{"stars":4}""", j2), s.RateRaw(c3, """{"stars":1}""", j3));

            foreach (var r in results) r.StatusCode.ShouldBe(HttpStatusCode.OK, await Raw(r));
            (await s.AverageOf(s.Jelena.Id)).ShouldBe((10, 3));
            (await s.AverageOf(s.Ana.Id)).ShouldBe((5, 1));
            (await s.AverageOf(c2.Id)).ShouldBe((4, 1));
            (await s.AverageOf(c3.Id)).ShouldBe((3, 1));
        }
    }

    [Fact]
    public async Task US0091_AC3_Both_at_once_with_comments_reveals_both_in_the_answers()
    {
        for (var i = 0; i < 20; i++)
        {
            var s = await CancelScene.Done(factory);
            var results = await Task.WhenAll(s.Rate(s.Ana, 5, ClientSecret), s.Rate(s.Jelena, 3, WorkerSecret));
            var raws = await Task.WhenAll(results.Select(Raw));
            results.ShouldAllBe(r => r.StatusCode == HttpStatusCode.OK);
            // Whoever saved second sees both; the first may still see only their own. Reloading shows both to both.
            (await Raw(await s.Get(s.Ana))).ShouldContain(WorkerSecret);
            (await Raw(await s.Get(s.Jelena))).ShouldContain(ClientSecret);
            raws.Count(x => x.Contains("\"closed\"")).ShouldBeGreaterThanOrEqualTo(1);
        }
    }
}
