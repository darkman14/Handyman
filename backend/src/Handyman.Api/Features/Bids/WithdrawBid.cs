using Handyman.Api.Auth;
using Handyman.Api.Cqrs;
using Handyman.Api.Data;

namespace Handyman.Api.Features.Bids;

/// <summary>
/// Withdraws the caller's own bid. Order of checks: 401, 403 user_blocked, 404 profile_missing, 403 not_allowed (not a worker),
/// 404 bid_not_found (unknown or another worker's bid), 409 job_not_open (job state first), 409 bid_not_active (job open, bid not active).
/// Not gated by approval or rating. A withdrawn bid still blocks a new bid on the same job.
/// </summary>
public sealed record WithdrawBidCommand(Guid WorkerId, Guid BidId) : ICommand<Unit>;

public sealed class WithdrawBidHandler : ICommandHandler<WithdrawBidCommand, Unit>
{
    public Task<Unit> Handle(WithdrawBidCommand command, CancellationToken ct) => throw new NotImplementedException();
}

public static class WithdrawBid
{
    public static void Map(RouteGroupBuilder api) =>
        api.MapDelete("/bids/{id}", async (string id, System.Security.Claims.ClaimsPrincipal user, ICommandHandler<WithdrawBidCommand, Unit> handler, CancellationToken ct) =>
            {
                // A malformed id is just an unknown bid: 404 bid_not_found, not a routing 404 without a problem body.
                await handler.Handle(new WithdrawBidCommand(user.Id(), Guid.TryParse(id, out var bidId) ? bidId : Guid.Empty), ct);
                return Results.NoContent();
            })
            .WithName("WithdrawBid")
            .Produces(StatusCodes.Status204NoContent)
            .ProducesProblem(StatusCodes.Status401Unauthorized) // unauthorized
            .ProducesProblem(StatusCodes.Status403Forbidden)    // user_blocked, not_allowed
            .ProducesProblem(StatusCodes.Status404NotFound)     // profile_missing, bid_not_found
            .ProducesProblem(StatusCodes.Status409Conflict);    // job_not_open, bid_not_active
}
