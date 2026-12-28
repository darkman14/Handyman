using System.Net;
using System.Net.Http.Json;
using Handyman.Api.Domain.Entities;
using Handyman.Api.Tests.Infrastructure;
using Shouldly;
using static Handyman.Api.Tests.Acceptance.CancelScene;

namespace Handyman.Api.Tests.Acceptance;

/// <summary>US-0084: the client cancels an Assigned job. Every test builds its own data.</summary>
public class US_0084_ClientCancelsAfterHiringTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    [Fact]
    public async Task AC1_Cancel_after_hire_answers_200_cancelled_by_client()
    {
        var s = await Hired(factory);

        var job = await Ok(await s.Cancel(s.Ana));

        job.GetProperty("status").GetString().ShouldBe("cancelled");
        job.GetProperty("cancelledBy").GetString().ShouldBe("client");
        (await s.Db(db => Task.FromResult(db.Jobs.Where(j => j.Id == s.Job).Select(j => j.Status).Single()))).ShouldBe(JobStatus.Cancelled);
    }

    [Fact]
    public async Task AC2_The_hired_worker_gets_street_only_and_no_client_keys_after_the_client_cancels()
    {
        var s = await Hired(factory);
        var before = await Ok(await s.Get(s.Jelena));
        before.GetProperty("houseNumber").GetString().ShouldBe("24"); // the hired worker had the address while Assigned
        await Ok(await s.Cancel(s.Ana));

        var job = await Ok(await s.Get(s.Jelena));

        job.GetProperty("status").GetString().ShouldBe("cancelled");
        ShouldBeStreetOnly(job);
        job.GetProperty("cancelledBy").GetString().ShouldBe("client");
        job.GetRawText().ShouldNotContain(s.Ana.Phone);
    }

    [Fact]
    public async Task AC3_The_client_sees_no_worker_phone_but_keeps_the_full_address()
    {
        var s = await Hired(factory);
        (await Ok(await s.Get(s.Ana))).GetRawText().ShouldContain(s.Jelena.Phone); // phone shown while Assigned
        await Ok(await s.Cancel(s.Ana));

        var job = await Ok(await s.Get(s.Ana));

        job.GetProperty("status").GetString().ShouldBe("cancelled");
        job.GetProperty("cancelledBy").GetString().ShouldBe("client");
        job.GetRawText().ShouldNotContain(s.Jelena.Phone);
        foreach (var bid in job.GetProperty("bids").EnumerateArray())
            bid.TryGetProperty("workerPhone", out _).ShouldBeFalse();
        job.GetProperty("houseNumber").GetString().ShouldBe("24");
        job.GetProperty("entrance").GetString().ShouldBe("2");
        job.GetProperty("floor").GetString().ShouldBe("3");
        job.GetProperty("apartment").GetString().ShouldBe("12");
        job.GetProperty("addressNote").GetString().ShouldBe("Ring twice");
    }

    [Fact]
    public async Task AC3_The_cancel_answer_itself_carries_no_worker_phone()
    {
        var s = await Hired(factory);

        var job = await Ok(await s.Cancel(s.Ana));

        job.GetRawText().ShouldNotContain(s.Jelena.Phone);
        job.GetProperty("houseNumber").GetString().ShouldBe("24");
    }

    [Fact]
    public async Task AC4_My_bids_shows_the_hired_bid_accepted_on_a_cancelled_job_and_the_rejected_one_rejected()
    {
        var s = await Hired(factory);
        await Ok(await s.Cancel(s.Ana));

        var jelena = (await Ok(await s.Jelena.Http.GetAsync("/api/bids/mine"))).GetProperty("items").EnumerateArray().Single(b => b.GetProperty("jobId").GetGuid() == s.Job);
        jelena.GetProperty("status").GetString().ShouldBe("accepted");
        jelena.GetProperty("jobStatus").GetString().ShouldBe("cancelled");

        var nikola = (await Ok(await s.Nikola.Http.GetAsync("/api/bids/mine"))).GetProperty("items").EnumerateArray().Single(b => b.GetProperty("jobId").GetGuid() == s.Job);
        nikola.GetProperty("status").GetString().ShouldBe("rejected");
        nikola.GetProperty("jobStatus").GetString().ShouldBe("cancelled");
    }

    [Fact]
    public async Task The_rejected_bidder_gets_street_only_and_no_cancelledBy()
    {
        var s = await Hired(factory);
        await Ok(await s.Cancel(s.Ana));

        var job = await Ok(await s.Get(s.Nikola));

        ShouldBeStreetOnly(job);
        job.TryGetProperty("cancelledBy", out _).ShouldBeFalse();
        job.GetProperty("myBid").GetProperty("status").GetString().ShouldBe("rejected");
    }

    [Fact]
    public async Task AC5_Neither_side_owes_a_rating_for_a_job_cancelled_after_the_hire()
    {
        var s = await Hired(factory);
        await Ok(await s.Cancel(s.Ana));

        // Ana can post a new request.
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

        // Jelena can bid on another job (a second job of Ana's, Open).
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
    public async Task Cancelled_job_cannot_be_cancelled_again_or_bid_on_by_a_worker_without_a_bid()
    {
        var s = await Hired(factory);
        var stranger = await s.NewWorker();
        await Ok(await s.Cancel(s.Ana));

        await Problem(await s.Cancel(s.Ana), HttpStatusCode.Conflict, "job_not_cancellable");
        await Problem(await s.Get(stranger), HttpStatusCode.NotFound, "job_not_found");
    }

    [Fact]
    public async Task Cancel_after_hire_changes_no_bid_status()
    {
        var s = await Hired(factory);
        await Ok(await s.Cancel(s.Ana));

        var statuses = await s.Db(db => Task.FromResult(db.Bids.Where(b => b.JobId == s.Job).ToDictionary(b => b.Id, b => b.Status)));
        statuses[s.JelenaBid].ShouldBe(BidStatus.Accepted);
        statuses[s.NikolaBid].ShouldBe(BidStatus.Rejected);
    }
}
