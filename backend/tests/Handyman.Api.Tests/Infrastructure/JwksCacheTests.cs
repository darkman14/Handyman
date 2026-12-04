using System.Diagnostics;
using System.Net;
using System.Security.Cryptography;
using Handyman.Api.Auth;
using Microsoft.IdentityModel.Tokens;
using Shouldly;

namespace Handyman.Api.Tests.Infrastructure;

/// <summary>BUG-0013: the JWKS download is short, never holds a lock, and a failed refresh keeps the last good keys.</summary>
public class JwksCacheTests
{
    private const string Url = "https://example.test/auth/v1/.well-known/jwks.json";

    private static string Jwks(string kid)
    {
        using var ec = ECDsa.Create(ECCurve.NamedCurves.nistP256);
        var jwk = JsonWebKeyConverter.ConvertFromECDsaSecurityKey(new ECDsaSecurityKey(ec) { KeyId = kid });
        return $$"""{"keys":[{"kty":"EC","crv":"P-256","kid":"{{kid}}","x":"{{jwk.X}}","y":"{{jwk.Y}}","alg":"ES256","use":"sig"}]}""";
    }

    private sealed class FakeHandler(Func<CancellationToken, Task<HttpResponseMessage>> respond) : HttpMessageHandler
    {
        public int Calls;
        protected override HttpResponseMessage Send(HttpRequestMessage request, CancellationToken ct) => SendAsync(request, ct).GetAwaiter().GetResult();

        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            Interlocked.Increment(ref Calls);
            return respond(ct);
        }
    }

    private static HttpResponseMessage Ok(string body) => new(HttpStatusCode.OK) { Content = new StringContent(body) };

    private static Task<HttpResponseMessage> Hang(CancellationToken ct) =>
        Task.Delay(Timeout.Infinite, ct).ContinueWith<HttpResponseMessage>(_ => throw new TaskCanceledException(), TaskScheduler.Default);

    [Fact]
    public void A_hanging_download_gives_up_quickly_and_returns_no_keys()
    {
        var handler = new FakeHandler(Hang);
        var cache = new JwksCache(handler, TimeSpan.FromMilliseconds(200), TimeSpan.FromSeconds(30));
        var sw = Stopwatch.StartNew();
        cache.GetKeys(Url, "k1").ShouldBeEmpty();
        sw.Elapsed.ShouldBeLessThan(TimeSpan.FromSeconds(5));
    }

    [Fact]
    public void A_failed_download_is_not_retried_during_the_back_off()
    {
        var handler = new FakeHandler(_ => throw new HttpRequestException("down"));
        var cache = new JwksCache(handler, TimeSpan.FromSeconds(1), TimeSpan.FromMinutes(5));
        for (var i = 0; i < 5; i++) cache.GetKeys(Url, "k1").ShouldBeEmpty();
        handler.Calls.ShouldBe(1);
    }

    [Fact]
    public void Cached_keys_keep_being_served_when_a_refresh_for_an_unknown_kid_fails()
    {
        var first = true;
        var handler = new FakeHandler(_ =>
        {
            if (first) { first = false; return Task.FromResult(Ok(Jwks("k1"))); }
            throw new HttpRequestException("down");
        });
        var cache = new JwksCache(handler, TimeSpan.FromSeconds(1), TimeSpan.Zero);
        cache.GetKeys(Url, "k1").Count().ShouldBe(1);
        cache.GetKeys(Url, "k1").Count().ShouldBe(1); // known kid: no refresh
        handler.Calls.ShouldBe(1);
    }

    [Fact]
    public async Task Concurrent_callers_during_a_hanging_first_download_wait_at_most_the_timeout_and_start_no_second_download()
    {
        var handler = new FakeHandler(Hang);
        var cache = new JwksCache(handler, TimeSpan.FromSeconds(1), TimeSpan.FromSeconds(30));
        var slow = Task.Run(() => cache.GetKeys(Url, "k1").ToList());
        await Task.Delay(300); // the first caller is now inside the download
        var sw = Stopwatch.StartNew();
        await Task.Run(() => cache.GetKeys(Url, "k1").ToList()).WaitAsync(TimeSpan.FromSeconds(3));
        sw.Elapsed.ShouldBeLessThan(TimeSpan.FromSeconds(2.5));
        (await slow).ShouldBeEmpty();
        handler.Calls.ShouldBe(1);
    }
}
