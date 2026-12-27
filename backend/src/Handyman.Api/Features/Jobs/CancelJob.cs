using Handyman.Api.Auth;
using Handyman.Api.Cqrs;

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
    public Task<object> Handle(CancelJobCommand command, CancellationToken ct) => throw new NotImplementedException();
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
