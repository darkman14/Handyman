using Handyman.Api.Auth;
using Handyman.Api.Cqrs;
using Handyman.Api.Data;
using Handyman.Api.Domain;
using Handyman.Api.Domain.Entities;
using Handyman.Api.Infrastructure;
using Microsoft.EntityFrameworkCore;

namespace Handyman.Api.Features.Jobs;

/// <summary>
/// POST /api/jobs/{id}/finish (no body). Answers 200 with the job in the caller's shape (status "done").
/// Callers: the job's client or the hired worker; anyone else gets 404 job_not_found. Takes the per-job lock first.
/// Order: 401, 403 user_blocked, 404 profile_missing, 403 not_allowed (admin), 404 job_not_found, 409 job_not_assigned.
/// </summary>
public sealed record FinishJobCommand(Guid UserId, Guid JobId) : ICommand<object>;

public sealed class FinishJobHandler : ICommandHandler<FinishJobCommand, object>
{
    private readonly AppDbContext _db;
    private readonly IBlobStorage _storage;
    private readonly ILogger<FinishJobHandler> _log;
    private readonly TimeProvider _clock;

    public FinishJobHandler(AppDbContext db, IBlobStorage storage, ILogger<FinishJobHandler> log, TimeProvider clock)
    {
        _clock = clock;
        _db = db;
        _storage = storage;
        _log = log;
    }

    public async Task<object> Handle(FinishJobCommand command, CancellationToken ct)
    {
        var role = await _db.Users.AsNoTracking().Where(u => u.Id == command.UserId).Select(u => (UserRole?)u.Role).FirstOrDefaultAsync(ct)
            ?? throw new ProfileMissingException();
        if (role is not (UserRole.Client or UserRole.Worker)) throw ForbiddenException.NotAllowed();

        // One change per job at a time (released at commit), before anything else is read.
        await JobLock.Take(_db, command.JobId, ct);

        return role == UserRole.Client ? await ByClient(command, ct) : await ByWorker(command, ct);
    }

    private async Task<object> ByClient(FinishJobCommand command, CancellationToken ct)
    {
        var job = await _db.Jobs.FirstOrDefaultAsync(j => j.Id == command.JobId && j.ClientId == command.UserId, ct)
            ?? throw new NotFoundException("job");
        job.Finish(_clock.GetUtcNow());
        await _db.SaveChangesAsync(ct);

        var answer = await ClientJobProjection.Load(_db.Trades, _db.Areas, _db.JobPhotos, _db.Bids, _db.Users, _db.Ratings,
            _db.Jobs.Where(j => j.Id == job.Id), _storage, _log, ct);
        return answer[0];
    }

    private async Task<object> ByWorker(FinishJobCommand command, CancellationToken ct)
    {
        var workerId = command.UserId;
        // A blocked client's job is hidden; only the hired worker may finish, everyone else sees 404.
        var job = await _db.Jobs.FirstOrDefaultAsync(j => j.Id == command.JobId && !_db.Users.Any(u => u.Id == j.ClientId && u.BlockedAt != null), ct)
            ?? throw new NotFoundException("job");
        var bid = await _db.Bids.FirstOrDefaultAsync(b => b.JobId == job.Id && b.WorkerId == workerId, ct);
        var hired = bid is not null && job.AcceptedBidId == bid.Id && bid.Status == BidStatus.Accepted;
        if (!hired) throw new NotFoundException("job");

        job.Finish(_clock.GetUtcNow());
        await _db.SaveChangesAsync(ct);
        return await WorkerJobProjection.Build(job, bid!, _db.Trades, _db.Areas, _db.JobPhotos, _db.Jobs, _db.Users, _db.Ratings, _storage, _log, ct);
    }
}

public static class FinishJob
{
    public static void Map(RouteGroupBuilder api) =>
        api.MapPost("/jobs/{id:guid}/finish", async (Guid id, System.Security.Claims.ClaimsPrincipal user, ICommandHandler<FinishJobCommand, object> handler, CancellationToken ct) =>
                Results.Ok(await handler.Handle(new FinishJobCommand(user.Id(), id), ct)))
            .WithName("FinishJob")
            .Produces<ClientJobResponse>(StatusCodes.Status200OK)
            .Produces<WorkerJobResponse>(StatusCodes.Status200OK)
            .ProducesProblem(StatusCodes.Status401Unauthorized)
            .ProducesProblem(StatusCodes.Status403Forbidden)      // user_blocked, not_allowed
            .ProducesProblem(StatusCodes.Status404NotFound)       // profile_missing, job_not_found
            .ProducesProblem(StatusCodes.Status409Conflict);      // job_not_assigned
}
