using System.Collections.Concurrent;
using Handyman.Api.Infrastructure;

namespace Handyman.Api.Tests.Infrastructure;

public class FakeBlobStorage : IBlobStorage
{
    public ConcurrentDictionary<string, byte[]> Objects { get; } = new();
    public ConcurrentDictionary<string, BlobInfo> Infos { get; } = new();
    /// <summary>Every path a signed upload URL was issued for ("bucket/path").</summary>
    public ConcurrentQueue<string> IssuedUploads { get; } = new();
    public ConcurrentQueue<string> Deleted { get; } = new();

    public async Task<string> UploadAsync(string bucket, string path, Stream content, string contentType, CancellationToken ct = default)
    {
        using var buffer = new MemoryStream();
        await content.CopyToAsync(buffer, ct);
        Objects[$"{bucket}/{path}"] = buffer.ToArray();
        Infos[$"{bucket}/{path}"] = new BlobInfo(contentType, buffer.Length);
        return path;
    }

    /// <summary>Pretends the app uploaded a file through the signed URL, without allocating its bytes.</summary>
    public void SimulateUpload(string bucket, string path, string contentType, long sizeBytes) =>
        Infos[$"{bucket}/{path}"] = new BlobInfo(contentType, sizeBytes);

    public Task<string> GetSignedUrlAsync(string bucket, string path, TimeSpan lifetime, CancellationToken ct = default)
        => Task.FromResult($"http://fake-storage/{bucket}/{path}?token=signed");

    public Task DeleteAsync(string bucket, string path, CancellationToken ct = default)
    {
        Objects.TryRemove($"{bucket}/{path}", out _);
        Infos.TryRemove($"{bucket}/{path}", out _);
        Deleted.Enqueue($"{bucket}/{path}");
        return Task.CompletedTask;
    }

    public Task<SignedUpload> CreateSignedUploadUrlAsync(string bucket, string path, CancellationToken ct = default)
    {
        IssuedUploads.Enqueue($"{bucket}/{path}");
        return Task.FromResult(new SignedUpload($"http://fake-storage/upload/{bucket}/{path}?token=upload", DateTimeOffset.UtcNow.AddHours(2)));
    }

    public Task<BlobInfo?> GetInfoAsync(string bucket, string path, CancellationToken ct = default)
        => Task.FromResult(Infos.TryGetValue($"{bucket}/{path}", out var info) ? info : null);
}
