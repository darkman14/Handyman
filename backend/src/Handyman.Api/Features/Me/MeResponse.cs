using Handyman.Api.Features.Trades;

namespace Handyman.Api.Features.Me;

/// <summary>
/// The caller's own profile (GET and PUT /api/me). Role is "client", "worker" or "admin".
/// Worker is null for clients and admins; clients never see worker fields.
/// HomeArea is the neighborhood saved as home (null until a client's first request, see POST /api/jobs); the new-request form pre-fills from it.
/// </summary>
public sealed record MeResponse(Guid Id, string Phone, string Role, string Name, MeWorkerResponse? Worker, MeAreaResponse? HomeArea = null);

/// <summary>Worker-only part of the profile. Approved is false while waiting for approval (approved_at empty).</summary>
public sealed record MeWorkerResponse(
    string? Bio,
    bool Approved,
    IReadOnlyList<TradeResponse> Trades,
    IReadOnlyList<MeAreaResponse> Areas);

/// <summary>A covered neighborhood with its municipality, for display ("All of X" is computed by the app).</summary>
public sealed record MeAreaResponse(int Id, string Name, int ParentId, string ParentName);
