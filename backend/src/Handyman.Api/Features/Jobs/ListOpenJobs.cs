using Handyman.Api.Auth;
using Handyman.Api.Cqrs;
using Handyman.Api.Data;
using Handyman.Api.Features.Me;
using Handyman.Api.Features.Trades;

namespace Handyman.Api.Features.Jobs;

/// <summary>
/// An open job as a matched worker sees it: neighborhood (with municipality) and street only. Never house number, entrance,
/// floor, apartment, address note, client name, id or phone, and no photo URLs. Newest first.
/// </summary>
public sealed record OpenJobResponse(
    Guid Id,
    int Number,
    string Title,
    string Description,
    TradeResponse Trade,
    MeAreaResponse Area,
    string Street,
    DateTimeOffset CreatedAt,
    int PhotoCount);

/// <summary>One page of matching open jobs. Cursor is opaque, page size 20, NextCursor null on the last page. Invalid cursor: 400 validation_failed naming cursor.</summary>
public sealed record OpenJobsPageResponse(IReadOnlyList<OpenJobResponse> Items, string? NextCursor);

/// <summary>
/// Order of checks: 401, 403 user_blocked, 404 profile_missing, 403 not_allowed (not a worker), 403 worker_not_approved, 400 validation_failed (cursor).
/// Matches: job trade is one of the worker's trades, job neighborhood is one of the worker's covered neighborhoods, status Open,
/// client not blocked, no bid by the worker on it in any status.
/// </summary>
public sealed record ListOpenJobsQuery(Guid WorkerId, string? Cursor) : IQuery<OpenJobsPageResponse>;

public sealed class ListOpenJobsHandler : IQueryHandler<ListOpenJobsQuery, OpenJobsPageResponse>
{
    public Task<OpenJobsPageResponse> Handle(ListOpenJobsQuery query, CancellationToken ct) => throw new NotImplementedException();
}

public static class ListOpenJobs
{
    public static void Map(RouteGroupBuilder api) =>
        api.MapGet("/jobs/open", async (string? cursor, System.Security.Claims.ClaimsPrincipal user, IQueryHandler<ListOpenJobsQuery, OpenJobsPageResponse> handler, CancellationToken ct) =>
                Results.Ok(await handler.Handle(new ListOpenJobsQuery(user.Id(), cursor), ct)))
            .WithName("ListOpenJobs")
            .Produces<OpenJobsPageResponse>(StatusCodes.Status200OK)
            .ProducesProblem(StatusCodes.Status400BadRequest)   // validation_failed (cursor)
            .ProducesProblem(StatusCodes.Status401Unauthorized) // unauthorized
            .ProducesProblem(StatusCodes.Status403Forbidden)    // user_blocked, not_allowed, worker_not_approved
            .ProducesProblem(StatusCodes.Status404NotFound);    // profile_missing
}
