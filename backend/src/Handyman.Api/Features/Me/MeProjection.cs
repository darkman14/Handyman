using Handyman.Api.Domain;
using Handyman.Api.Domain.Entities;
using Handyman.Api.Features.Areas;
using Handyman.Api.Features.Trades;
using Microsoft.EntityFrameworkCore;

namespace Handyman.Api.Features.Me;

/// <summary>
/// Reads one user's profile as <see cref="MeResponse"/>, shared by GET /api/me (ReadDbContext) and PUT /api/me
/// (AppDbContext, to answer with what was saved). Takes plain queryables so it works with either context.
/// </summary>
public static class MeProjection
{
    // Same display order as GET /api/trades (Features/Trades/ListTrades.cs).
    private static readonly string[] TradeOrder =
        ["Appliance repair", "Electrical", "Plumbing", "Heating & AC", "Painting", "Carpentry"];

    public static async Task<MeResponse> Load(
        IQueryable<User> users, IQueryable<WorkerProfile> profiles,
        IQueryable<WorkerTrade> workerTrades, IQueryable<Trade> trades,
        IQueryable<WorkerArea> workerAreas, IQueryable<Area> areas,
        Guid userId, CancellationToken ct)
    {
        var user = await users.AsNoTracking().Where(u => u.Id == userId)
            .Select(u => new { u.Id, u.Phone, u.Role, u.Name, u.HomeAreaId })
            .FirstOrDefaultAsync(ct) ?? throw new ProfileMissingException();

        var role = user.Role.ToString().ToLowerInvariant();
        var homeArea = user.HomeAreaId is null ? null : await areas.AsNoTracking()
            .Where(a => a.Id == user.HomeAreaId && a.Kind == AreaKind.Neighborhood && a.ParentId != null)
            .Join(areas.AsNoTracking(), a => a.ParentId, p => p.Id, (a, p) => new MeAreaResponse(a.Id, a.Name, p.Id, p.Name))
            .FirstOrDefaultAsync(ct);
        if (user.Role != UserRole.Worker)
            return new MeResponse(user.Id, user.Phone, role, user.Name, null, homeArea);

        var profile = await profiles.AsNoTracking().Where(p => p.UserId == userId)
            .Select(p => new { p.Bio, p.ApprovedAt })
            .FirstOrDefaultAsync(ct);

        var tradeRows = await workerTrades.AsNoTracking().Where(w => w.WorkerId == userId)
            .Join(trades.AsNoTracking(), w => w.TradeId, t => t.Id, (_, t) => new TradeResponse(t.Id, t.Name))
            .ToListAsync(ct);
        var orderedTrades = tradeRows
            .OrderBy(t => TradeOrder.Contains(t.Name) ? Array.IndexOf(TradeOrder, t.Name) : int.MaxValue)
            .ThenBy(t => t.Id)
            .ToList();

        var areaRows = await workerAreas.AsNoTracking().Where(w => w.WorkerId == userId)
            .Join(areas.AsNoTracking(), w => w.AreaId, a => a.Id, (_, a) => a)
            .Where(a => a.Kind == AreaKind.Neighborhood && a.ParentId != null)
            .Join(areas.AsNoTracking(), a => a.ParentId, p => p.Id,
                (a, p) => new MeAreaResponse(a.Id, a.Name, p.Id, p.Name))
            .ToListAsync(ct);
        // Sorted in memory: the database collation does not know Serbian Latin.
        var orderedAreas = areaRows
            .OrderBy(a => a.ParentName, SerbianLatinComparer.Instance)
            .ThenBy(a => a.Name, SerbianLatinComparer.Instance)
            .ThenBy(a => a.Id)
            .ToList();

        var bio = string.IsNullOrEmpty(profile?.Bio) ? null : profile.Bio;
        return new MeResponse(user.Id, user.Phone, role, user.Name,
            new MeWorkerResponse(bio, profile?.ApprovedAt != null, orderedTrades, orderedAreas), homeArea);
    }
}
