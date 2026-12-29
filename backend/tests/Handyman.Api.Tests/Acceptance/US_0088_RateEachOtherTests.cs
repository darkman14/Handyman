using System.Net;
using System.Text.Json;
using Handyman.Api.Domain.Entities;
using Handyman.Api.Tests.Infrastructure;
using Microsoft.EntityFrameworkCore;
using Shouldly;
using static Handyman.Api.Tests.Acceptance.CancelScene;

namespace Handyman.Api.Tests.Acceptance;

/// <summary>US-0088 and US-0090 (API side): rating a Done job and what each side sees afterwards. The form and copy are app-side.</summary>
public class US_0088_RateEachOtherTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    [Fact]
    public async Task AC2_Client_rating_answers_200_in_the_client_shape_with_my_rating_and_no_other_rating()
    {
        var s = await CancelScene.Done(factory);

        var job = await Ok(await s.Rate(s.Ana, 4, "Fast and tidy"));

        job.GetProperty("status").GetString().ShouldBe("done");
        job.GetProperty("bids").ValueKind.ShouldBe(JsonValueKind.Array);
        var mine = job.GetProperty("myRating");
        mine.GetProperty("stars").GetInt32().ShouldBe(4);
        mine.GetProperty("comment").GetString().ShouldBe("Fast and tidy");
        mine.GetProperty("isAutomatic").GetBoolean().ShouldBeFalse();
        job.TryGetProperty("otherRating", out _).ShouldBeFalse();
    }

    [Fact]
    public async Task AC2_Worker_rating_answers_200_in_the_worker_shape_with_the_client_first_name()
    {
        var s = await CancelScene.Done(factory);
        await s.Db(db => db.Users.Where(u => u.Id == s.Ana.Id).ExecuteUpdateAsync(x => x.SetProperty(u => u.Name, "Ivana Nikolić")));

        var job = await Ok(await s.Rate(s.Jelena, 5));

        job.TryGetProperty("bids", out _).ShouldBeFalse();
        job.GetProperty("clientFirstName").GetString().ShouldBe("Ivana");
        job.GetProperty("myRating").GetProperty("stars").GetInt32().ShouldBe(5);
        job.GetProperty("myRating").GetProperty("comment").ValueKind.ShouldBe(JsonValueKind.Null);
        job.TryGetProperty("otherRating", out _).ShouldBeFalse();
        job.GetProperty("client").GetProperty("name").GetString().ShouldBe("Ivana Nikolić"); // still Done: contact stays
    }

    [Fact]
    public async Task AC2_The_ratee_comes_from_the_job_never_the_body()
    {
        var s = await CancelScene.Done(factory);
        var stranger = await s.NewUser(UserRole.Worker);

        await Ok(await s.RateRaw(s.Ana, $$"""{"stars":3,"rateeId":"{{stranger.Id}}","raterId":"{{stranger.Id}}"}"""));

        var rating = (await s.RatingsOf()).Single();
        rating.RaterId.ShouldBe(s.Ana.Id);
        rating.RateeId.ShouldBe(s.Jelena.Id);
    }

    [Fact]
    public async Task AC3_After_a_reload_my_rating_is_still_there_and_the_other_side_does_not_see_it()
    {
        var s = await CancelScene.Done(factory);
        await Ok(await s.Rate(s.Ana, 2, "Late"));

        var mine = await Ok(await s.Get(s.Ana));
        mine.GetProperty("myRating").GetProperty("stars").GetInt32().ShouldBe(2);
        mine.TryGetProperty("otherRating", out _).ShouldBeFalse();

        var theirs = await Ok(await s.Get(s.Jelena));
        theirs.TryGetProperty("myRating", out _).ShouldBeFalse();
        theirs.TryGetProperty("otherRating", out _).ShouldBeFalse();
        theirs.GetProperty("status").GetString().ShouldBe("done");
    }

    [Fact]
    public async Task AC5_A_second_rating_by_the_same_person_is_409_already_rated_and_keeps_the_first()
    {
        var s = await CancelScene.Done(factory);
        await Ok(await s.Rate(s.Ana, 4, "First"));

        await Problem(await s.Rate(s.Ana, 1, "Second"), HttpStatusCode.Conflict, "already_rated");

        var stored = (await s.RatingsOf()).Single();
        stored.Stars.ShouldBe(4);
        stored.Comment.ShouldBe("First");
    }

    [Fact]
    public async Task AC2_A_double_tap_gives_one_200_one_409_and_one_stored_rating()
    {
        for (var i = 0; i < 10; i++)
        {
            var s = await CancelScene.Done(factory);
            var results = await Task.WhenAll(s.Rate(s.Ana, 5), s.Rate(s.Ana, 5));

            results.Count(r => r.StatusCode == HttpStatusCode.OK).ShouldBe(1);
            await Problem(results.Single(r => r.StatusCode != HttpStatusCode.OK), HttpStatusCode.Conflict, "already_rated");
            (await s.RatingsOf()).Count.ShouldBe(1);
        }
    }

    // ---- US-0090 (reveal) ----

    [Fact]
    public async Task US0090_When_both_rated_the_job_is_closed_and_each_side_sees_both_ratings()
    {
        var s = await CancelScene.Done(factory);
        await Ok(await s.Rate(s.Ana, 5, "Great"));
        var worker = await Ok(await s.Rate(s.Jelena, 3, "Fine"));

        worker.GetProperty("status").GetString().ShouldBe("closed");
        worker.GetProperty("myRating").GetProperty("stars").GetInt32().ShouldBe(3);
        worker.GetProperty("otherRating").GetProperty("stars").GetInt32().ShouldBe(5);
        worker.GetProperty("otherRating").GetProperty("comment").GetString().ShouldBe("Great");
        worker.GetProperty("clientFirstName").GetString().ShouldBe("Test");

        var client = await Ok(await s.Get(s.Ana));
        client.GetProperty("status").GetString().ShouldBe("closed");
        client.GetProperty("myRating").GetProperty("stars").GetInt32().ShouldBe(5);
        client.GetProperty("otherRating").GetProperty("stars").GetInt32().ShouldBe(3);
        client.GetProperty("otherRating").GetProperty("comment").GetString().ShouldBe("Fine");
    }

    [Fact]
    public async Task US0090_A_closed_job_hides_the_clients_private_details_from_the_worker_and_the_workers_phone_from_the_client()
    {
        var s = await CancelScene.Done(factory);
        await Ok(await s.Rate(s.Ana, 5));
        await Ok(await s.Rate(s.Jelena, 5));

        var worker = await Ok(await s.Get(s.Jelena));
        foreach (var key in new[] { "houseNumber", "entrance", "floor", "apartment", "addressNote", "client" })
            worker.TryGetProperty(key, out _).ShouldBeFalse(key);
        worker.GetProperty("clientFirstName").GetString().ShouldNotBeNullOrEmpty();

        var client = await Ok(await s.Get(s.Ana));
        client.GetProperty("bids").EnumerateArray().Any(b => b.TryGetProperty("workerPhone", out _)).ShouldBeFalse();
    }

    [Fact]
    public async Task US0090_Rejected_bidders_and_strangers_never_get_ratings_or_the_client_name()
    {
        var s = await CancelScene.Done(factory);
        await Ok(await s.Rate(s.Ana, 5));
        await Ok(await s.Rate(s.Jelena, 5));

        var nikola = await Ok(await s.Get(s.Nikola));
        foreach (var key in new[] { "myRating", "otherRating", "clientFirstName", "client" })
            nikola.TryGetProperty(key, out _).ShouldBeFalse(key);

        var other = await s.NewUser(UserRole.Client);
        await Problem(await s.Get(other), HttpStatusCode.NotFound, "job_not_found");
    }

    [Fact]
    public async Task US0090_Jobs_list_and_me_do_not_show_the_other_sides_rating_until_both_rated()
    {
        var s = await CancelScene.Done(factory);
        await Ok(await s.Rate(s.Jelena, 1, "Rude client"));

        var list = await Ok(await s.Ana.Http.GetAsync("/api/jobs/mine"));
        var item = list.GetProperty("items").EnumerateArray().Single(i => i.GetProperty("id").GetGuid() == s.Job);
        item.TryGetProperty("myRating", out _).ShouldBeFalse();
        item.TryGetProperty("otherRating", out _).ShouldBeFalse();

        var me = await s.Ana.Http.GetStringAsync("/api/me");
        me.ShouldNotContain("Rude client");
    }
}
