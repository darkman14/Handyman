using Handyman.Api.Auth;
using Handyman.Api.Cqrs;
using Handyman.Api.Data;

namespace Handyman.Api.Features.Bids;

/// <summary>
/// One page of the caller's own bids in every status including withdrawn, newest first (bid created time descending, then id).
/// Bids on jobs of blocked clients are left out. Cursor is opaque, page size 20, NextCursor null on the last page.
/// Invalid cursor: 400 validation_failed naming cursor.
/// </summary>
public sealed record MyBidsPageResponse(IReadOnlyList<BidResponse> Items, string? NextCursor);

/// <summary>Order of checks: 401, 403 user_blocked, 404 profile_missing, 403 not_allowed (not a worker), 400 validation_failed (cursor). Pending workers are allowed.</summary>
public sealed record ListMyBidsQuery(Guid WorkerId, string? Cursor) : IQuery<MyBidsPageResponse>;

public sealed class ListMyBidsHandler : IQueryHandler<ListMyBidsQuery, MyBidsPageResponse>
{
    public Task<MyBidsPageResponse> Handle(ListMyBidsQuery query, CancellationToken ct) => throw new NotImplementedException();
}

public static class ListMyBids
{
    public static void Map(RouteGroupBuilder api) =>
        api.MapGet("/bids/mine", async (string? cursor, System.Security.Claims.ClaimsPrincipal user, IQueryHandler<ListMyBidsQuery, MyBidsPageResponse> handler, CancellationToken ct) =>
                Results.Ok(await handler.Handle(new ListMyBidsQuery(user.Id(), cursor), ct)))
            .WithName("ListMyBids")
            .Produces<MyBidsPageResponse>(StatusCodes.Status200OK)
            .ProducesProblem(StatusCodes.Status400BadRequest)   // validation_failed (cursor)
            .ProducesProblem(StatusCodes.Status401Unauthorized) // unauthorized
            .ProducesProblem(StatusCodes.Status403Forbidden)    // user_blocked, not_allowed
            .ProducesProblem(StatusCodes.Status404NotFound);    // profile_missing
}
