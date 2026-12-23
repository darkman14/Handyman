using Handyman.Api.Auth;
using Handyman.Api.Cqrs;
using Handyman.Api.Data;
using Handyman.Api.Features.Jobs;
using Microsoft.EntityFrameworkCore;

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
    private readonly ReadDbContext _db;

    public ListMyBidsHandler(ReadDbContext db) => _db = db;

    public async Task<MyBidsPageResponse> Handle(ListMyBidsQuery query, CancellationToken ct)
    {
        var workerId = query.WorkerId;
        await WorkerCaller.Require(_db.Users, workerId, ct);
        var after = ListMyJobsHandler.DecodeCursor(query.Cursor, "b");

        // Bids on jobs of a blocked client are hidden.
        var bids = _db.Bids.Where(b => b.WorkerId == workerId
            && !_db.Jobs.Any(j => j.Id == b.JobId && _db.Users.Any(u => u.Id == j.ClientId && u.BlockedAt != null)));
        if (after is { } c)
            bids = bids.Where(b => b.CreatedAt < c.CreatedAt || (b.CreatedAt == c.CreatedAt && b.Id.CompareTo(c.Id) < 0));

        // One more than a page tells whether there is a next page.
        var rows = await bids.OrderByDescending(b => b.CreatedAt).ThenByDescending(b => b.Id).Take(ListMyJobsHandler.PageSize + 1).ToListAsync(ct);
        var items = await BidProjection.Build(rows, _db.Jobs, _db.Trades, _db.Areas, ct);

        if (items.Count <= ListMyJobsHandler.PageSize) return new MyBidsPageResponse(items, null);
        items.RemoveAt(ListMyJobsHandler.PageSize);
        var last = items[^1];
        return new MyBidsPageResponse(items, ListMyJobsHandler.EncodeCursor("b", last.CreatedAt, last.Id));
    }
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
