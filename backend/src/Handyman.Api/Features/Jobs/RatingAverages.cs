using Handyman.Api.Data;
using Handyman.Api.Domain.Entities;
using Microsoft.EntityFrameworkCore;

namespace Handyman.Api.Features.Jobs;

/// <summary>Moves the averages when a job closes. Used by the rating endpoint and the automatic rating, so both count the same way.</summary>
public static class RatingAverages
{
    /// <summary>
    /// Atomic increments in the caller's transaction, lowest ratee id first, so two jobs of the same two people closing together
    /// take the row locks in the same order (no deadlock) and no update is lost. Call once per closed job, with both ratings.
    /// </summary>
    public static async Task Apply(AppDbContext db, IEnumerable<Rating> bothRatings, CancellationToken ct)
    {
        foreach (var r in bothRatings.OrderBy(r => r.RateeId))
            await db.Database.ExecuteSqlInterpolatedAsync(
                $"UPDATE app.users SET rating_sum = rating_sum + {r.Stars}, rating_count = rating_count + 1 WHERE id = {r.RateeId}", ct);
    }
}
