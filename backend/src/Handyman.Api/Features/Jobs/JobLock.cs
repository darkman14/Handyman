using Handyman.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace Handyman.Api.Features.Jobs;

/// <summary>
/// The per-job lock that serializes every command that changes a job's bids or status (hire now; cancel in E07 must take it too).
/// Take it first, before any other lock (per-worker bid lock, per-bid withdraw lock), so two commands can never wait on each other.
/// It is a transaction lock: the command decorator's transaction releases it at commit or rollback. Under READ COMMITTED every
/// statement after the lock sees what the previous holder committed.
/// </summary>
public static class JobLock
{
    public static Task Take(AppDbContext db, Guid jobId, CancellationToken ct) =>
        db.Database.ExecuteSqlInterpolatedAsync($"SELECT pg_advisory_xact_lock(hashtextextended({"job:" + jobId}, 0))", ct);
}
