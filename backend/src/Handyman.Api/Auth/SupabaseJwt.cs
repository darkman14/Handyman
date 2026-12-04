using System.Text;
using Handyman.Api.Infrastructure;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.Extensions.Options;
using Microsoft.IdentityModel.Tokens;

namespace Handyman.Api.Auth;

public static class SupabaseJwt
{
    /// <summary>Tolerated difference between our clock and Supabase's when checking <c>exp</c> / <c>nbf</c>.</summary>
    public static readonly TimeSpan ClockSkew = TimeSpan.FromSeconds(30);

    /// <summary>
    /// A validly signed token is still refused (401) unless it belongs to a signed-in user: <c>sub</c> must be a GUID
    /// and <c>role</c> must be "authenticated" (the Supabase anon key has role "anon" and no sub).
    /// </summary>
    private static Task RejectUnusableIdentity(TokenValidatedContext context)
    {
        var principal = context.Principal;
        var sub = principal?.FindFirst("sub")?.Value;
        var role = principal?.FindFirst("role")?.Value;
        if (!Guid.TryParse(sub, out var id) || id == Guid.Empty || role != "authenticated")
            context.Fail("Token is not a signed-in user token.");
        return Task.CompletedTask;
    }

    /// <summary>401 for a missing, invalid or expired token: problem+json with code "unauthorized", WWW-Authenticate kept.</summary>
    private static Task WriteUnauthorizedProblem(JwtBearerChallengeContext context)
    {
        context.HandleResponse();
        var error = string.IsNullOrEmpty(context.Error) ? (context.AuthenticateFailure is null ? null : "invalid_token") : context.Error;
        context.Response.Headers.WWWAuthenticate = error is null ? "Bearer" : $"Bearer error=\"{error}\"";
        var problem = ApiExceptionHandler.ProblemFor(StatusCodes.Status401Unauthorized, "unauthorized", "Unauthorized", "Sign in again.");
        var options = context.HttpContext.RequestServices.GetRequiredService<IOptions<Microsoft.AspNetCore.Http.Json.JsonOptions>>().Value.SerializerOptions;
        return ApiExceptionHandler.WriteAsync(context.HttpContext, problem, options, context.HttpContext.RequestAborted);
    }

    public static IServiceCollection AddSupabaseJwt(this IServiceCollection services)
    {
        services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme).AddJwtBearer();
        services.AddSingleton<JwksCache>();
        services.AddOptions<JwtBearerOptions>(JwtBearerDefaults.AuthenticationScheme)
            .Configure<IOptions<SupabaseOptions>, JwksCache>((options, supabase, jwks) =>
            {
                var url = supabase.Value.Url.TrimEnd('/');
                options.MapInboundClaims = false; // keep "sub" as "sub"
                options.TokenValidationParameters = new TokenValidationParameters
                {
                    ValidateIssuer = true,
                    ValidIssuer = string.IsNullOrWhiteSpace(supabase.Value.Issuer)
                        ? $"{url}/auth/v1"
                        : supabase.Value.Issuer.Trim(),
                    ValidateAudience = true,
                    ValidAudience = "authenticated",
                    ValidateLifetime = true,
                    RequireExpirationTime = true,
                    ClockSkew = ClockSkew,
                    ValidateIssuerSigningKey = true,
                    NameClaimType = "sub",
                };
                if (!string.IsNullOrEmpty(supabase.Value.JwtSecret))
                {
                    // Legacy shared-secret projects sign with HS256 only.
                    options.TokenValidationParameters.ValidAlgorithms = [SecurityAlgorithms.HmacSha256];
                    options.TokenValidationParameters.IssuerSigningKey =
                        new SymmetricSecurityKey(Encoding.UTF8.GetBytes(supabase.Value.JwtSecret));
                }
                else
                {
                    // Asymmetric signing keys from the JWKS; never accept HS* (key confusion) or "none".
                    options.TokenValidationParameters.ValidAlgorithms =
                        [SecurityAlgorithms.EcdsaSha256, SecurityAlgorithms.RsaSha256];
                    options.TokenValidationParameters.IssuerSigningKeyResolver =
                        (_, _, kid, _) => jwks.GetKeys($"{url}/auth/v1/.well-known/jwks.json", kid);
                }
                options.Events = new JwtBearerEvents { OnTokenValidated = RejectUnusableIdentity, OnChallenge = WriteUnauthorizedProblem };
            });
        services.AddAuthorization();
        return services;
    }
}

/// <summary>
/// Downloads and caches the Supabase JWKS; refreshes when an unknown key id shows up. The download has a short
/// timeout and never runs under a lock: one caller refreshes, the others keep using the cached keys. A failed
/// refresh keeps the last good key set and is not retried for <see cref="FailureBackoff"/>.
/// </summary>
public class JwksCache
{
    public static readonly TimeSpan DefaultTimeout = TimeSpan.FromSeconds(3);
    public static readonly TimeSpan FailureBackoff = TimeSpan.FromSeconds(30);

    private readonly HttpClient _http;
    private readonly TimeSpan _failureBackoff;
    private int _refreshing;
    private volatile JwksSnapshot? _snapshot;
    private long _failedAtTicks = long.MinValue;

    private sealed record JwksSnapshot(JsonWebKeySet Set, DateTime Fetched);

    public JwksCache() : this(null, DefaultTimeout, FailureBackoff) { }

    /// <summary>For tests: a custom message handler, request timeout and failure back-off.</summary>
    public JwksCache(HttpMessageHandler? handler, TimeSpan timeout, TimeSpan failureBackoff)
    {
        _http = handler is null ? new HttpClient() : new HttpClient(handler);
        _http.Timeout = timeout;
        _failureBackoff = failureBackoff;
    }

    public IEnumerable<SecurityKey> GetKeys(string jwksUrl, string? kid)
    {
        var snapshot = _snapshot;
        var now = DateTime.UtcNow;
        if (NeedsRefresh(snapshot, kid, now) && !InBackoff(now))
        {
            if (Interlocked.CompareExchange(ref _refreshing, 1, 0) == 0)
            {
                try
                {
                    // Another caller may have refreshed between our check and taking the flag: decide again on the current state.
                    snapshot = _snapshot;
                    now = DateTime.UtcNow;
                    if (NeedsRefresh(snapshot, kid, now) && !InBackoff(now))
                    {
                        var set = new JsonWebKeySet(Download(jwksUrl));
                        // A valid answer without signing keys (200 {} behind a proxy) is a failed refresh, not a new key set.
                        if (set.GetSigningKeys().Count == 0) throw new InvalidOperationException("JWKS has no signing keys.");
                        snapshot = _snapshot = new JwksSnapshot(set, DateTime.UtcNow);
                    }
                }
                catch (Exception)
                {
                    // Hanging, unreachable, malformed or empty JWKS: keep serving the last good keys, do not retry right away.
                    Interlocked.Exchange(ref _failedAtTicks, DateTime.UtcNow.Ticks);
                }
                finally
                {
                    Interlocked.Exchange(ref _refreshing, 0);
                }
            }
            else if (snapshot == null)
            {
                // First download in flight and nothing cached: wait for it (bounded by the request timeout) instead of failing the request.
                var deadline = DateTime.UtcNow + _http.Timeout;
                while (_snapshot == null && Volatile.Read(ref _refreshing) == 1 && DateTime.UtcNow < deadline)
                    Thread.Sleep(10);
            }
            snapshot = _snapshot;
        }
        return snapshot?.Set.GetSigningKeys() ?? [];
    }

    /// <summary>
    /// Synchronous on purpose: GetKeys is called from the synchronous key resolver, and a sync-over-async download needs a
    /// thread-pool thread to finish, which starves when many callers wait on a cold cache (the timeout is the only exit).
    /// </summary>
    private string Download(string jwksUrl)
    {
        using var response = _http.Send(new HttpRequestMessage(HttpMethod.Get, jwksUrl));
        response.EnsureSuccessStatusCode();
        using var reader = new StreamReader(response.Content.ReadAsStream());
        return reader.ReadToEnd();
    }

    private static bool NeedsRefresh(JwksSnapshot? snapshot, string? kid, DateTime now)
    {
        var stale = snapshot == null || now - snapshot.Fetched > TimeSpan.FromHours(1);
        var unknown = kid != null && snapshot != null && !snapshot.Set.Keys.Any(k => k.Kid == kid)
                      && now - snapshot.Fetched > TimeSpan.FromMinutes(1);
        return stale || unknown;
    }

    private bool InBackoff(DateTime now)
    {
        var failed = Interlocked.Read(ref _failedAtTicks);
        return failed != long.MinValue && now - new DateTime(failed, DateTimeKind.Utc) < _failureBackoff;
    }
}
