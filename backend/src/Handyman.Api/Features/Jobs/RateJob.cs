using Handyman.Api.Auth;
using Handyman.Api.Cqrs;
using Handyman.Api.Infrastructure;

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
    public Task<object> Handle(RateJobCommand command, CancellationToken ct) =>
        throw new NotImplementedException("US-0088: build mode");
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
