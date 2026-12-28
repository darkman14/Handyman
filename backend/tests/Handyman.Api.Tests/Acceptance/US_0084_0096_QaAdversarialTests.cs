using System.Net;
using Handyman.Api.Domain.Entities;
using Handyman.Api.Tests.Infrastructure;
using Shouldly;
using static Handyman.Api.Tests.Acceptance.CancelScene;

namespace Handyman.Api.Tests.Acceptance;

/// <summary>QA gap tests for cancelling an Assigned job (US-0084, US-0096): races, blocked users, wrong callers, raw JSON.</summary>
public class US_0084_0096_QaAdversarialTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    [Fact]
    public async Task Client_and_hired_worker_cancelling_at_once_one_wins_one_gets_409()
    {
        var s = await Hired(factory);

        var results = await Task.WhenAll(s.Cancel(s.Ana), s.Cancel(s.Jelena));

        results.Count(r => r.StatusCode == HttpStatusCode.OK).ShouldBe(1);
        results.Count(r => r.StatusCode == HttpStatusCode.Conflict).ShouldBe(1);
        var winner = (await Ok(await s.Get(s.Ana))).GetProperty("cancelledBy").GetString();
        (await Ok(await s.Get(s.Jelena))).GetProperty("cancelledBy").GetString().ShouldBe(winner);
    }

    [Fact]
    public async Task Another_client_cannot_cancel_an_assigned_job()
    {
        var s = await Hired(factory);
        var other = await s.NewUser(UserRole.Client);

        await Problem(await s.Cancel(other), HttpStatusCode.NotFound, "job_not_found");

        (await s.Db(db => Task.FromResult(db.Jobs.Where(j => j.Id == s.Job).Select(j => j.Status).Single()))).ShouldBe(JobStatus.Assigned);
    }

    [Fact]
    public async Task A_blocked_hired_worker_cannot_cancel()
    {
        var s = await Hired(factory);
        await factory.SetBlockedAtAsync(s.Jelena.Id, DateTimeOffset.UtcNow);

        await Problem(await s.Cancel(s.Jelena), HttpStatusCode.Forbidden, "user_blocked");

        (await s.Db(db => Task.FromResult(db.Jobs.Where(j => j.Id == s.Job).Select(j => j.Status).Single()))).ShouldBe(JobStatus.Assigned);
    }

    [Fact]
    public async Task A_blocked_client_cannot_cancel_an_assigned_job()
    {
        var s = await Hired(factory);
        await factory.SetBlockedAtAsync(s.Ana.Id, DateTimeOffset.UtcNow);

        await Problem(await s.Cancel(s.Ana), HttpStatusCode.Forbidden, "user_blocked");
    }

    [Fact]
    public async Task Cancel_without_a_token_is_401()
    {
        var s = await Hired(factory);

        var r = await factory.CreateClient().PostAsync($"/api/jobs/{s.Job}/cancel", null);

        r.StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
    }

    [Fact]
    public async Task Cancelled_by_the_worker_the_rejected_bidder_json_has_no_client_keys_or_phones()
    {
        var s = await Hired(factory);
        await Ok(await s.Cancel(s.Jelena));

        var raw = (await Ok(await s.Get(s.Nikola))).GetRawText();

        raw.ShouldNotContain(s.Ana.Phone);
        raw.ShouldNotContain(s.Jelena.Phone);
        raw.ShouldNotContain("workerPhone");
    }

    [Fact]
    public async Task The_cancel_answer_to_the_worker_and_the_later_GET_have_the_same_keys()
    {
        var s = await Hired(factory);

        var answer = await Ok(await s.Cancel(s.Jelena));
        var get = await Ok(await s.Get(s.Jelena));

        answer.EnumerateObject().Select(p => p.Name).Order().ShouldBe(get.EnumerateObject().Select(p => p.Name).Order());
    }

    [Fact]
    public async Task A_cancelled_assigned_job_creates_no_rating_obligation_for_either_side()
    {
        var s = await Hired(factory);
        await Ok(await s.Cancel(s.Jelena));

        var rows = await s.Db(db => Task.FromResult(db.Ratings.Count(r => r.JobId == s.Job)));
        rows.ShouldBe(0);
    }
}
