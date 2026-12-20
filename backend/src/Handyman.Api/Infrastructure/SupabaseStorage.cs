using System.Net.Http.Headers;
using System.Net.Http.Json;
using Microsoft.Extensions.Options;

namespace Handyman.Api.Infrastructure;

/// <summary>Supabase Storage through its REST API, using the service-role key (server side only).</summary>
public class SupabaseStorage(HttpClient http, IOptions<SupabaseOptions> options) : IBlobStorage
{
    private string Base => options.Value.Url.TrimEnd('/') + "/storage/v1";

    private HttpRequestMessage Request(HttpMethod method, string url)
    {
        var request = new HttpRequestMessage(method, url);
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", options.Value.ServiceRoleKey);
        return request;
    }

    public async Task<string> UploadAsync(string bucket, string path, Stream content, string contentType, CancellationToken ct = default)
    {
        using var request = Request(HttpMethod.Post, $"{Base}/object/{bucket}/{path}");
        request.Content = new StreamContent(content);
        request.Content.Headers.ContentType = new MediaTypeHeaderValue(contentType);
        using var response = await http.SendAsync(request, ct);
        response.EnsureSuccessStatusCode();
        return path;
    }

    public async Task<string> GetSignedUrlAsync(string bucket, string path, TimeSpan lifetime, CancellationToken ct = default)
    {
        using var request = Request(HttpMethod.Post, $"{Base}/object/sign/{bucket}/{path}");
        request.Content = JsonContent.Create(new { expiresIn = (int)lifetime.TotalSeconds });
        using var response = await http.SendAsync(request, ct);
        response.EnsureSuccessStatusCode();
        var body = await response.Content.ReadFromJsonAsync<SignedUrl>(ct);
        return $"{Base}{body!.SignedURL}";
    }

    public async Task DeleteAsync(string bucket, string path, CancellationToken ct = default)
    {
        using var request = Request(HttpMethod.Delete, $"{Base}/object/{bucket}/{path}");
        using var response = await http.SendAsync(request, ct);
        response.EnsureSuccessStatusCode();
    }

    /// <summary>Signed upload URLs are valid for two hours (fixed by Supabase Storage).</summary>
    private static readonly TimeSpan UploadLifetime = TimeSpan.FromHours(2);

    public async Task<SignedUpload> CreateSignedUploadUrlAsync(string bucket, string path, CancellationToken ct = default)
    {
        using var request = Request(HttpMethod.Post, $"{Base}/object/upload/sign/{bucket}/{path}");
        using var response = await http.SendAsync(request, ct);
        response.EnsureSuccessStatusCode();
        var body = await response.Content.ReadFromJsonAsync<SignedUploadBody>(ct);
        return new SignedUpload($"{Base}{body!.Url}", DateTimeOffset.UtcNow.Add(UploadLifetime));
    }

    public async Task<BlobInfo?> GetInfoAsync(string bucket, string path, CancellationToken ct = default)
    {
        using var request = Request(HttpMethod.Get, $"{Base}/object/info/{bucket}/{path}");
        using var response = await http.SendAsync(request, ct);
        // Storage answers a missing object with 404 (older versions: 400 with a "not found" body).
        if (response.StatusCode is System.Net.HttpStatusCode.NotFound or System.Net.HttpStatusCode.BadRequest) return null;
        response.EnsureSuccessStatusCode();

        using var json = await System.Text.Json.JsonDocument.ParseAsync(await response.Content.ReadAsStreamAsync(ct), cancellationToken: ct);
        var root = json.RootElement;
        var metadata = root.TryGetProperty("metadata", out var m) && m.ValueKind == System.Text.Json.JsonValueKind.Object ? m : default;
        var contentType = Text(root, "contentType") ?? Text(root, "content_type") ?? Text(metadata, "mimetype");
        var size = Number(root, "size") ?? Number(metadata, "size");
        if (contentType is null || size is null) return null;
        return new BlobInfo(contentType.Split(';')[0].Trim().ToLowerInvariant(), size.Value);
    }

    private static string? Text(System.Text.Json.JsonElement e, string name) =>
        e.ValueKind == System.Text.Json.JsonValueKind.Object && e.TryGetProperty(name, out var v) && v.ValueKind == System.Text.Json.JsonValueKind.String
            ? v.GetString() : null;

    private static long? Number(System.Text.Json.JsonElement e, string name) =>
        e.ValueKind == System.Text.Json.JsonValueKind.Object && e.TryGetProperty(name, out var v) && v.ValueKind == System.Text.Json.JsonValueKind.Number
            ? v.GetInt64() : null;

    public async Task<byte[]?> ReadHeadAsync(string bucket, string path, int count, CancellationToken ct = default)
    {
        using var request = Request(HttpMethod.Get, $"{Base}/object/authenticated/{bucket}/{path}");
        request.Headers.Range = new RangeHeaderValue(0, count - 1);
        using var response = await http.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, ct);
        if (response.StatusCode is System.Net.HttpStatusCode.NotFound or System.Net.HttpStatusCode.BadRequest) return null;
        response.EnsureSuccessStatusCode();

        // A server that ignores Range sends the whole file: read only the first bytes and drop the rest.
        await using var stream = await response.Content.ReadAsStreamAsync(ct);
        var buffer = new byte[count];
        var read = 0;
        while (read < count)
        {
            var n = await stream.ReadAsync(buffer.AsMemory(read, count - read), ct);
            if (n == 0) break;
            read += n;
        }
        return buffer[..read];
    }

    private sealed record SignedUploadBody(string Url);

    private sealed record SignedUrl(string SignedURL);
}
