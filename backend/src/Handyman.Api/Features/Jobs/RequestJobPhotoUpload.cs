using System.ComponentModel.DataAnnotations;
using Handyman.Api.Auth;
using Handyman.Api.Cqrs;

namespace Handyman.Api.Features.Jobs;

/// <summary>
/// Body of POST /api/jobs/{id}/photos/upload-url. ContentType must be image/jpeg, image/png, image/webp or image/heic;
/// SizeBytes 1 to 10485760 (10 MB). Otherwise 400 validation_failed naming contentType or sizeBytes.
/// </summary>
public sealed record JobPhotoUploadRequest(string ContentType, long SizeBytes);

/// <summary>
/// Path is the storage path to send back to POST /api/jobs/{id}/photos once the file is uploaded.
/// UploadUrl accepts one PUT of the file (Content-Type as requested) until ExpiresAt.
/// </summary>
public sealed record JobPhotoUploadResponse(string Path, string UploadUrl, DateTimeOffset ExpiresAt);

/// <summary>
/// Errors: 401, 403 user_blocked / not_allowed, 404 profile_missing / job_not_found (not the caller's or missing),
/// 409 job_not_open, 409 photo_limit_reached (confirmed photos already 5), 400 validation_failed.
/// </summary>
public sealed record RequestJobPhotoUploadCommand(Guid ClientId, Guid JobId, JobPhotoUploadRequest Request) : ICommand<JobPhotoUploadResponse>;

public sealed class RequestJobPhotoUploadHandler : ICommandHandler<RequestJobPhotoUploadCommand, JobPhotoUploadResponse>
{
    public Task<JobPhotoUploadResponse> Handle(RequestJobPhotoUploadCommand command, CancellationToken ct) =>
        throw new NotImplementedException();
}

public static class RequestJobPhotoUpload
{
    public static void Map(RouteGroupBuilder api) =>
        api.MapPost("/jobs/{id:guid}/photos/upload-url", async (Guid id, JobPhotoUploadRequest request, System.Security.Claims.ClaimsPrincipal user, ICommandHandler<RequestJobPhotoUploadCommand, JobPhotoUploadResponse> handler, CancellationToken ct) =>
                Results.Ok(await handler.Handle(new RequestJobPhotoUploadCommand(user.Id(), id, request), ct)))
            .WithName("RequestJobPhotoUpload")
            .Produces<JobPhotoUploadResponse>(StatusCodes.Status200OK)
            .ProducesProblem(StatusCodes.Status400BadRequest)   // validation_failed
            .ProducesProblem(StatusCodes.Status401Unauthorized) // unauthorized
            .ProducesProblem(StatusCodes.Status403Forbidden)    // user_blocked, not_allowed
            .ProducesProblem(StatusCodes.Status404NotFound)     // profile_missing, job_not_found
            .ProducesProblem(StatusCodes.Status409Conflict);    // job_not_open, photo_limit_reached
}
