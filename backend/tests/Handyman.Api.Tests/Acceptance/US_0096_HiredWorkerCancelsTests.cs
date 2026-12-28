using System.Net;
using System.Net.Http.Json;
using Handyman.Api.Domain.Entities;
using Handyman.Api.Tests.Infrastructure;
using Shouldly;
using static Handyman.Api.Tests.Acceptance.CancelScene;

namespace Handyman.Api.Tests.Acceptance;

/// <summary>US-0096: the hired worker cancels an Assigned job. Every test builds its own data.</summary>
public class US_0096_HiredWorkerCancelsTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    [Fact]
    public async Task AC2_Cancel_by_the_hired_worker_answers_the_worker_shape_cancelled_street_only()
    {
        var s = await Hired(factory);

        var job = await Ok(await s.Cancel(s.Jelena));

        job.GetProperty("status").GetString().ShouldBe("cancelled");
        job.GetProperty("cancelledBy").GetString().ShouldBe("worker");
        ShouldBeStreetOnly(job);
        job.GetRawText().ShouldNotContain(s.Ana.Phone);

        var again = await Ok(await s.Get(s.Jelena));
        ShouldBeStreetOnly(again);
        again.GetProperty("cancelledBy").GetString().ShouldBe("worker");
    }

    [Fact]
    public async Task AC2_My_bids_shows_the_accepted_bid_on_a_cancelled_job()
    {
        var s = await Hired(factory);
        await Ok(await s.Cancel(s.Jelena));

        var bid = (await Ok(await s.Jelena.Http.GetAsync("/api/bids/mine"))).GetProperty("items").EnumerateArray().Single(b => b.GetProperty("jobId").GetGuid() == s.Job);

        bid.GetProperty("status").GetString().ShouldBe("accepted");
        bid.GetProperty("jobStatus").GetString().ShouldBe("cancelled");
    }

    [Fact]
    public async Task AC3_The_client_sees_cancelled_by_worker_without_the_worker_phone_and_keeps_the_address()
    {
        var s = await Hired(factory);
        await Ok(await s.Cancel(s.Jelena));

        var job = await Ok(await s.Get(s.Ana));

        job.GetProperty("status").GetString().ShouldBe("cancelled");
        job.GetProperty("cancelledBy").GetString().ShouldBe("worker");
        job.GetRawText().ShouldNotContain(s.Jelena.Phone);
        job.GetProperty("houseNumber").GetString().ShouldBe("24");
        var accepted = job.GetProperty("bids").EnumerateArray().Single(b => b.GetProperty("status").GetString() == "accepted");
        accepted.GetProperty("workerId").GetGuid().ShouldBe(s.Jelena.Id); // the page names Jelena from the accepted bid

        var mine = await Ok(await s.Ana.Http.GetAsync("/api/jobs/mine"));
        mine.GetRawText().ShouldContain("cancelled");
    }

    [Fact]
    public async Task AC3_Nobody_owes_a_rating_after_the_worker_cancels()
    {
        var s = await Hired(factory);
        await Ok(await s.Cancel(s.Jelena));

        var post = await s.Ana.Http.PostAsJsonAsync("/api/jobs", new
        {
            tradeId = s.W.Trade,
            title = "Leaking tap in the kitchen",
            description = "The tap drips all night long.",
            areaId = s.W.Hood,
            street = "Bežanijska kosa",
            houseNumber = "24",
        });
        post.StatusCode.ShouldBe(HttpStatusCode.Created, await post.Content.ReadAsStringAsync());
        var newJob = (await post.Content.ReadFromJsonAsync<System.Text.Json.JsonElement>()).GetProperty("id").GetGuid();

        var bid = await s.Jelena.Http.PostAsJsonAsync($"/api/jobs/{newJob}/bids", new
        {
            arrivalWindowStart = DateTimeOffset.UtcNow.AddDays(1),
            arrivalWindowEnd = DateTimeOffset.UtcNow.AddDays(1).AddHours(2),
            diagnosticFee = 1000,
            hourlyRate = 2000,
        });
        bid.StatusCode.ShouldBe(HttpStatusCode.Created, await bid.Content.ReadAsStringAsync());
    }

    [Fact]
    public async Task AC4_Each_side_sees_who_cancelled_and_the_rejected_bidder_does_not()
    {
        var byClient = await Hired(factory);
        await Ok(await byClient.Cancel(byClient.Ana));
        (await Ok(await byClient.Get(byClient.Ana))).GetProperty("cancelledBy").GetString().ShouldBe("client");
        (await Ok(await byClient.Get(byClient.Jelena))).GetProperty("cancelledBy").GetString().ShouldBe("client");
        (await Ok(await byClient.Get(byClient.Nikola))).TryGetProperty("cancelledBy", out _).ShouldBeFalse();

        var byWorker = await Hired(factory);
        await Ok(await byWorker.Cancel(byWorker.Jelena));
        (await Ok(await byWorker.Get(byWorker.Ana))).GetProperty("cancelledBy").GetString().ShouldBe("worker");
        (await Ok(await byWorker.Get(byWorker.Jelena))).GetProperty("cancelledBy").GetString().ShouldBe("worker");
        var nikola = await Ok(await byWorker.Get(byWorker.Nikola));
        nikola.TryGetProperty("cancelledBy", out _).ShouldBeFalse();
        ShouldBeStreetOnly(nikola);
    }

    [Theory]
    [InlineData(JobStatus.Done)]
    [InlineData(JobStatus.Closed)]
    [InlineData(JobStatus.Cancelled)]
    public async Task AC5_Cancel_by_the_hired_worker_gives_409_job_not_cancellable_when_the_job_is_no_longer_Assigned(JobStatus status)
    {
        var s = await Hired(factory);
        await s.SetStatus(status);

        await Problem(await s.Cancel(s.Jelena), HttpStatusCode.Conflict, "job_not_cancellable");
    }

    [Fact]
    public async Task AC5_Cancel_after_the_client_cancelled_gives_409()
    {
        var s = await Hired(factory);
        await Ok(await s.Cancel(s.Ana));

        await Problem(await s.Cancel(s.Jelena), HttpStatusCode.Conflict, "job_not_cancellable");
    }

    [Fact]
    public async Task A_worker_whose_approval_was_revoked_can_still_cancel_the_hired_job()
    {
        var s = await Hired(factory);
        await s.Revoke(s.Jelena.Id);

        var job = await Ok(await s.Cancel(s.Jelena));

        job.GetProperty("status").GetString().ShouldBe("cancelled");
        job.GetProperty("cancelledBy").GetString().ShouldBe("worker");
    }

    [Fact]
    public async Task The_worker_who_cancelled_cannot_bid_on_the_job_again()
    {
        var s = await Hired(factory);
        await Ok(await s.Cancel(s.Jelena));

        var bid = await s.Jelena.Http.PostAsJsonAsync($"/api/jobs/{s.Job}/bids", new
        {
            arrivalWindowStart = DateTimeOffset.UtcNow.AddDays(1),
            arrivalWindowEnd = DateTimeOffset.UtcNow.AddDays(1).AddHours(2),
            diagnosticFee = 1000,
            hourlyRate = 2000,
        });

        await Problem(bid, HttpStatusCode.Conflict, "job_not_open");
    }

    [Fact]
    public async Task AC1_Only_the_hired_worker_may_cancel_other_workers_get_403_or_404_and_nothing_changes()
    {
        var s = await Hired(factory);
        var stranger = await s.NewWorker();

        await Problem(await s.Cancel(s.Nikola), HttpStatusCode.NotFound, "job_not_found");
        await Problem(await s.Cancel(stranger), HttpStatusCode.NotFound, "job_not_found");

        (await s.Db(db => Task.FromResult(db.Jobs.Where(j => j.Id == s.Job).Select(j => j.Status).Single()))).ShouldBe(JobStatus.Assigned);
    }
}
