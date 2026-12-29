using Handyman.Api.Features.Me;
using Handyman.Api.Features.Trades;

namespace Handyman.Api.Features.Jobs;

/// <summary>
/// A job as its own client sees it (GET /api/jobs/mine items, GET /api/jobs/{id}, POST /api/jobs answer).
/// Status is "open", "assigned", "done", "closed" or "cancelled". Area is the neighborhood with its municipality.
/// Optional address fields are null when empty. BidCount = active + accepted + rejected (never withdrawn);
/// Bids are newest first. Photos are signed download URLs; null in the list (use PhotoCount), filled by GET /api/jobs/{id}.
/// A worker phone only on the hired (accepted) bid of GET /api/jobs/{id} and the hire answer, while the job is Assigned or Done; never in the list.
/// MyRating is the caller's rating once given (Done or Closed); OtherRating (the hired worker's) only when both exist (Closed). Keys absent otherwise, never null.
/// The hired worker's first name for "Rate Jelena" comes from the accepted bid in Bids (first word of WorkerName); the accepted bid always stays in Bids.
/// CancelledBy is "client" (the caller) or "worker" (the hired worker; the page names them from the accepted bid) once the job is cancelled; the key is absent otherwise.
/// RatingDueAt (UTC) = finished time + 14 days, when a missing rating is given automatically; only while the job is Done, absent otherwise. Same value for both sides.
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
    IReadOnlyList<ClientBidResponse> Bids,
    [property: System.Text.Json.Serialization.JsonIgnore(Condition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull)]
    string? CancelledBy = null,
    [property: System.Text.Json.Serialization.JsonIgnore(Condition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull)]
    RatingResponse? MyRating = null,
    [property: System.Text.Json.Serialization.JsonIgnore(Condition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull)]
    RatingResponse? OtherRating = null,
    [property: System.Text.Json.Serialization.JsonIgnore(Condition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull)]
    DateTimeOffset? RatingDueAt = null);

/// <summary>Status is "active", "accepted" or "rejected". Rating average is null when the worker has no ratings.
/// WorkerPhone (E.164) is not serialized unless this is the accepted bid and the job is Assigned or Done.</summary>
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
    DateTimeOffset CreatedAt,
    [property: System.Text.Json.Serialization.JsonIgnore(Condition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull)]
    string? WorkerPhone = null);

/// <summary>Url is a signed download URL that expires; it is only given to the job's client, a worker with a bid on the job, or a matched worker.</summary>
public sealed record JobPhotoResponse(Guid Id, string Url, DateTimeOffset ExpiresAt);
