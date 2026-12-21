using Handyman.Api.Domain.Entities;
using Handyman.Api.Features.Me;
using Handyman.Api.Features.Trades;
using Microsoft.EntityFrameworkCore;

namespace Handyman.Api.Features.Bids;

/// <summary>
/// Builds <see cref="BidResponse"/> from bids and their jobs. Takes plain queryables so it works with either context.
/// Selects only street-level job columns: the house number, entrance, floor, apartment and note are never read.
/// </summary>
public static class BidProjection
{
    public static async Task<List<BidResponse>> Build(IReadOnlyList<Bid> bids, IQueryable<Job> jobs, IQueryable<Trade> trades,
        IQueryable<Area> areas, CancellationToken ct)
    {
        if (bids.Count == 0) return [];

        var jobIds = bids.Select(b => b.JobId).Distinct().ToList();
        var jobRows = await jobs.AsNoTracking().Where(j => jobIds.Contains(j.Id))
            .Select(j => new { j.Id, j.Number, j.Title, j.TradeId, j.AreaId, j.Street, j.Status })
            .ToDictionaryAsync(j => j.Id, ct);
        var tradeIds = jobRows.Values.Select(j => j.TradeId).Distinct().ToList();
        var areaIds = jobRows.Values.Select(j => j.AreaId).Distinct().ToList();
        var tradeMap = await trades.AsNoTracking().Where(t => tradeIds.Contains(t.Id)).ToDictionaryAsync(t => t.Id, t => new TradeResponse(t.Id, t.Name), ct);
        var areaMap = await areas.AsNoTracking().Where(a => areaIds.Contains(a.Id))
            .Join(areas, a => a.ParentId, p => p.Id, (a, p) => new MeAreaResponse(a.Id, a.Name, p.Id, p.Name))
            .ToDictionaryAsync(a => a.Id, ct);

        return bids.Select(b =>
        {
            var j = jobRows[b.JobId];
            return new BidResponse(b.Id, b.Status.ToString().ToLowerInvariant(), b.ArrivalWindowStart, b.ArrivalWindowEnd,
                b.DiagnosticFee, b.HourlyRate, b.Note, b.CreatedAt, j.Id, j.Number, j.Title, tradeMap[j.TradeId], areaMap[j.AreaId],
                j.Street, j.Status.ToString().ToLowerInvariant());
        }).ToList();
    }
}
