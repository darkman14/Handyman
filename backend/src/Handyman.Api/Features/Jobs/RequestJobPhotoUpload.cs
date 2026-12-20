using Handyman.Api.Auth;
using Handyman.Api.Cqrs;
using Handyman.Api.Data;
using Handyman.Api.Domain;
using Handyman.Api.Infrastructure;
using Microsoft.EntityFrameworkCore;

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
    private readonly AppDbContext _db;
    private readonly IBlobStorage _storage;

    public RequestJobPhotoUploadHandler(AppDbContext db, IBlobStorage storage)
    {
        _db = db;
        _storage = storage;
    }

    public async Task<JobPhotoUploadResponse> Handle(RequestJobPhotoUploadCommand command, CancellationToken ct)
    {
        await ClientCaller.Require(_db.Users, command.ClientId, ct);
        var job = await _db.Jobs.FirstOrDefaultAsync(j => j.Id == command.JobId && j.ClientId == command.ClientId, ct)
            ?? throw new NotFoundException("job");
        var photoCount = await _db.JobPhotos.CountAsync(p => p.JobId == job.Id, ct);
        job.EnsureAcceptsPhoto(photoCount);

        var errors = new Dictionary<string, string>();
        var contentType = JobPhotoRules.Normalize(command.Request.ContentType);
        if (contentType is null) errors["contentType"] = "Use a JPEG, PNG, WebP or HEIC photo.";
        if (command.Request.SizeBytes is < 1 or > JobPhotoRules.MaxBytes) errors["sizeBytes"] = "A photo can be at most 10 MB.";
        if (errors.Count > 0) throw InvalidParameterException.ForFields(errors);

        // The photo count is enforced again when the upload is confirmed: that is where a photo becomes part of the job.
        var path = JobPhotoRules.NewPath(job.Id, contentType!);
        var upload = await _storage.CreateSignedUploadUrlAsync(JobPhotoRules.Bucket, path, ct);
        return new JobPhotoUploadResponse(path, upload.Url, upload.ExpiresAt);
    }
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
