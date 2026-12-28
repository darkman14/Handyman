using Handyman.Api.Auth;
using Handyman.Api.Cqrs;
using Handyman.Api.Data;
using Handyman.Api.Domain;
using Handyman.Api.Domain.Entities;
using Handyman.Api.Infrastructure;
using Microsoft.EntityFrameworkCore;

namespace Handyman.Api.Features.Jobs;

/// <summary>
/// POST /api/jobs/{id}/cancel (no body). Answers 200 with the job in the caller's shape: ClientJobResponse for a client,
/// WorkerJobResponse for a worker, status "cancelled", CancelledBy filled where the caller may see it.
/// Callers: the job's client (Open or Assigned) or the hired worker (Assigned). Takes the per-job lock first.
/// Order: 401, 403 user_blocked, 404 profile_missing, 403 not_allowed (admin), lookup: 404 job_not_found (unknown, another client's job,
/// or a worker who can't see it), 403 not_allowed (a worker who can see an Open job, or who is not the hired worker),
/// 409 job_not_cancellable (Done, Closed or Cancelled).
/// </summary>
public sealed record CancelJobCommand(Guid UserId, Guid JobId) : ICommand<object>;

public sealed class CancelJobHandler : ICommandHandler<CancelJobCommand, object>
{
    private readonly AppDbContext _db;
    private readonly IBlobStorage _storage;
    private readonly ILogger<CancelJobHandler> _log;

    public CancelJobHandler(AppDbContext db, IBlobStorage storage, ILogger<CancelJobHandler> log)
    {
        _db = db;
        _storage = storage;
        _log = log;
    }

    public async Task<object> Handle(CancelJobCommand command, CancellationToken ct)
    {
        var role = await _db.Users.AsNoTracking().Where(u => u.Id == command.UserId).Select(u => (UserRole?)u.Role).FirstOrDefaultAsync(ct)
            ?? throw new ProfileMissingException();
        if (role is not (UserRole.Client or UserRole.Worker)) throw ForbiddenException.NotAllowed();

        // One change per job at a time (released at commit), before anything else is read.
        await JobLock.Take(_db, command.JobId, ct);

        return role == UserRole.Client ? await ByClient(command, ct) : await ByWorker(command, ct);
    }

    private async Task<object> ByClient(CancelJobCommand command, CancellationToken ct)
    {
        var job = await _db.Jobs.FirstOrDefaultAsync(j => j.Id == command.JobId && j.ClientId == command.UserId, ct)
            ?? throw new NotFoundException("job");
        job.Cancel(command.UserId);
        await _db.SaveChangesAsync(ct);

        // Built on this context so it sees this transaction's state.
        var answer = await ClientJobProjection.Load(_db.Trades, _db.Areas, _db.JobPhotos, _db.Bids, _db.Users, _db.Ratings,
            _db.Jobs.Where(j => j.Id == job.Id), _storage, _log, ct);
        return answer[0];
    }

    private async Task<object> ByWorker(CancelJobCommand command, CancellationToken ct)
    {
        var workerId = command.UserId;
        var notFound = new NotFoundException("job");
        // Same visibility as GET /api/jobs/{id}: a blocked client's job is hidden; with no bid only an approved, matching worker sees an Open job.
        var job = await _db.Jobs.FirstOrDefaultAsync(j => j.Id == command.JobId && !_db.Users.Any(u => u.Id == j.ClientId && u.BlockedAt != null), ct)
            ?? throw notFound;
        var bid = await _db.Bids.FirstOrDefaultAsync(b => b.JobId == job.Id && b.WorkerId == workerId, ct);
        // Only the hired worker may cancel, and only an Assigned job (the domain refuses any other state with 409).
        var hired = bid is not null && job.AcceptedBidId == bid.Id && bid.Status == BidStatus.Accepted;
        if (!hired)
        {
            // 403 only for a worker who can open an Open job (has a bid on it, or is approved and matches); everyone else gets 404.
            var canOpen = job.Status == JobStatus.Open
                && (bid is not null
                    || (await _db.WorkerProfiles.AnyAsync(p => p.UserId == workerId && p.ApprovedAt != null, ct)
                        && await _db.WorkerTrades.AnyAsync(t => t.WorkerId == workerId && t.TradeId == job.TradeId, ct)
                        && await _db.WorkerAreas.AnyAsync(a => a.WorkerId == workerId && a.AreaId == job.AreaId, ct)));
            if (!canOpen) throw notFound;
            throw ForbiddenException.NotAllowed();
        }

        job.Cancel(workerId);
        await _db.SaveChangesAsync(ct);
        return await WorkerJobProjection.Build(job, bid, _db.Trades, _db.Areas, _db.JobPhotos, _db.Jobs, _db.Users, _db.Ratings, _storage, _log, ct);
    }
}

public static class CancelJob
{
    public static void Map(RouteGroupBuilder api) =>
        api.MapPost("/jobs/{id:guid}/cancel", async (Guid id, System.Security.Claims.ClaimsPrincipal user, ICommandHandler<CancelJobCommand, object> handler, CancellationToken ct) =>
                Results.Ok(await handler.Handle(new CancelJobCommand(user.Id(), id), ct)))
            .WithName("CancelJob")
            .Produces<ClientJobResponse>(StatusCodes.Status200OK) // caller is a client
            .Produces<WorkerJobResponse>(StatusCodes.Status200OK) // caller is the hired worker
            .ProducesProblem(StatusCodes.Status401Unauthorized)   // unauthorized
            .ProducesProblem(StatusCodes.Status403Forbidden)      // user_blocked, not_allowed
            .ProducesProblem(StatusCodes.Status404NotFound)       // profile_missing, job_not_found
            .ProducesProblem(StatusCodes.Status409Conflict);      // job_not_cancellable
}
