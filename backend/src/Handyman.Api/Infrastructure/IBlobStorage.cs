namespace Handyman.Api.Infrastructure;

/// <summary>A one-time signed upload: the app PUTs the file to <see cref="Url"/> until <see cref="ExpiresAt"/>.</summary>
public sealed record SignedUpload(string Url, DateTimeOffset ExpiresAt);

/// <summary>What Storage knows about a stored object. ContentType is lower case without parameters.</summary>
public sealed record BlobInfo(string ContentType, long SizeBytes);

public interface IBlobStorage
{
    Task<string> UploadAsync(string bucket, string path, Stream content, string contentType, CancellationToken ct = default);
    Task<string> GetSignedUrlAsync(string bucket, string path, TimeSpan lifetime, CancellationToken ct = default);
    Task DeleteAsync(string bucket, string path, CancellationToken ct = default);

    /// <summary>A signed URL for uploading one new object at <paramref name="path"/> (the path must not exist yet).</summary>
    Task<SignedUpload> CreateSignedUploadUrlAsync(string bucket, string path, CancellationToken ct = default);

    /// <summary>Type and size of the stored object, or null when there is no such object.</summary>
    Task<BlobInfo?> GetInfoAsync(string bucket, string path, CancellationToken ct = default);
}
