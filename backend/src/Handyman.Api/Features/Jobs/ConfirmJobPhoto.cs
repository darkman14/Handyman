using Handyman.Api.Auth;
using Handyman.Api.Cqrs;

namespace Handyman.Api.Features.Jobs;

/// <summary>
/// Body of POST /api/jobs/{id}/photos: the Path from the upload-url answer, after the file was uploaded.
/// The API checks the path belongs to this job, the object exists in the bucket, its type and size are allowed
/// (otherwise the object is deleted and 400 validation_failed names path), then stores the photo.
/// Confirming the same path twice returns the same photo. Same 404/409 errors as upload-url.
/// </summary>
public sealed record ConfirmJobPhotoRequest(string Path);

public sealed record ConfirmJobPhotoCommand(Guid ClientId, Guid JobId, ConfirmJobPhotoRequest Request) : ICommand<JobPhotoResponse>;

public sealed class ConfirmJobPhotoHandler : ICommandHandler<ConfirmJobPhotoCommand, JobPhotoResponse>
{
    public Task<JobPhotoResponse> Handle(ConfirmJobPhotoCommand command, CancellationToken ct) =>
        throw new NotImplementedException();
}

public static class ConfirmJobPhoto
{
    public static void Map(RouteGroupBuilder api) =>
        api.MapPost("/jobs/{id:guid}/photos", async (Guid id, ConfirmJobPhotoRequest request, System.Security.Claims.ClaimsPrincipal user, ICommandHandler<ConfirmJobPhotoCommand, JobPhotoResponse> handler, CancellationToken ct) =>
                Results.Created($"/api/jobs/{id}", await handler.Handle(new ConfirmJobPhotoCommand(user.Id(), id, request), ct)))
            .WithName("ConfirmJobPhoto")
            .Produces<JobPhotoResponse>(StatusCodes.Status201Created)
            .ProducesProblem(StatusCodes.Status400BadRequest)   // validation_failed
            .ProducesProblem(StatusCodes.Status401Unauthorized) // unauthorized
            .ProducesProblem(StatusCodes.Status403Forbidden)    // user_blocked, not_allowed
            .ProducesProblem(StatusCodes.Status404NotFound)     // profile_missing, job_not_found
            .ProducesProblem(StatusCodes.Status409Conflict);    // job_not_open, photo_limit_reached
}
