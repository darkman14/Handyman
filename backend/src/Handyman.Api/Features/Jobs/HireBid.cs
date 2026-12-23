using Handyman.Api.Auth;
using Handyman.Api.Cqrs;
using Handyman.Api.Infrastructure;

namespace Handyman.Api.Features.Jobs;

/// <summary>Body of POST /api/jobs/{id}/hire. A missing, non-GUID or wrongly typed bidId is 400 validation_failed naming bidId. Other properties are ignored.</summary>
public sealed record HireBidRequest(Guid BidId);

/// <summary>
/// Hires one bid: the job becomes Assigned, the bid Accepted, other active bids Rejected, withdrawn bids stay Withdrawn. No un-hire.
/// Answers 200 with the updated job in the client shape (the hired bid carries the worker's phone). Not rating-gated.
/// Order of checks: 401, 403 user_blocked, 404 profile_missing, 403 not_allowed (not a client), 400 validation_failed (bidId),
/// 404 job_not_found (unknown or another client's job), 409 job_not_open, 404 bid_not_found (unknown, another job's, or a blocked
/// worker's bid), 409 bid_not_active (withdrawn). Concurrent hire, bid or withdraw on the same job: one wins, the other gets a 409.
/// </summary>
public sealed record HireBidCommand(Guid ClientId, Guid JobId, LenientBody<HireBidRequest> Body) : ICommand<ClientJobResponse>;

public sealed class HireBidHandler : ICommandHandler<HireBidCommand, ClientJobResponse>
{
    public Task<ClientJobResponse> Handle(HireBidCommand command, CancellationToken ct) =>
        throw new NotImplementedException("US-0077, US-0078, US-0079");
}

public static class HireBid
{
    public static void Map(RouteGroupBuilder api) =>
        api.MapPost("/jobs/{id:guid}/hire", async (Guid id, LenientBody<HireBidRequest> body, System.Security.Claims.ClaimsPrincipal user, ICommandHandler<HireBidCommand, ClientJobResponse> handler, CancellationToken ct) =>
                Results.Ok(await handler.Handle(new HireBidCommand(user.Id(), id, body), ct)))
            .WithName("HireBid")
            .Accepts<HireBidRequest>("application/json")
            .Produces<ClientJobResponse>(StatusCodes.Status200OK)
            .ProducesProblem(StatusCodes.Status400BadRequest)   // validation_failed
            .ProducesProblem(StatusCodes.Status401Unauthorized) // unauthorized
            .ProducesProblem(StatusCodes.Status403Forbidden)    // user_blocked, not_allowed
            .ProducesProblem(StatusCodes.Status404NotFound)     // profile_missing, job_not_found, bid_not_found
            .ProducesProblem(StatusCodes.Status409Conflict);    // job_not_open, bid_not_active
}
