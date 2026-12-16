using Handyman.Api.Features.Me;
using Handyman.Api.Features.Trades;

namespace Handyman.Api.Features.Jobs;

/// <summary>
/// A job as its own client sees it (GET /api/jobs/mine items, GET /api/jobs/{id}, POST /api/jobs answer).
/// Status is "open", "assigned", "done", "closed" or "cancelled". Area is the neighborhood with its municipality.
/// Optional address fields are null when empty. BidCount = active + accepted + rejected (never withdrawn);
/// Bids are newest first. Photos are signed download URLs; null in the list (use PhotoCount), filled by GET /api/jobs/{id}.
/// Never contains a worker phone.
/// </summary>
public sealed record ClientJobResponse(
    Guid Id,
    int Number,
    string Title,
    string Description,
    TradeResponse Trade,
    MeAreaResponse Area,
    string Street,
    string HouseNumber,
    string? Entrance,
    string? Floor,
    string? Apartment,
    string? AddressNote,
    string Status,
    DateTimeOffset CreatedAt,
    int PhotoCount,
    IReadOnlyList<JobPhotoResponse>? Photos,
    int BidCount,
    IReadOnlyList<ClientBidResponse> Bids);

/// <summary>Status is "active", "accepted" or "rejected". Rating average is null when the worker has no ratings.</summary>
public sealed record ClientBidResponse(
    Guid Id,
    Guid WorkerId,
    string WorkerName,
    double? WorkerRatingAverage,
    int WorkerRatingCount,
    DateTimeOffset ArrivalWindowStart,
    DateTimeOffset ArrivalWindowEnd,
    int DiagnosticFee,
    int HourlyRate,
    string? Note,
    string Status,
    DateTimeOffset CreatedAt);

/// <summary>Url is a signed download URL that expires; it is only ever given to the job's client.</summary>
public sealed record JobPhotoResponse(Guid Id, string Url, DateTimeOffset ExpiresAt);
