using Handyman.Api.Auth;
using Handyman.Api.Cqrs;
using System.Text;
using Handyman.Api.Data;
using Handyman.Api.Domain;
using Handyman.Api.Domain.Entities;
using Handyman.Api.Infrastructure;
using Microsoft.EntityFrameworkCore;

namespace Handyman.Api.Features.Jobs;

/// <summary>Body of POST /api/jobs/{id}/rating. Stars 1 to 5; Comment optional, trimmed, null when empty, at most 500 characters.</summary>
public sealed record RateJobRequest(int Stars, string? Comment);

/// <summary>
/// A rating as shown on a job. Comment is null when the rater left none (key present, value null).
/// IsAutomatic is true for the system rating given when the 14 days run out (US-0095), false for a person's rating.
/// </summary>
public sealed record RatingResponse(int Stars, string? Comment, bool IsAutomatic);

/// <summary>
/// POST /api/jobs/{id}/rating. Answers 200 with the job in the caller's shape (client shape for the client, worker shape for the hired worker).
/// When this is the second rating the job becomes Closed (answer status "closed", both ratings present).
/// Order: 401, 403 user_blocked, 404 profile_missing, 403 not_allowed (admin), 404 job_not_found (unknown, or the caller is neither the client nor the hired worker),
/// 409 job_not_done, 409 already_rated, 400 validation_failed naming stars / comment. Takes the per-job lock first.
/// Contract: docs/backlog/E07-finish-and-rate/US-0088-rate-each-other.md.
/// </summary>
public sealed record RateJobCommand(Guid UserId, Guid JobId, LenientBody<RateJobRequest> Body) : ICommand<object>;

public sealed class RateJobHandler : ICommandHandler<RateJobCommand, object>
{
    public const int MaxCommentLength = 500;

    private readonly AppDbContext _db;
    private readonly IBlobStorage _storage;
    private readonly ILogger<RateJobHandler> _log;

    public RateJobHandler(AppDbContext db, IBlobStorage storage, ILogger<RateJobHandler> log)
    {
        _db = db;
        _storage = storage;
        _log = log;
    }

    public async Task<object> Handle(RateJobCommand command, CancellationToken ct)
    {
        var role = await _db.Users.AsNoTracking().Where(u => u.Id == command.UserId).Select(u => (UserRole?)u.Role).FirstOrDefaultAsync(ct)
            ?? throw new ProfileMissingException();
        if (role is not (UserRole.Client or UserRole.Worker)) throw ForbiddenException.NotAllowed();

        // One change per job at a time (released at commit), before anything else is read.
        await JobLock.Take(_db, command.JobId, ct);

        var isClient = role == UserRole.Client;
        // A blocked client's job is hidden from workers (same as finish); only the job's client or the hired worker may rate.
        var job = await _db.Jobs.FirstOrDefaultAsync(j => j.Id == command.JobId
            && (isClient ? j.ClientId == command.UserId : !_db.Users.Any(u => u.Id == j.ClientId && u.BlockedAt != null)), ct)
            ?? throw new NotFoundException("job");
        var bid = job.AcceptedBidId is { } acceptedId ? await _db.Bids.FirstOrDefaultAsync(b => b.Id == acceptedId, ct) : null;
        if (!isClient && !(bid is not null && bid.WorkerId == command.UserId && bid.Status == BidStatus.Accepted))
            throw new NotFoundException("job");

        var ratings = await _db.Ratings.Where(r => r.JobId == job.Id).ToListAsync(ct);
        // Closed means both have rated, so a caller of a Closed job always rated already.
        if (ratings.Any(r => r.RaterId == command.UserId)) throw new DomainException("already_rated", "You have already rated this job.");
        if (job.Status != JobStatus.Done || bid is null)
            throw new DomainException("job_not_done", $"Job is {job.Status}; only a Done job can be rated.");

        // The body is checked last, so nothing about its shape reveals a job the caller may not see.
        var (stars, comment) = Validate(command.Body.Read(), command.Body.KindOf("stars"));

        var now = DateTimeOffset.UtcNow;
        var rating = job.AddRating(command.UserId, stars, comment, now, bid, ratings);
        _db.Ratings.Add(rating);
        await _db.SaveChangesAsync(ct);

        // The second rating closed the job: both averages move now, never before. Atomic increments in this transaction, lowest id first,
        // so two jobs of the same two people closing together take the row locks in the same order (no deadlock) and no update is lost.
        if (job.Status == JobStatus.Closed)
        {
            foreach (var r in ratings.Append(rating).OrderBy(r => r.RateeId))
                await _db.Database.ExecuteSqlInterpolatedAsync(
                    $"UPDATE app.users SET rating_sum = rating_sum + {r.Stars}, rating_count = rating_count + 1 WHERE id = {r.RateeId}", ct);
        }

        if (isClient)
        {
            var answer = await ClientJobProjection.Load(_db.Trades, _db.Areas, _db.JobPhotos, _db.Bids, _db.Users, _db.Ratings,
                _db.Jobs.Where(j => j.Id == job.Id), _storage, _log, ct);
            return answer[0];
        }
        return await WorkerJobProjection.Build(job, bid, _db.Trades, _db.Areas, _db.JobPhotos, _db.Jobs, _db.Users, _db.Ratings, _storage, _log, ct);
    }

    private static (int Stars, string? Comment) Validate(RateJobRequest body, System.Text.Json.JsonValueKind starsKind)
    {
        var errors = new Dictionary<string, string>();
        // Only a JSON number counts: "4" is text and is refused even though it could be read as 4.
        if (starsKind != System.Text.Json.JsonValueKind.Number || body.Stars is < 1 or > 5) errors["stars"] = "Pick 1 to 5 stars.";

        var comment = body.Comment?.Trim();
        if (string.IsNullOrEmpty(comment)) comment = null;
        else if (comment.EnumerateRunes().Count() > MaxCommentLength)
            errors["comment"] = $"Keep the comment to {MaxCommentLength} characters or fewer.";
        // NUL and other control characters break Postgres text and are refused; ordinary line breaks and tabs are fine.
        else if (comment.EnumerateRunes().Any(r => Rune.IsControl(r) && r.Value is not ('\n' or '\r' or '\t')))
            errors["comment"] = "The comment has characters that are not allowed.";

        if (errors.Count > 0) throw InvalidParameterException.ForFields(errors);
        return (body.Stars, comment);
    }
}

public static class RateJob
{
    public static void Map(RouteGroupBuilder api) =>
        api.MapPost("/jobs/{id:guid}/rating", async (Guid id, LenientBody<RateJobRequest> body, System.Security.Claims.ClaimsPrincipal user, ICommandHandler<RateJobCommand, object> handler, CancellationToken ct) =>
                Results.Ok(await handler.Handle(new RateJobCommand(user.Id(), id, body), ct)))
            .WithName("RateJob")
            .Accepts<RateJobRequest>("application/json")
            .Produces<ClientJobResponse>(StatusCodes.Status200OK)
            .Produces<WorkerJobResponse>(StatusCodes.Status200OK)
            .ProducesProblem(StatusCodes.Status400BadRequest)     // validation_failed (stars, comment)
            .ProducesProblem(StatusCodes.Status401Unauthorized)
            .ProducesProblem(StatusCodes.Status403Forbidden)      // user_blocked, not_allowed
            .ProducesProblem(StatusCodes.Status404NotFound)       // profile_missing, job_not_found
            .ProducesProblem(StatusCodes.Status409Conflict);      // job_not_done, already_rated
}
