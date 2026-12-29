using System.Text.Json.Serialization;
using Handyman.Api.Features.Bids;
using Handyman.Api.Features.Me;
using Handyman.Api.Features.Trades;

namespace Handyman.Api.Features.Jobs;

/// <summary>
/// A job as a worker sees it (GET /api/jobs/{id} for a worker). Neighborhood (with municipality) and street only, with signed photo URLs.
/// The address block (HouseNumber, Entrance, Floor, Apartment, AddressNote) and Client are NOT serialized at all
/// (no keys, not null) unless the caller is the hired worker and the job is Assigned or Done; Entrance, Floor, Apartment and
/// AddressNote are also omitted when empty. Never a client id. MyBid is the caller's own bid on the job in any status
/// (null when they have none); it is street only like My bids.
/// ClientFirstName, MyRating and OtherRating: only for the hired worker, only while Done or Closed (ClientFirstName stays after Closed hides Client). MyRating once the worker rated;
/// OtherRating only when both ratings exist (Closed). Keys absent otherwise (never null); a rejected bidder or any other worker never gets them.
/// RatingDueAt (UTC) = finished time + 14 days, when a missing rating is given automatically; only for the hired worker while the job is Done, absent otherwise.
/// CancelledBy ("client" or "worker") is serialized only for the hired worker of a cancelled job; other bidders never get the key.
/// </summary>
public sealed record WorkerJobResponse(
    Guid Id,
    int Number,
    string Title,
    string Description,
    TradeResponse Trade,
    MeAreaResponse Area,
    string Street,
    string Status,
    DateTimeOffset CreatedAt,
    int PhotoCount,
    IReadOnlyList<JobPhotoResponse> Photos,
    BidResponse? MyBid,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? HouseNumber = null,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? Entrance = null,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? Floor = null,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? Apartment = null,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? AddressNote = null,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] JobClientResponse? Client = null,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? CancelledBy = null,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? ClientFirstName = null,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] RatingResponse? MyRating = null,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] RatingResponse? OtherRating = null,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] DateTimeOffset? RatingDueAt = null);

/// <summary>The client's name and phone (E.164), only for the hired worker while the job is Assigned or Done.</summary>
public sealed record JobClientResponse(string Name, string Phone);
