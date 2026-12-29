using Handyman.Api.Auth;
using Handyman.Api.Cqrs;
using Handyman.Api.Data;
using Handyman.Api.Domain;
using Handyman.Api.Domain.Entities;
using Handyman.Api.Features.Bids;
using Handyman.Api.Features.Me;
using Handyman.Api.Features.Trades;
using Handyman.Api.Infrastructure;
using Microsoft.EntityFrameworkCore;

namespace Handyman.Api.Features.Jobs;

/// <summary>
/// GET /api/jobs/{id}: the answer depends on the caller's role. A client gets ClientJobResponse (own job only; another client's
/// or a missing job is 404 job_not_found); a worker gets WorkerJobResponse. A worker may open a job when they have a bid on it
/// (any bid status, any job status, approval not needed), or when approved, matching trade and neighborhood, and the job is Open.
/// A pending worker without a bid gets 403 worker_not_approved; every other case, and any job of a blocked client, is 404 job_not_found.
/// Admin: 403 not_allowed. Order: 401, 403 user_blocked, 404 profile_missing, 403 not_allowed, then lookup.
/// </summary>
public sealed record GetJobQuery(Guid UserId, Guid JobId) : IQuery<object>;

public sealed class GetJobHandler : IQueryHandler<GetJobQuery, object>
{
    private readonly ReadDbContext _db;
    private readonly IQueryHandler<GetMyJobQuery, ClientJobResponse> _client;
    private readonly IBlobStorage _storage;
    private readonly ILogger<GetJobHandler> _log;

    public GetJobHandler(ReadDbContext db, IQueryHandler<GetMyJobQuery, ClientJobResponse> client, IBlobStorage storage, ILogger<GetJobHandler> log)
    {
        _db = db;
        _client = client;
        _storage = storage;
        _log = log;
    }

    public async Task<object> Handle(GetJobQuery query, CancellationToken ct)
    {
        var role = await _db.Users.AsNoTracking().Where(u => u.Id == query.UserId).Select(u => (UserRole?)u.Role).FirstOrDefaultAsync(ct)
            ?? throw new ProfileMissingException();
        return role switch
        {
            UserRole.Client => await _client.Handle(new GetMyJobQuery(query.UserId, query.JobId), ct),
            UserRole.Worker => await WorkerJob(query.UserId, query.JobId, ct),
            _ => throw ForbiddenException.NotAllowed(),
        };
    }

    private async Task<WorkerJobResponse> WorkerJob(Guid workerId, Guid jobId, CancellationToken ct)
    {
        var notFound = new NotFoundException("job");
        // A blocked client's job is hidden from every worker, bidders included.
        var job = await _db.Jobs.Where(j => j.Id == jobId && !_db.Users.Any(u => u.Id == j.ClientId && u.BlockedAt != null)).FirstOrDefaultAsync(ct)
            ?? throw notFound;

        var bid = await _db.Bids.FirstOrDefaultAsync(b => b.JobId == jobId && b.WorkerId == workerId, ct);
        if (bid is null)
        {
            // No bid: only an approved, matching worker sees an Open job. A pending worker is told to wait for approval.
            await WorkerCaller.RequireApproved(_db.WorkerProfiles, workerId, ct);
            var matches = job.Status == JobStatus.Open
                && await _db.WorkerTrades.AnyAsync(t => t.WorkerId == workerId && t.TradeId == job.TradeId, ct)
                && await _db.WorkerAreas.AnyAsync(a => a.WorkerId == workerId && a.AreaId == job.AreaId, ct);
            if (!matches) throw notFound;
        }

        return await WorkerJobProjection.Build(job, bid, _db.Trades, _db.Areas, _db.JobPhotos, _db.Jobs, _db.Users, _db.Ratings, _storage, _log, ct);
    }
}

public static class GetJob
{
    public static void Map(RouteGroupBuilder api) =>
        api.MapGet("/jobs/{id:guid}", async (Guid id, System.Security.Claims.ClaimsPrincipal user, IQueryHandler<GetJobQuery, object> handler, CancellationToken ct) =>
                Results.Ok(await handler.Handle(new GetJobQuery(user.Id(), id), ct)))
            .WithName("GetJob")
            .Produces<ClientJobResponse>(StatusCodes.Status200OK) // caller is a client
            .Produces<WorkerJobResponse>(StatusCodes.Status200OK) // caller is a worker
            .ProducesProblem(StatusCodes.Status401Unauthorized)   // unauthorized
            .ProducesProblem(StatusCodes.Status403Forbidden)      // user_blocked, not_allowed, worker_not_approved
            .ProducesProblem(StatusCodes.Status404NotFound);      // profile_missing, job_not_found
}
