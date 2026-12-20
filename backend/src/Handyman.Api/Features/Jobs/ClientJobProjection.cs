using System.Text.RegularExpressions;
using Handyman.Api.Data;
using Handyman.Api.Domain.Entities;
using Handyman.Api.Features.Me;
using Handyman.Api.Features.Trades;
using Handyman.Api.Infrastructure;
using Microsoft.EntityFrameworkCore;

namespace Handyman.Api.Features.Jobs;

/// <summary>Photo constants shared by the photo use cases.</summary>
public static class JobPhotoRules
{
    public const string Bucket = "job-photos";
    public const long MaxBytes = 10L * 1024 * 1024;
    public static readonly TimeSpan DownloadLifetime = TimeSpan.FromHours(1);

    /// <summary>Allowed MIME types and the file extension used in the storage path.</summary>
    public static readonly IReadOnlyDictionary<string, string> Extensions = new Dictionary<string, string>
    {
        ["image/jpeg"] = "jpg",
        ["image/png"] = "png",
        ["image/webp"] = "webp",
        ["image/heic"] = "heic",
        ["image/heif"] = "heif",
    };

    /// <summary>Lower case, without parameters ("image/JPEG; q=1" is "image/jpeg"); null when not an allowed type.</summary>
    public static string? Normalize(string? contentType)
    {
        var type = (contentType ?? "").Split(';')[0].Trim().ToLowerInvariant();
        return Extensions.ContainsKey(type) ? type : null;
    }

    /// <summary>The kind of image the first bytes really are ("jpeg", "png", "webp", "heic"), or null when they are none of the allowed ones.</summary>
    public static string? SniffKind(byte[]? head)
    {
        if (head is null) return null;
        if (head.Length >= 3 && head[0] == 0xFF && head[1] == 0xD8 && head[2] == 0xFF) return "jpeg";
        if (head.Length >= 8 && head.AsSpan(0, 8).SequenceEqual(new byte[] { 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A })) return "png";
        if (head.Length >= 12 && head.AsSpan(0, 4).SequenceEqual("RIFF"u8) && head.AsSpan(8, 4).SequenceEqual("WEBP"u8)) return "webp";
        if (head.Length >= 12 && head.AsSpan(4, 4).SequenceEqual("ftyp"u8))
        {
            var brand = System.Text.Encoding.ASCII.GetString(head, 8, 4);
            if (brand is "heic" or "heix" or "hevc" or "hevx" or "heim" or "heis" or "hevm" or "hevs" or "mif1" or "msf1" or "heif") return "heic";
        }
        return null;
    }

    /// <summary>The kind a declared (normalized) MIME type promises; HEIC and HEIF are one family.</summary>
    public static string KindOf(string contentType) => contentType switch
    {
        "image/jpeg" => "jpeg",
        "image/png" => "png",
        "image/webp" => "webp",
        _ => "heic",
    };

    public static string NewPath(Guid jobId, string contentType) =>
        $"jobs/{jobId:D}/{Guid.NewGuid():N}.{Extensions[contentType]}";

    /// <summary>A path the API issued for this job: jobs/{jobId}/{32 hex}.{ext}.</summary>
    public static bool BelongsToJob(string? path, Guid jobId) =>
        path is not null && Regex.IsMatch(path,
            $@"\Ajobs/{jobId:D}/[0-9a-f]{{32}}\.({string.Join('|', Extensions.Values)})\z", RegexOptions.CultureInvariant);

    public static async Task<JobPhotoResponse> ToResponse(IBlobStorage storage, JobPhoto photo, CancellationToken ct)
    {
        var url = await storage.GetSignedUrlAsync(Bucket, photo.StoragePath, DownloadLifetime, ct);
        return new JobPhotoResponse(photo.Id, url, DateTimeOffset.UtcNow.Add(DownloadLifetime));
    }
}

/// <summary>Builds <see cref="ClientJobResponse"/> for the jobs of one client. Takes the ordered job query, keeps its order.</summary>
public static class ClientJobProjection
{
    private sealed record JobRow(Guid Id, int Number, string Title, string Description, int TradeId, int AreaId, string Street,
        string HouseNumber, string? Entrance, string? Floor, string? Apartment, string? AddressNote, JobStatus Status, DateTimeOffset CreatedAt);

    /// <summary>Photos are signed and filled in only when <paramref name="storage"/> is given (single job); else Photos is null.</summary>
    public static async Task<List<ClientJobResponse>> Load(ReadDbContext db, IQueryable<Job> orderedJobs, IBlobStorage? storage, ILogger? log, CancellationToken ct)
    {
        var rows = await orderedJobs.Select(j => new JobRow(j.Id, j.Number, j.Title, j.Description, j.TradeId, j.AreaId, j.Street,
            j.HouseNumber, j.Entrance, j.Floor, j.Apartment, j.AddressNote, j.Status, j.CreatedAt)).ToListAsync(ct);
        if (rows.Count == 0) return [];

        var jobIds = rows.Select(r => r.Id).ToList();
        var tradeIds = rows.Select(r => r.TradeId).Distinct().ToList();
        var areaIds = rows.Select(r => r.AreaId).Distinct().ToList();

        var trades = await db.Trades.Where(t => tradeIds.Contains(t.Id)).ToDictionaryAsync(t => t.Id, t => new TradeResponse(t.Id, t.Name), ct);
        var areas = await db.Areas.Where(a => areaIds.Contains(a.Id))
            .Join(db.Areas, a => a.ParentId, p => p.Id, (a, p) => new MeAreaResponse(a.Id, a.Name, p.Id, p.Name))
            .ToDictionaryAsync(a => a.Id, ct);

        var photoRows = await db.JobPhotos.Where(p => jobIds.Contains(p.JobId)).OrderBy(p => p.Id).ToListAsync(ct);
        var photosByJob = photoRows.GroupBy(p => p.JobId).ToDictionary(g => g.Key, g => g.ToList());

        // Withdrawn bids and bids of a blocked worker are never shown or counted. Never selects the worker's phone.
        var bidRows = await db.Bids.Where(b => jobIds.Contains(b.JobId) && b.Status != BidStatus.Withdrawn)
            .Join(db.Users.Where(u => u.BlockedAt == null), b => b.WorkerId, u => u.Id, (b, u) => new
            {
                b.JobId, b.Id, b.WorkerId, WorkerName = u.Name, u.RatingSum, u.RatingCount,
                b.ArrivalWindowStart, b.ArrivalWindowEnd, b.DiagnosticFee, b.HourlyRate, b.Note, b.Status, b.CreatedAt,
            })
            .OrderByDescending(b => b.CreatedAt).ThenBy(b => b.Id)
            .ToListAsync(ct);
        var bidsByJob = bidRows.GroupBy(b => b.JobId).ToDictionary(g => g.Key, g => g.Select(b => new ClientBidResponse(
            b.Id, b.WorkerId, b.WorkerName,
            b.RatingCount > 0 ? Math.Round((double)b.RatingSum / b.RatingCount, 2) : null, b.RatingCount,
            b.ArrivalWindowStart, b.ArrivalWindowEnd, b.DiagnosticFee, b.HourlyRate, b.Note,
            b.Status.ToString().ToLowerInvariant(), b.CreatedAt)).ToList());

        var result = new List<ClientJobResponse>(rows.Count);
        foreach (var r in rows)
        {
            var photos = photosByJob.GetValueOrDefault(r.Id) ?? [];
            List<JobPhotoResponse>? signed = null;
            if (storage is not null)
            {
                signed = [];
                foreach (var photo in photos)
                {
                    try { signed.Add(await JobPhotoRules.ToResponse(storage, photo, ct)); }
                    catch (Exception e) when (e is not OperationCanceledException)
                    {
                        // One missing or unsignable file must not take the page down: leave that photo out.
                        log?.LogWarning("Photo {PhotoId} of job {JobId} could not be signed ({ErrorType}); left out.", photo.Id, r.Id, e.GetType().Name);
                    }
                }
            }
            var bids = bidsByJob.GetValueOrDefault(r.Id) ?? [];
            result.Add(new ClientJobResponse(r.Id, r.Number, r.Title, r.Description, trades[r.TradeId], areas[r.AreaId], r.Street,
                r.HouseNumber, r.Entrance, r.Floor, r.Apartment, r.AddressNote, r.Status.ToString().ToLowerInvariant(), r.CreatedAt,
                photos.Count, signed, bids.Count, bids));
        }
        return result;
    }
}
