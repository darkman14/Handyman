using Handyman.Api.Features.Me;
using Handyman.Api.Features.Trades;

namespace Handyman.Api.Features.Bids;

/// <summary>
/// A worker's own bid with its job (My bids item, also the 201 body of POST /api/jobs/{id}/bids).
/// Status is "active", "accepted", "rejected" or "withdrawn". JobStatus is "open", "assigned", "done", "closed" or "cancelled".
/// Window times are UTC. Street only: never house number, entrance, floor, apartment, address note, client name or phone,
/// not even for an accepted bid (full address for the hired worker comes in E06).
/// </summary>
public sealed record BidResponse(
    Guid Id,
    string Status,
    DateTimeOffset ArrivalWindowStart,
    DateTimeOffset ArrivalWindowEnd,
    int DiagnosticFee,
    int HourlyRate,
    string? Note,
    DateTimeOffset CreatedAt,
    Guid JobId,
    int JobNumber,
    string JobTitle,
    TradeResponse JobTrade,
    MeAreaResponse JobArea,
    string JobStreet,
    string JobStatus);
