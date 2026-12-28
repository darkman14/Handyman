using System.Net;
using Handyman.Api.Domain.Entities;
using Handyman.Api.Tests.Infrastructure;
using Shouldly;
using static Handyman.Api.Tests.Acceptance.CancelScene;

namespace Handyman.Api.Tests.Acceptance;

/// <summary>US-0086: caller and state rules for POST /api/jobs/{id}/finish.</summary>
public class US_0086_FinishRulesTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    [Fact]
    public async Task AC1_Finish_without_a_token_is_401()
    {
        var s = await Hired(factory);
        (await factory.CreateClient().PostAsync($"/api/jobs/{s.Job}/finish", null)).StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
    }

    [Fact]
    public async Task AC1_Blocked_caller_gets_403_user_blocked_before_any_lookup()
    {
        var s = await Hired(factory);
        await factory.SetBlockedAtAsync(s.Jelena.Id, DateTimeOffset.UtcNow);

        await Problem(await s.Finish(s.Jelena), HttpStatusCode.Forbidden, "user_blocked");
        (await s.StatusOf()).ShouldBe(JobStatus.Assigned);
    }

    [Fact]
    public async Task AC1_Caller_without_a_profile_gets_404_profile_missing_even_for_an_unknown_job()
    {
        var s = await Hired(factory);
        var id = Guid.NewGuid();
        var http = factory.ClientFor(id);

        await Problem(await http.PostAsync($"/api/jobs/{Guid.NewGuid()}/finish", null), HttpStatusCode.NotFound, "profile_missing");
    }

    [Fact]
    public async Task AC2_Admin_gets_403_not_allowed_and_the_job_is_unchanged()
    {
        var s = await Hired(factory);
        var admin = await s.NewUser(UserRole.Admin);

        await Problem(await s.Finish(admin), HttpStatusCode.Forbidden, "not_allowed");
        (await s.StatusOf()).ShouldBe(JobStatus.Assigned);
    }

    [Fact]
    public async Task AC3_Unknown_job_and_another_clients_job_are_404()
    {
        var s = await Hired(factory);
        var other = await s.NewUser(UserRole.Client);

        await Problem(await s.Ana.Http.PostAsync($"/api/jobs/{Guid.NewGuid()}/finish", null), HttpStatusCode.NotFound, "job_not_found");
        await Problem(await s.Finish(other), HttpStatusCode.NotFound, "job_not_found");
        (await s.StatusOf()).ShouldBe(JobStatus.Assigned);
    }

    [Fact]
    public async Task AC3_A_worker_on_an_open_job_even_with_a_bid_or_matching_gets_404()
    {
        var s = await Hired(factory);
        await s.SetStatus(JobStatus.Open);
        var matching = await s.NewWorker();

        await Problem(await s.Finish(matching), HttpStatusCode.NotFound, "job_not_found");
        await Problem(await s.Finish(s.Nikola), HttpStatusCode.NotFound, "job_not_found");
    }

    [Fact]
    public async Task AC3_Any_job_of_a_blocked_client_is_404_for_a_worker()
    {
        var s = await Hired(factory);
        await factory.SetBlockedAtAsync(s.Ana.Id, DateTimeOffset.UtcNow);

        await Problem(await s.Finish(s.Jelena), HttpStatusCode.NotFound, "job_not_found");
        (await s.StatusOf()).ShouldBe(JobStatus.Assigned);
    }

    [Fact]
    public async Task AC4_Client_on_an_open_job_gets_409_job_not_assigned()
    {
        var s = await Hired(factory);
        await s.SetStatus(JobStatus.Open);

        await Problem(await s.Finish(s.Ana), HttpStatusCode.Conflict, "job_not_assigned");
        (await s.StatusOf()).ShouldBe(JobStatus.Open);
    }

    [Theory]
    [InlineData(JobStatus.Done)]
    [InlineData(JobStatus.Closed)]
    [InlineData(JobStatus.Cancelled)]
    public async Task AC4_Client_and_hired_worker_get_409_on_a_finished_state_job(JobStatus status)
    {
        var s = await Hired(factory);
        await s.SetStatus(status);

        await Problem(await s.Finish(s.Ana), HttpStatusCode.Conflict, "job_not_assigned");
        await Problem(await s.Finish(s.Jelena), HttpStatusCode.Conflict, "job_not_assigned");
        (await s.StatusOf()).ShouldBe(status);
    }

    [Fact]
    public async Task AC5_Hired_worker_with_approval_pending_again_can_finish()
    {
        var s = await Hired(factory);
        await s.Revoke(s.Jelena.Id);

        (await Ok(await s.Finish(s.Jelena))).GetProperty("status").GetString().ShouldBe("done");
    }

    [Fact]
    public async Task AC5_A_caller_who_owes_a_rating_on_another_job_can_finish_this_one()
    {
        var s2 = await Hired(factory);
        // Ana owes a rating on this finished job.
        await Ok(await s2.Finish(s2.Ana));

        // Give Ana a second Assigned job with the same hired worker.
        var second = await s2.Db(async db =>
        {
            var job = Job.Post(s2.Ana.Id, s2.W.Trade, "Second job", "Second description.", s2.W.Hood, "Bežanijska kosa", "7", null, null, null, null, null, DateTimeOffset.UtcNow);
            var bid = Bid.Create(job, s2.Jelena.Id, DateTimeOffset.UtcNow.AddDays(1), DateTimeOffset.UtcNow.AddDays(1).AddHours(2), 1000, 2000, null, DateTimeOffset.UtcNow);
            db.Jobs.Add(job);
            db.Bids.Add(bid);
            await db.SaveChangesAsync();
            job.Hire(bid, [bid]);
            await db.SaveChangesAsync();
            return job.Id;
        });

        var r = await s2.Ana.Http.PostAsync($"/api/jobs/{second}/finish", null);
        (await Ok(r)).GetProperty("status").GetString().ShouldBe("done");
    }

    [Fact]
    public async Task Malformed_job_id_and_an_unexpected_body_are_handled()
    {
        var s = await Hired(factory);
        (await s.Ana.Http.PostAsync("/api/jobs/not-a-guid/finish", null)).StatusCode.ShouldBe(HttpStatusCode.NotFound);

        var r = await s.Ana.Http.PostAsync($"/api/jobs/{s.Job}/finish", new StringContent("{\"x\":1}", System.Text.Encoding.UTF8, "application/json"));
        r.StatusCode.ShouldBe(HttpStatusCode.OK, await r.Content.ReadAsStringAsync());
    }

    [Fact]
    public async Task A_client_whose_hired_worker_is_blocked_can_still_finish()
    {
        var s = await Hired(factory);
        await factory.SetBlockedAtAsync(s.Jelena.Id, DateTimeOffset.UtcNow);

        (await Ok(await s.Finish(s.Ana))).GetProperty("status").GetString().ShouldBe("done");
    }
}
