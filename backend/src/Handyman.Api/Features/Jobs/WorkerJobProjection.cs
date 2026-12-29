using Handyman.Api.Domain.Entities;
using Handyman.Api.Features.Bids;
using Handyman.Api.Features.Me;
using Handyman.Api.Features.Trades;
using Handyman.Api.Infrastructure;
using Microsoft.EntityFrameworkCore;

namespace Handyman.Api.Features.Jobs;

/// <summary>
/// Builds <see cref="WorkerJobResponse"/> for one job and one worker. The caller has already decided the worker may see the job.
/// Takes plain queryables so a command can build its answer on its own context (inside its transaction).
/// </summary>
public static class WorkerJobProjection
{
    public static async Task<WorkerJobResponse> Build(Job job, Bid? bid, IQueryable<Trade> trades, IQueryable<Area> areas,
        IQueryable<JobPhoto> photoSet, IQueryable<Job> jobs, IQueryable<User> users, IQueryable<Rating> ratings, IBlobStorage storage, ILogger log, CancellationToken ct)
    {
        var trade = await trades.Where(t => t.Id == job.TradeId).Select(t => new TradeResponse(t.Id, t.Name)).FirstAsync(ct);
        var area = await areas.Where(a => a.Id == job.AreaId)
            .Join(areas, a => a.ParentId, p => p.Id, (a, p) => new MeAreaResponse(a.Id, a.Name, p.Id, p.Name)).FirstAsync(ct);
        var photoRows = await photoSet.Where(p => p.JobId == job.Id).OrderBy(p => p.Id).ToListAsync(ct);
        var photos = await JobPhotoRules.SignAll(storage, photoRows, job.Id, log, ct);
        var myBid = bid is null ? null : (await BidProjection.Build([bid], jobs, trades, areas, ct))[0];

        var response = new WorkerJobResponse(job.Id, job.Number, job.Title, job.Description, trade, area, job.Street,
            job.Status.ToString().ToLowerInvariant(), job.CreatedAt, photoRows.Count, photos, myBid);

        var hired = bid is not null && job.AcceptedBidId == bid.Id && bid.Status == BidStatus.Accepted;
        if (!hired) return response;

        // Who cancelled: only the hired worker is told.
        response = response with { CancelledBy = job.Status == JobStatus.Cancelled ? job.CancelledBy : null };

        // Ratings and the client's first name: only the hired worker, only once the work is Done or Closed.
        if (job.Status is JobStatus.Done or JobStatus.Closed)
        {
            var jobRatings = await ratings.Where(r => r.JobId == job.Id).ToListAsync(ct);
            var (mine, other) = RatingViews.For(bid!.WorkerId, job.Status, jobRatings);
            var firstName = await users.Where(u => u.Id == job.ClientId).Select(u => u.Name).FirstAsync(ct);
            response = response with { MyRating = mine, OtherRating = other, RatingDueAt = Job.RatingDueAt(job.Status, job.FinishedAt), ClientFirstName = FirstWord(firstName) };
        }

        // Full address and the client's contact: only the hired worker, only while Assigned or Done (E06 Q2, Q3).
        if (job.Status is not (JobStatus.Assigned or JobStatus.Done)) return response;

        var client = await users.Where(u => u.Id == job.ClientId).Select(u => new JobClientResponse(u.Name, u.Phone)).FirstAsync(ct);
        return response with
        {
            HouseNumber = job.HouseNumber,
            Entrance = Filled(job.Entrance),
            Floor = Filled(job.Floor),
            Apartment = Filled(job.Apartment),
            AddressNote = Filled(job.AddressNote),
            Client = client,
        };
    }

    private static string FirstWord(string name) => name.Split(' ', StringSplitOptions.RemoveEmptyEntries).FirstOrDefault() ?? name;

    private static string? Filled(string? value) => string.IsNullOrWhiteSpace(value) ? null : value;
}
