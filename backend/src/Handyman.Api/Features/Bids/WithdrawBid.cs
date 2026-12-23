using Handyman.Api.Auth;
using Handyman.Api.Cqrs;
using Handyman.Api.Data;
using Handyman.Api.Domain;
using Handyman.Api.Features.Jobs;
using Microsoft.EntityFrameworkCore;

namespace Handyman.Api.Features.Bids;

/// <summary>
/// Withdraws the caller's own bid. Order of checks: 401, 403 user_blocked, 404 profile_missing, 403 not_allowed (not a worker),
/// 404 bid_not_found (unknown or another worker's bid), 409 job_not_open (job state first), 409 bid_not_active (job open, bid not active).
/// Not gated by approval or rating. A withdrawn bid still blocks a new bid on the same job.
/// </summary>
public sealed record WithdrawBidCommand(Guid WorkerId, Guid BidId) : ICommand<Unit>;

public sealed class WithdrawBidHandler : ICommandHandler<WithdrawBidCommand, Unit>
{
    private readonly AppDbContext _db;

    public WithdrawBidHandler(AppDbContext db) => _db = db;

    public async Task<Unit> Handle(WithdrawBidCommand command, CancellationToken ct)
    {
        await WorkerCaller.Require(_db.Users, command.WorkerId, ct);

        // Per-job lock first (same order everywhere), so a withdraw and a hire of this job never run side by side: whichever gets
        // the lock first wins, the other sees the saved state (409 job_not_open for the withdraw, bid_not_active for the hire).
        // A bid never changes its job, so reading the job id before the lock is safe; an unknown or foreign bid takes no lock.
        var jobId = await _db.Bids.Where(b => b.Id == command.BidId && b.WorkerId == command.WorkerId).Select(b => (Guid?)b.JobId).FirstOrDefaultAsync(ct)
            ?? throw new NotFoundException("bid");
        await JobLock.Take(_db, jobId, ct);

        // One change per bid at a time (released at commit): a double tap gets 409 bid_not_active, not a concurrency error.
        await _db.Database.ExecuteSqlInterpolatedAsync(
            $"SELECT pg_advisory_xact_lock(hashtextextended({"withdraw-bid:" + command.BidId}, 0))", ct);

        var bid = await _db.Bids.FirstOrDefaultAsync(b => b.Id == command.BidId && b.WorkerId == command.WorkerId, ct)
            ?? throw new NotFoundException("bid");
        var jobStatus = await _db.Jobs.Where(j => j.Id == bid.JobId).Select(j => j.Status).FirstAsync(ct);

        bid.Withdraw(jobStatus);
        await _db.SaveChangesAsync(ct);
        return Unit.Value;
    }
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
