using Handyman.Api.Auth;
using Handyman.Api.Cqrs;
using Handyman.Api.Data;
using Handyman.Api.Domain;
using Handyman.Api.Domain.Entities;
using Handyman.Api.Features.Jobs;
using Handyman.Api.Infrastructure;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace Handyman.Api.Features.Bids;

/// <summary>
/// Body of POST /api/jobs/{id}/bids. Limits: window start not before now (1 minute leeway) and within 30 days, end after start,
/// window at most 12 hours; diagnostic fee 0-100000 RSD; hourly rate 1-100000 RSD; whole numbers; note optional, trimmed, max 500
/// (empty or spaces is stored as no note). Times are instants, stored in UTC. Other properties are ignored.
/// Invalid body: 400 validation_failed naming arrivalWindowStart, arrivalWindowEnd, diagnosticFee, hourlyRate, note.
/// </summary>
public sealed record CreateBidRequest(
    DateTimeOffset ArrivalWindowStart,
    DateTimeOffset ArrivalWindowEnd,
    int DiagnosticFee,
    int HourlyRate,
    string? Note = null);

/// <summary>
/// Order of checks: 401, 403 user_blocked, 404 profile_missing, 403 not_allowed (not a worker), 403 worker_not_approved,
/// 409 rating_pending (before the body), 400 validation_failed, 404 job_not_found (unknown, not matching the worker, or blocked client's job),
/// 409 job_not_open, 409 already_bid (also after a withdrawn bid). One bid per worker per job, also under a double tap.
/// </summary>
public sealed record CreateBidCommand(Guid WorkerId, Guid JobId, LenientBody<CreateBidRequest> Body) : ICommand<BidResponse>;

public sealed class CreateBidHandler : ICommandHandler<CreateBidCommand, BidResponse>
{
    public const int MaxNoteLength = 500;

    private static DateTimeOffset ToMicroseconds(DateTimeOffset value) =>
        new(value.UtcTicks - value.UtcTicks % (TimeSpan.TicksPerMillisecond / 1000), TimeSpan.Zero);

    public const int MaxMoney = 100_000;
    public static readonly TimeSpan StartLeeway = TimeSpan.FromMinutes(1);
    public static readonly TimeSpan MaxStartAhead = TimeSpan.FromDays(30);
    public static readonly TimeSpan MaxWindow = TimeSpan.FromHours(12);

    private readonly AppDbContext _db;

    public CreateBidHandler(AppDbContext db) => _db = db;

    public async Task<BidResponse> Handle(CreateBidCommand command, CancellationToken ct)
    {
        var workerId = command.WorkerId;
        await WorkerCaller.Require(_db.Users, workerId, ct);
        await WorkerCaller.RequireApproved(_db.WorkerProfiles, workerId, ct);

        // Per-job lock first (same order everywhere): a bid and a hire on this job never run side by side. A bid that gets the lock
        // first is saved before the hire reads the bids and ends Rejected; one that gets it second sees the job Assigned: 409 job_not_open.
        await JobLock.Take(_db, command.JobId, ct);

        // One bid action per worker at a time (released at commit): a double tap sees the first bid and gets 409 already_bid.
        // The unique index (job_id, worker_id) stays the last line of defence.
        await _db.Database.ExecuteSqlInterpolatedAsync(
            $"SELECT pg_advisory_xact_lock(hashtextextended({"bid:" + workerId}, 0))", ct);

        // The rating gate comes before the body (decision Q5, same as POST /api/jobs). Only the worker's own missing rating counts.
        var owesRating = await _db.Jobs.AnyAsync(j => j.Status == JobStatus.Done
            && _db.Bids.Any(b => b.Id == j.AcceptedBidId && b.WorkerId == workerId)
            && !_db.Ratings.Any(r => r.JobId == j.Id && r.RaterId == workerId), ct);
        if (owesRating)
            throw new DomainException("rating_pending", "Rate your finished job before sending a new bid.");

        // A wrongly typed field is a 400 naming it, but only now: after the caller checks and the gates.
        var request = command.Body.Read();
        var now = DateTimeOffset.UtcNow;
        // Postgres keeps microseconds: cut both instants to that precision first, so "end after start" means the same in the API and the database.
        var windowStart = ToMicroseconds(request.ArrivalWindowStart);
        var windowEnd = ToMicroseconds(request.ArrivalWindowEnd);
        var errors = new Dictionary<string, string>();
        if (request.ArrivalWindowStart < now - StartLeeway) errors["arrivalWindowStart"] = "The start can't be in the past.";
        else if (request.ArrivalWindowStart > now + MaxStartAhead) errors["arrivalWindowStart"] = "Pick a start within the next 30 days.";
        if (windowEnd <= windowStart) errors["arrivalWindowEnd"] = "The end must be after the start.";
        else if (windowEnd - windowStart > MaxWindow) errors["arrivalWindowEnd"] = "The window can be at most 12 hours.";
        if (request.DiagnosticFee is < 0 or > MaxMoney) errors["diagnosticFee"] = "Enter an amount from 0 to 100,000.";
        if (request.HourlyRate is < 1 or > MaxMoney) errors["hourlyRate"] = "Enter an amount from 1 to 100,000.";
        var note = RequestText.Optional(request.Note, "note", MaxNoteLength, multiline: true, errors);
        if (errors.Count > 0) throw InvalidParameterException.ForFields(errors);

        // Unknown, not matching the worker, or a blocked client's job: all the same 404, the job's existence is not revealed.
        var job = await _db.Jobs.FirstOrDefaultAsync(j => j.Id == command.JobId
            && _db.WorkerTrades.Any(t => t.WorkerId == workerId && t.TradeId == j.TradeId)
            && _db.WorkerAreas.Any(a => a.WorkerId == workerId && a.AreaId == j.AreaId)
            && !_db.Users.Any(u => u.Id == j.ClientId && u.BlockedAt != null), ct)
            ?? throw new NotFoundException("job");
        if (job.Status != JobStatus.Open)
            throw new DomainException("job_not_open", $"Job is {job.Status}; bids can only be sent while it is Open.");
        if (await _db.Bids.AnyAsync(b => b.JobId == job.Id && b.WorkerId == workerId, ct))
            throw AlreadyBid();

        var bid = Bid.Create(job, workerId, windowStart, windowEnd, request.DiagnosticFee, request.HourlyRate, note, now);
        _db.Bids.Add(bid);
        try
        {
            await _db.SaveChangesAsync(ct);
        }
        catch (DbUpdateException e) when (e.InnerException is PostgresException { SqlState: PostgresErrorCodes.UniqueViolation })
        {
            throw AlreadyBid();
        }

        return (await BidProjection.Build([bid], _db.Jobs, _db.Trades, _db.Areas, ct))[0];
    }

    private static DomainException AlreadyBid() => new("already_bid", "You already sent a bid for this job.");
}

public static class CreateBid
{
    public static void Map(RouteGroupBuilder api) =>
        api.MapPost("/jobs/{id:guid}/bids", async (Guid id, LenientBody<CreateBidRequest> body, System.Security.Claims.ClaimsPrincipal user, ICommandHandler<CreateBidCommand, BidResponse> handler, CancellationToken ct) =>
                Results.Created("/api/bids/mine", await handler.Handle(new CreateBidCommand(user.Id(), id, body), ct)))
            .WithName("CreateBid")
            .Accepts<CreateBidRequest>("application/json")
            .Produces<BidResponse>(StatusCodes.Status201Created)
            .ProducesProblem(StatusCodes.Status400BadRequest)   // validation_failed
            .ProducesProblem(StatusCodes.Status401Unauthorized) // unauthorized
            .ProducesProblem(StatusCodes.Status403Forbidden)    // user_blocked, not_allowed, worker_not_approved
            .ProducesProblem(StatusCodes.Status404NotFound)     // profile_missing, job_not_found
            .ProducesProblem(StatusCodes.Status409Conflict);    // rating_pending, job_not_open, already_bid
}
