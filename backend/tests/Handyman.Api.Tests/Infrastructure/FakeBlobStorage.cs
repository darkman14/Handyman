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
    /// <summary>The first bytes of each object, what ReadHeadAsync returns.</summary>
    public ConcurrentDictionary<string, byte[]> Heads { get; } = new();

    public async Task<string> UploadAsync(string bucket, string path, Stream content, string contentType, CancellationToken ct = default)
    {
        using var buffer = new MemoryStream();
        await content.CopyToAsync(buffer, ct);
        Objects[$"{bucket}/{path}"] = buffer.ToArray();
        Infos[$"{bucket}/{path}"] = new BlobInfo(contentType, buffer.Length);
        Heads[$"{bucket}/{path}"] = buffer.ToArray()[..Math.Min(64, (int)buffer.Length)];
        return path;
    }

    /// <summary>Pretends the app uploaded a file through the signed URL, without allocating its bytes.
    /// <paramref name="head"/> are the file's first bytes; by default valid ones for the declared type (so the file "really is" that type).</summary>
    public void SimulateUpload(string bucket, string path, string contentType, long sizeBytes, byte[]? head = null)
    {
        Infos[$"{bucket}/{path}"] = new BlobInfo(contentType, sizeBytes);
        Heads[$"{bucket}/{path}"] = head ?? contentType.ToLowerInvariant() switch
        {
            "image/png" => [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 0],
            "image/webp" => "RIFF\0\0\0\0WEBP"u8.ToArray(),
            "image/heic" or "image/heif" => "\0\0\0\u0018ftypheic"u8.ToArray(),
            "application/pdf" => "%PDF-1.4"u8.ToArray(),
            _ => [0xFF, 0xD8, 0xFF, 0xE0, 0, 0, 0, 0, 0, 0, 0, 0],
        };
    }

    public Task<byte[]?> ReadHeadAsync(string bucket, string path, int count, CancellationToken ct = default) =>
        Task.FromResult(Heads.TryGetValue($"{bucket}/{path}", out var head) ? head[..Math.Min(count, head.Length)] : null);

    public Task<string> GetSignedUrlAsync(string bucket, string path, TimeSpan lifetime, CancellationToken ct = default)
        => Task.FromResult($"http://fake-storage/{bucket}/{path}?token=signed");

    public Task DeleteAsync(string bucket, string path, CancellationToken ct = default)
    {
        Objects.TryRemove($"{bucket}/{path}", out _);
        Infos.TryRemove($"{bucket}/{path}", out _);
        Heads.TryRemove($"{bucket}/{path}", out _);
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
