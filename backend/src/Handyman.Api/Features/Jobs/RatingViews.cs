using Handyman.Api.Domain.Entities;

namespace Handyman.Api.Features.Jobs;

/// <summary>
/// What a party of a job may see of the ratings (US-0088, US-0090): their own rating once given; the other side's rating only
/// when both exist. Ratings are only ever read for a Done or Closed job.
/// </summary>
public static class RatingViews
{
    public static (RatingResponse? Mine, RatingResponse? Other) For(Guid callerId, JobStatus status, IEnumerable<Rating> jobRatings)
    {
        if (status is not (JobStatus.Done or JobStatus.Closed)) return (null, null);
        var ratings = jobRatings.ToList();
        var mine = ratings.FirstOrDefault(r => r.RaterId == callerId);
        if (mine is null) return (null, null);
        var other = ratings.FirstOrDefault(r => r.RaterId != callerId);
        return (Show(mine), other is null ? null : Show(other));
    }

    private static RatingResponse Show(Rating r) => new(r.Stars, r.Comment, r.IsAutomatic);
}
