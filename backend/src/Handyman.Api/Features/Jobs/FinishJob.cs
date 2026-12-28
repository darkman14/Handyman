using Handyman.Api.Auth;
using Handyman.Api.Cqrs;

namespace Handyman.Api.Features.Jobs;

/// <summary>
/// POST /api/jobs/{id}/finish (no body). Answers 200 with the job in the caller's shape (status "done").
/// Callers: the job's client or the hired worker; anyone else gets 404 job_not_found. Takes the per-job lock first.
/// Order: 401, 403 user_blocked, 404 profile_missing, 403 not_allowed (admin), 404 job_not_found, 409 job_not_assigned.
/// </summary>
public sealed record FinishJobCommand(Guid UserId, Guid JobId) : ICommand<object>;

public sealed class FinishJobHandler : ICommandHandler<FinishJobCommand, object>
{
    public Task<object> Handle(FinishJobCommand command, CancellationToken ct) => throw new NotImplementedException();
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
