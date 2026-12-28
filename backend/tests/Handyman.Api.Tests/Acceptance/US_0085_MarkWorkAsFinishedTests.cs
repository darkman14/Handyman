using System.Net;
using System.Net.Http.Json;
using Handyman.Api.Domain.Entities;
using Handyman.Api.Tests.Infrastructure;
using Microsoft.EntityFrameworkCore;
using Shouldly;
using static Handyman.Api.Tests.Acceptance.CancelScene;

namespace Handyman.Api.Tests.Acceptance;

/// <summary>US-0085: client or hired worker finishes an Assigned job. AC2 (dialog) is app-side. Every test builds its own data.</summary>
public class US_0085_MarkWorkAsFinishedTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    [Fact]
    public async Task AC3_Client_finish_answers_200_client_shape_done_with_finished_at_set()
    {
        var s = await Hired(factory);
        var before = DateTimeOffset.UtcNow.AddMinutes(-1);

        var job = await Ok(await s.Finish(s.Ana));

        job.GetProperty("status").GetString().ShouldBe("done");
        job.GetProperty("bids").ValueKind.ShouldBe(System.Text.Json.JsonValueKind.Array);
        var finishedAt = await s.Db(db => db.Jobs.Where(j => j.Id == s.Job).Select(j => j.FinishedAt).SingleAsync());
        finishedAt.ShouldNotBeNull();
        finishedAt!.Value.ShouldBeGreaterThan(before);
    }

    [Fact]
    public async Task AC3_Worker_finish_answers_200_worker_shape_done()
    {
        var s = await Hired(factory);

        var job = await Ok(await s.Finish(s.Jelena));

        job.GetProperty("status").GetString().ShouldBe("done");
        job.TryGetProperty("bids", out _).ShouldBeFalse();
        job.GetProperty("myBid").GetProperty("status").GetString().ShouldBe("accepted");
        (await s.StatusOf()).ShouldBe(JobStatus.Done);
    }

    [Fact]
    public async Task AC3_The_other_side_sees_done_after_a_client_finish()
    {
        var s = await Hired(factory);
        await Ok(await s.Finish(s.Ana));

        (await Ok(await s.Get(s.Jelena))).GetProperty("status").GetString().ShouldBe("done");
    }

    [Fact]
    public async Task AC3_The_other_side_sees_done_after_a_worker_finish()
    {
        var s = await Hired(factory);
        await Ok(await s.Finish(s.Jelena));

        (await Ok(await s.Get(s.Ana))).GetProperty("status").GetString().ShouldBe("done");
    }

    [Fact]
    public async Task AC4_Done_job_keeps_full_address_and_phones_for_both_sides()
    {
        var s = await Hired(factory);
        await Ok(await s.Finish(s.Ana));

        var forWorker = await Ok(await s.Get(s.Jelena));
        forWorker.GetProperty("houseNumber").GetString().ShouldBe("24");
        forWorker.GetProperty("entrance").GetString().ShouldBe("2");
        forWorker.GetProperty("floor").GetString().ShouldBe("3");
        forWorker.GetProperty("apartment").GetString().ShouldBe("12");
        forWorker.GetProperty("addressNote").GetString().ShouldBe("Ring twice");
        forWorker.GetRawText().ShouldContain(s.Ana.Phone);

        var forClient = await Ok(await s.Get(s.Ana));
        forClient.GetProperty("houseNumber").GetString().ShouldBe("24");
        forClient.GetRawText().ShouldContain(s.Jelena.Phone);
    }

    [Fact]
    public async Task AC4_The_finish_answer_itself_keeps_address_and_phone()
    {
        var s = await Hired(factory);
        var forWorker = await Ok(await s.Finish(s.Jelena));
        forWorker.GetProperty("houseNumber").GetString().ShouldBe("24");
        forWorker.GetRawText().ShouldContain(s.Ana.Phone);
    }

    [Fact]
    public async Task AC5_Finishing_again_is_409_job_not_assigned_for_both_sides()
    {
        var s = await Hired(factory);
        await Ok(await s.Finish(s.Ana));

        await Problem(await s.Finish(s.Ana), HttpStatusCode.Conflict, "job_not_assigned");
        await Problem(await s.Finish(s.Jelena), HttpStatusCode.Conflict, "job_not_assigned");
    }

    [Fact]
    public async Task AC5_Finishing_a_cancelled_job_is_409_job_not_assigned()
    {
        var s = await Hired(factory);
        await Ok(await s.Cancel(s.Ana));

        await Problem(await s.Finish(s.Ana), HttpStatusCode.Conflict, "job_not_assigned");
        await Problem(await s.Finish(s.Jelena), HttpStatusCode.Conflict, "job_not_assigned");
        (await s.StatusOf()).ShouldBe(JobStatus.Cancelled);
    }

    [Fact]
    public async Task AC5_A_closed_job_cannot_be_finished()
    {
        var s = await Hired(factory);
        await s.SetStatus(JobStatus.Closed);

        await Problem(await s.Finish(s.Ana), HttpStatusCode.Conflict, "job_not_assigned");
        await Problem(await s.Finish(s.Jelena), HttpStatusCode.Conflict, "job_not_assigned");
    }

    [Fact]
    public async Task Rejected_bidder_and_stranger_get_404_and_the_job_stays_assigned()
    {
        var s = await Hired(factory);
        var stranger = await s.NewWorker();

        await Problem(await s.Finish(s.Nikola), HttpStatusCode.NotFound, "job_not_found");
        await Problem(await s.Finish(stranger), HttpStatusCode.NotFound, "job_not_found");

        (await s.StatusOf()).ShouldBe(JobStatus.Assigned);
        (await s.Db(db => db.Jobs.Where(j => j.Id == s.Job).Select(j => j.FinishedAt).SingleAsync())).ShouldBeNull();
    }

    [Fact]
    public async Task After_a_finish_rating_pending_blocks_both_sides_from_posting_and_bidding()
    {
        var s = await Hired(factory);
        await Ok(await s.Finish(s.Ana));

        var post = await s.Ana.Http.PostAsJsonAsync("/api/jobs", new
        {
            tradeId = s.W.Trade,
            title = "Leaking tap in the kitchen",
            description = "The tap drips all night long.",
            areaId = s.W.Hood,
            street = "Bežanijska kosa",
            houseNumber = "24",
        });
        await Problem(post, HttpStatusCode.Conflict, "rating_pending");

        var other = await s.Db(async db =>
        {
            var j = Job.Post(s.Ana.Id, s.W.Trade, "Another job", "Another description.", s.W.Hood, "Bežanijska kosa", "5", null, null, null, null, null, DateTimeOffset.UtcNow);
            db.Jobs.Add(j);
            await db.SaveChangesAsync();
            return j.Id;
        });
        var bid = await s.Jelena.Http.PostAsJsonAsync($"/api/jobs/{other}/bids", new
        {
            arrivalWindowStart = DateTimeOffset.UtcNow.AddDays(1),
            arrivalWindowEnd = DateTimeOffset.UtcNow.AddDays(1).AddHours(2),
            diagnosticFee = 1000,
            hourlyRate = 2000,
        });
        await Problem(bid, HttpStatusCode.Conflict, "rating_pending");
    }
}
