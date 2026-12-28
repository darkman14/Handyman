using Handyman.Api.Auth;
using Handyman.Api.Data;
using Handyman.Api.Domain;
using Handyman.Api.Domain.Entities;
using Microsoft.EntityFrameworkCore;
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
    private readonly AppDbContext _db;
    private readonly IBlobStorage _storage;
    private readonly ILogger<HireBidHandler> _log;

    public HireBidHandler(AppDbContext db, IBlobStorage storage, ILogger<HireBidHandler> log)
    {
        _db = db;
        _storage = storage;
        _log = log;
    }

    public async Task<ClientJobResponse> Handle(HireBidCommand command, CancellationToken ct)
    {
        await ClientCaller.Require(_db.Users, command.ClientId, ct);

        var bidId = command.Body.Read().BidId;
        if (bidId == Guid.Empty)
            throw new InvalidParameterException("bidId", "Send the id of the bid to hire.");

        // One change per job at a time (released at commit): hire, new bid and withdraw on this job line up here, so each one
        // below sees what the one before it saved. The xmin tokens on Job and Bid stay as the backstop (409 job_not_open).
        await JobLock.Take(_db, command.JobId, ct);

        var job = await _db.Jobs.FirstOrDefaultAsync(j => j.Id == command.JobId && j.ClientId == command.ClientId, ct)
            ?? throw new NotFoundException("job");
        if (job.Status != JobStatus.Open)
            throw new DomainException("job_not_open", $"Job is {job.Status}; only an Open job can be hired.");

        var bids = await _db.Bids.Where(b => b.JobId == job.Id).ToListAsync(ct);
        var bid = bids.FirstOrDefault(b => b.Id == bidId);
        // A blocked worker's bid is hidden from the client, so it is not hireable.
        if (bid is null || await _db.Users.AnyAsync(u => u.Id == bid.WorkerId && u.BlockedAt != null, ct))
            throw new NotFoundException("bid");

        job.Hire(bid, bids);
        await _db.SaveChangesAsync(ct);

        // Built on this context so it sees the unsaved-to-others state of this transaction.
        var answer = await ClientJobProjection.Load(_db.Trades, _db.Areas, _db.JobPhotos, _db.Bids, _db.Users, _db.Ratings,
            _db.Jobs.Where(j => j.Id == job.Id), _storage, _log, ct);
        return answer[0];
    }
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
