using Handyman.Api.Data;
using Handyman.Api.Domain.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace Handyman.Api.Features.Jobs;

/// <summary>Settings under "AutoRating" (US-0095).</summary>
public sealed class AutoRatingOptions
{
    public const string Section = "AutoRating";
    /// <summary>False switches the background run off (tests invoke the runner themselves).</summary>
    public bool Enabled { get; set; } = true;
    public TimeSpan Interval { get; set; } = TimeSpan.FromHours(1);
    /// <summary>The first run after start, so the API catches up after downtime.</summary>
    public TimeSpan StartupDelay { get; set; } = TimeSpan.FromSeconds(30);
    public int BatchSize { get; set; } = 100;
}

/// <summary>
/// One pass of the automatic rating: closes every Done job whose 14 days are over, giving the missing ratings automatically.
/// Safe to repeat and to run in several API instances: each job gets its own transaction and takes the per-job lock first,
/// then re-checks the job, so a person's own rating or another instance that got there first is simply seen as done.
/// </summary>
public sealed class AutoRatingRunner(IServiceScopeFactory scopes, TimeProvider clock, IOptions<AutoRatingOptions> options, ILogger<AutoRatingRunner> log)
{
    /// <summary>Returns how many jobs this pass closed.</summary>
    public async Task<int> RunOnce(CancellationToken ct = default)
    {
        var batchSize = Math.Max(1, options.Value.BatchSize);
        var failed = new HashSet<Guid>();   // retried on the next run, not again in this one (no endless loop)
        var closed = 0;
        while (true)
        {
            var batch = await OverdueJobs(batchSize, failed, ct);
            if (batch.Count == 0) return closed;
            foreach (var jobId in batch)
            {
                try
                {
                    if (await CloseOne(jobId, ct)) closed++;
                    else failed.Add(jobId); // nothing to do under the lock (changed meanwhile); do not pick it up again in this run
                }
                catch (OperationCanceledException) when (ct.IsCancellationRequested) { throw; }
                catch (Exception error)
                {
                    failed.Add(jobId);
                    log.LogError(error, "Automatic rating failed for job {JobId}; it is tried again on the next run", jobId);
                }
            }
        }
    }

    private async Task<List<Guid>> OverdueJobs(int batchSize, HashSet<Guid> skip, CancellationToken ct)
    {
        using var scope = scopes.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var dueBefore = clock.GetUtcNow() - Job.AutoRatingAfter;
        var skipped = skip.ToArray();
        return await db.Jobs.AsNoTracking()
            .Where(j => j.Status == JobStatus.Done && j.FinishedAt <= dueBefore && !skipped.Contains(j.Id))
            .OrderBy(j => j.FinishedAt).ThenBy(j => j.Id)
            .Select(j => j.Id).Take(batchSize).ToListAsync(ct);
    }

    /// <summary>True when this call closed the job; false when it was not Done and overdue any more under the lock.</summary>
    private async Task<bool> CloseOne(Guid jobId, CancellationToken ct)
    {
        using var scope = scopes.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        await using var tx = await db.Database.BeginTransactionAsync(ct);

        await JobLock.Take(db, jobId, ct);
        var now = clock.GetUtcNow();
        var job = await db.Jobs.FirstOrDefaultAsync(j => j.Id == jobId, ct);
        if (job is null || !job.IsRatingOverdue(now)) return false;

        var bid = job.AcceptedBidId is { } bidId ? await db.Bids.FirstOrDefaultAsync(b => b.Id == bidId, ct) : null;
        if (bid is null) throw new InvalidOperationException("A Done job has no accepted bid.");
        var existing = await db.Ratings.Where(r => r.JobId == jobId).ToListAsync(ct);

        var created = job.AddAutomaticRatings(now, bid, existing);
        db.Ratings.AddRange(created);
        await db.SaveChangesAsync(ct);
        await RatingAverages.Apply(db, existing.Concat(created), ct);
        await tx.CommitAsync(ct);
        log.LogInformation("Job {JobId} closed with {Count} automatic rating(s)", jobId, created.Count);
        return true;
    }
}

/// <summary>Runs <see cref="AutoRatingRunner"/> shortly after start and then every interval (default hourly).</summary>
public sealed class AutoRatingService(AutoRatingRunner runner, IOptions<AutoRatingOptions> options, ILogger<AutoRatingService> log) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        var o = options.Value;
        if (!o.Enabled) return;
        try
        {
            await Task.Delay(o.StartupDelay, stoppingToken);
            using var timer = new PeriodicTimer(o.Interval <= TimeSpan.Zero ? TimeSpan.FromHours(1) : o.Interval);
            do
            {
                try { await runner.RunOnce(stoppingToken); }
                catch (Exception error) when (!stoppingToken.IsCancellationRequested)
                {
                    log.LogError(error, "Automatic rating run failed; trying again at the next run");
                }
            }
            while (await timer.WaitForNextTickAsync(stoppingToken));
        }
        catch (OperationCanceledException) { /* shutting down */ }
    }
}
