using Handyman.Api.Auth;
using Handyman.Api.Cqrs;
using Handyman.Api.Data;
using Handyman.Api.Domain.Entities;
using Handyman.Api.Features.Me;
using Handyman.Api.Features.Trades;
using Microsoft.EntityFrameworkCore;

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
    private readonly ReadDbContext _db;

    public ListOpenJobsHandler(ReadDbContext db) => _db = db;

    public async Task<OpenJobsPageResponse> Handle(ListOpenJobsQuery query, CancellationToken ct)
    {
        var workerId = query.WorkerId;
        await WorkerCaller.Require(_db.Users, workerId, ct);
        await WorkerCaller.RequireApproved(_db.WorkerProfiles, workerId, ct);
        var after = ListMyJobsHandler.DecodeCursor(query.Cursor, "o");

        var tradeIds = await _db.WorkerTrades.Where(t => t.WorkerId == workerId).Select(t => t.TradeId).ToListAsync(ct);
        var areaIds = await _db.WorkerAreas.Where(a => a.WorkerId == workerId).Select(a => a.AreaId).ToListAsync(ct);

        var jobs = _db.Jobs.Where(j => j.Status == JobStatus.Open
            && tradeIds.Contains(j.TradeId) && areaIds.Contains(j.AreaId)
            && !_db.Users.Any(u => u.Id == j.ClientId && u.BlockedAt != null)
            && !_db.Bids.Any(b => b.JobId == j.Id && b.WorkerId == workerId));
        if (after is { } c)
            jobs = jobs.Where(j => j.CreatedAt < c.CreatedAt || (j.CreatedAt == c.CreatedAt && j.Id.CompareTo(c.Id) < 0));

        // One more than a page tells whether there is a next page. Only street-level columns are selected.
        var rows = await jobs.OrderByDescending(j => j.CreatedAt).ThenByDescending(j => j.Id).Take(ListMyJobsHandler.PageSize + 1)
            .Select(j => new { j.Id, j.Number, j.Title, j.Description, j.TradeId, j.AreaId, j.Street, j.CreatedAt }).ToListAsync(ct);
        if (rows.Count == 0) return new OpenJobsPageResponse([], null);

        var ids = rows.Select(r => r.Id).ToList();
        var trades = await _db.Trades.Where(t => tradeIds.Contains(t.Id)).ToDictionaryAsync(t => t.Id, t => new TradeResponse(t.Id, t.Name), ct);
        var rowAreaIds = rows.Select(r => r.AreaId).Distinct().ToList();
        var areas = await _db.Areas.Where(a => rowAreaIds.Contains(a.Id))
            .Join(_db.Areas, a => a.ParentId, p => p.Id, (a, p) => new MeAreaResponse(a.Id, a.Name, p.Id, p.Name))
            .ToDictionaryAsync(a => a.Id, ct);
        var photoCounts = await _db.JobPhotos.Where(p => ids.Contains(p.JobId)).GroupBy(p => p.JobId)
            .Select(g => new { JobId = g.Key, Count = g.Count() }).ToDictionaryAsync(g => g.JobId, g => g.Count, ct);

        var items = rows.Select(r => new OpenJobResponse(r.Id, r.Number, r.Title, r.Description, trades[r.TradeId], areas[r.AreaId],
            r.Street, r.CreatedAt, photoCounts.GetValueOrDefault(r.Id))).ToList();

        if (items.Count <= ListMyJobsHandler.PageSize) return new OpenJobsPageResponse(items, null);
        items.RemoveAt(ListMyJobsHandler.PageSize);
        var last = items[^1];
        return new OpenJobsPageResponse(items, ListMyJobsHandler.EncodeCursor("o", last.CreatedAt, last.Id));
    }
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
