using Handyman.Api.Auth;
using Handyman.Api.Cqrs;
using Handyman.Api.Data;
using Handyman.Api.Domain;
using Handyman.Api.Infrastructure;
using Microsoft.EntityFrameworkCore;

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
    private readonly AppDbContext _db;
    private readonly IBlobStorage _storage;

    public ConfirmJobPhotoHandler(AppDbContext db, IBlobStorage storage)
    {
        _db = db;
        _storage = storage;
    }

    public async Task<JobPhotoResponse> Handle(ConfirmJobPhotoCommand command, CancellationToken ct)
    {
        await ClientCaller.Require(_db.Users, command.ClientId, ct);

        // One confirmation per job at a time (released at commit), so parallel confirmations can't pass the limit together.
        await _db.Database.ExecuteSqlInterpolatedAsync(
            $"SELECT pg_advisory_xact_lock(hashtextextended({"job-photo:" + command.JobId}, 0))", ct);

        var job = await _db.Jobs.FirstOrDefaultAsync(j => j.Id == command.JobId && j.ClientId == command.ClientId, ct)
            ?? throw new NotFoundException("job");
        var path = command.Request.Path;

        var existing = await _db.JobPhotos.Where(p => p.JobId == job.Id && p.StoragePath == path).FirstOrDefaultAsync(ct);
        if (existing is not null) return await JobPhotoRules.ToResponse(_storage, existing, ct);

        var photoCount = await _db.JobPhotos.CountAsync(p => p.JobId == job.Id, ct);
        job.EnsureAcceptsPhoto(photoCount);

        if (!JobPhotoRules.BelongsToJob(path, job.Id))
            throw Invalid("The path is not one issued for this request.");

        var info = await _storage.GetInfoAsync(JobPhotoRules.Bucket, path!, ct);
        if (info is null)
            throw Invalid("The file was not uploaded.");
        if (JobPhotoRules.Normalize(info.ContentType) is null || info.SizeBytes is < 1 or > JobPhotoRules.MaxBytes)
        {
            await _storage.DeleteAsync(JobPhotoRules.Bucket, path!, ct); // never keep a refused file
            throw Invalid("This file can't be added. Use a JPEG, PNG, WebP or HEIC photo up to 10 MB.");
        }

        // Storage only knows the type the uploader declared: the first bytes tell what the file really is.
        var head = await _storage.ReadHeadAsync(JobPhotoRules.Bucket, path!, 16, ct);
        if (JobPhotoRules.SniffKind(head) != JobPhotoRules.KindOf(JobPhotoRules.Normalize(info.ContentType)!))
        {
            await _storage.DeleteAsync(JobPhotoRules.Bucket, path!, ct);
            throw Invalid("This file can't be added. Use a JPEG, PNG, WebP or HEIC photo up to 10 MB.");
        }

        var photo = job.AddPhoto(path!, photoCount);
        _db.JobPhotos.Add(photo);
        await _db.SaveChangesAsync(ct);
        return await JobPhotoRules.ToResponse(_storage, photo, ct);
    }

    private static InvalidParameterException Invalid(string message) => new("path", message);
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
