using System.Net;
using Handyman.Api.Domain.Entities;
using Handyman.Api.Tests.Infrastructure;
using Microsoft.EntityFrameworkCore;
using Shouldly;
using static Handyman.Api.Tests.Acceptance.CancelScene;

namespace Handyman.Api.Tests.Acceptance;

/// <summary>US-0086: caller and state rules for POST /api/jobs/{id}/cancel (gaps left by the US-0083/0084/0096 tests).</summary>
public class US_0086_CancelRulesTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    private static Task<DateTimeOffset?> FinishedAt(CancelScene s) => s.Db(db => db.Jobs.Where(j => j.Id == s.Job).Select(j => j.FinishedAt).SingleAsync());

    [Fact]
    public async Task AC1_Blocked_caller_gets_403_user_blocked_even_for_an_unknown_job()
    {
        var s = await Hired(factory);
        await factory.SetBlockedAtAsync(s.Jelena.Id, DateTimeOffset.UtcNow);

        await Problem(await s.Jelena.Http.PostAsync($"/api/jobs/{Guid.NewGuid()}/cancel", null), HttpStatusCode.Forbidden, "user_blocked");
    }

    [Fact]
    public async Task AC1_No_profile_gets_404_profile_missing_for_an_unknown_job()
    {
        var s = await Hired(factory);
        var http = factory.ClientFor(Guid.NewGuid());

        await Problem(await http.PostAsync($"/api/jobs/{Guid.NewGuid()}/cancel", null), HttpStatusCode.NotFound, "profile_missing");
    }

    [Fact]
    public async Task AC2_Admin_gets_403_not_allowed_on_cancel_and_the_job_is_unchanged()
    {
        var s = await Hired(factory);
        var admin = await s.NewUser(UserRole.Admin);

        await Problem(await s.Cancel(admin), HttpStatusCode.Forbidden, "not_allowed");
        await Problem(await admin.Http.PostAsync($"/api/jobs/{Guid.NewGuid()}/cancel", null), HttpStatusCode.Forbidden, "not_allowed");
        (await s.StatusOf()).ShouldBe(JobStatus.Assigned);
    }

    [Fact]
    public async Task AC3_Cancel_by_a_worker_with_no_bid_is_404_on_an_assigned_job()
    {
        var s = await Hired(factory);
        var stranger = await s.NewWorker();

        await Problem(await s.Cancel(stranger), HttpStatusCode.NotFound, "job_not_found");
        (await s.StatusOf()).ShouldBe(JobStatus.Assigned);
    }

    [Fact]
    public async Task AC3_Cancel_by_a_rejected_bidder_is_404_job_not_found_on_an_assigned_job()
    {
        var s = await Hired(factory);

        await Problem(await s.Cancel(s.Nikola), HttpStatusCode.NotFound, "job_not_found");
        (await s.StatusOf()).ShouldBe(JobStatus.Assigned);
    }

    [Fact]
    public async Task AC3_Cancel_by_a_worker_whose_bid_was_withdrawn_is_404_job_not_found_on_an_assigned_job()
    {
        var s = await Hired(factory);
        await s.Db(db => db.Bids.Where(b => b.Id == s.NikolaBid).ExecuteUpdateAsync(x => x.SetProperty(b => b.Status, BidStatus.Withdrawn)));

        await Problem(await s.Cancel(s.Nikola), HttpStatusCode.NotFound, "job_not_found");
        (await s.StatusOf()).ShouldBe(JobStatus.Assigned);
    }

    [Fact]
    public async Task AC3_Cancel_by_a_rejected_bidder_is_404_on_a_cancelled_or_done_job_too()
    {
        var s = await Hired(factory);
        await s.SetStatus(JobStatus.Done);

        await Problem(await s.Cancel(s.Nikola), HttpStatusCode.NotFound, "job_not_found");
    }

    [Fact]
    public async Task AC3_Any_job_of_a_blocked_client_is_404_when_a_worker_cancels()
    {
        var s = await Hired(factory);
        await factory.SetBlockedAtAsync(s.Ana.Id, DateTimeOffset.UtcNow);

        await Problem(await s.Cancel(s.Jelena), HttpStatusCode.NotFound, "job_not_found");
        (await s.StatusOf()).ShouldBe(JobStatus.Assigned);
    }

    [Fact]
    public async Task AC3_Another_clients_assigned_job_and_a_malformed_id_are_404()
    {
        var s = await Hired(factory);
        var other = await s.NewUser(UserRole.Client);

        await Problem(await s.Cancel(other), HttpStatusCode.NotFound, "job_not_found");
        (await s.Ana.Http.PostAsync("/api/jobs/not-a-guid/cancel", null)).StatusCode.ShouldBe(HttpStatusCode.NotFound);
    }

    [Theory]
    [InlineData(JobStatus.Done)]
    [InlineData(JobStatus.Closed)]
    [InlineData(JobStatus.Cancelled)]
    public async Task AC4_Client_and_hired_worker_get_409_job_not_cancellable_and_nothing_changes(JobStatus status)
    {
        var s = await Hired(factory);
        await s.SetStatus(status);

        await Problem(await s.Cancel(s.Ana), HttpStatusCode.Conflict, "job_not_cancellable");
        await Problem(await s.Cancel(s.Jelena), HttpStatusCode.Conflict, "job_not_cancellable");
        (await s.StatusOf()).ShouldBe(status);
        (await s.Db(db => db.Jobs.Where(j => j.Id == s.Job).Select(j => j.CancelledById).SingleAsync())).ShouldBeNull();
    }

    [Fact]
    public async Task AC4_Cancelling_a_finished_job_leaves_status_done_and_finished_at()
    {
        var s = await Hired(factory);
        await Ok(await s.Finish(s.Ana));
        var finished = await FinishedAt(s);

        await Problem(await s.Cancel(s.Jelena), HttpStatusCode.Conflict, "job_not_cancellable");

        (await s.StatusOf()).ShouldBe(JobStatus.Done);
        (await FinishedAt(s)).ShouldBe(finished);
    }

    [Fact]
    public async Task AC4_A_cancelled_job_has_no_finish_time()
    {
        var s = await Hired(factory);
        await Ok(await s.Cancel(s.Jelena));

        (await FinishedAt(s)).ShouldBeNull();
        await Problem(await s.Finish(s.Ana), HttpStatusCode.Conflict, "job_not_assigned");
    }

    [Fact]
    public async Task AC5_Hired_worker_with_approval_pending_again_can_cancel()
    {
        var s = await Hired(factory);
        await s.Revoke(s.Jelena.Id);

        (await Ok(await s.Cancel(s.Jelena))).GetProperty("status").GetString().ShouldBe("cancelled");
    }

    [Fact]
    public async Task AC5_A_client_whose_hired_worker_is_blocked_can_still_cancel()
    {
        var s = await Hired(factory);
        await factory.SetBlockedAtAsync(s.Jelena.Id, DateTimeOffset.UtcNow);

        (await Ok(await s.Cancel(s.Ana))).GetProperty("status").GetString().ShouldBe("cancelled");
    }

    [Fact]
    public async Task AC5_A_caller_who_owes_a_rating_on_another_job_can_cancel_this_assigned_job_both_sides()
    {
        var s = await Hired(factory);
        await Ok(await s.Finish(s.Ana)); // both Ana and Jelena now owe a rating

        var second = await s.Db(async db =>
        {
            var job = Job.Post(s.Ana.Id, s.W.Trade, "Second job", "Second description.", s.W.Hood, "Bežanijska kosa", "7", null, null, null, null, null, DateTimeOffset.UtcNow);
            var bid = Bid.Create(job, s.Jelena.Id, DateTimeOffset.UtcNow.AddDays(1), DateTimeOffset.UtcNow.AddDays(1).AddHours(2), 1000, 2000, null, DateTimeOffset.UtcNow);
            db.Jobs.Add(job);
            db.Bids.Add(bid);
            await db.SaveChangesAsync();
            job.Hire(bid, [bid]);
            await db.SaveChangesAsync();
            return job.Id;
        });

        (await Ok(await s.Jelena.Http.PostAsync($"/api/jobs/{second}/cancel", null))).GetProperty("status").GetString().ShouldBe("cancelled");
    }

    [Fact]
    public async Task Cancel_ignores_an_unexpected_body()
    {
        var s = await Hired(factory);
        var r = await s.Ana.Http.PostAsync($"/api/jobs/{s.Job}/cancel", new StringContent("{\"x\":1}", System.Text.Encoding.UTF8, "application/json"));
        r.StatusCode.ShouldBe(HttpStatusCode.OK, await r.Content.ReadAsStringAsync());
    }

    [Fact]
    public async Task Finish_by_a_withdrawn_bidder_on_an_assigned_job_is_404()
    {
        var s = await Hired(factory);
        await s.Db(db => db.Bids.Where(b => b.Id == s.NikolaBid).ExecuteUpdateAsync(x => x.SetProperty(b => b.Status, BidStatus.Withdrawn)));

        await Problem(await s.Finish(s.Nikola), HttpStatusCode.NotFound, "job_not_found");
        (await s.StatusOf()).ShouldBe(JobStatus.Assigned);
    }

    [Fact]
    public async Task Finish_stores_finished_at_and_no_cancel_marker()
    {
        var s = await Hired(factory);
        await Ok(await s.Finish(s.Jelena));

        (await FinishedAt(s)).ShouldNotBeNull();
        (await s.Db(db => db.Jobs.Where(j => j.Id == s.Job).Select(j => j.CancelledById).SingleAsync())).ShouldBeNull();
    }
}
