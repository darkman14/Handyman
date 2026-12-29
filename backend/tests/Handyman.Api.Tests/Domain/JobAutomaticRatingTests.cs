using Handyman.Api.Domain;
using Handyman.Api.Domain.Entities;
using Shouldly;

namespace Handyman.Api.Tests.Domain;

public class JobAutomaticRatingTests
{
    private static readonly DateTimeOffset Finished = new(2026, 11, 12, 10, 0, 0, TimeSpan.Zero);
    private static readonly DateTimeOffset Due = Finished + Job.AutoRatingAfter;

    private static (Job job, Bid bid) Done()
    {
        var job = new Job { Id = Guid.NewGuid(), ClientId = Guid.NewGuid(), Title = "Leaking tap" };
        var bid = new Bid { Id = Guid.NewGuid(), JobId = job.Id, WorkerId = Guid.NewGuid() };
        job.Hire(bid, [bid]);
        job.Finish(Finished);
        return (job, bid);
    }

    [Fact]
    public void Overdue_exactly_at_14_days_but_not_one_second_before()
    {
        var (job, _) = Done();
        job.IsRatingOverdue(Due).ShouldBeTrue();
        job.IsRatingOverdue(Due.AddSeconds(-1)).ShouldBeFalse();
    }

    [Fact]
    public void Neither_rated_creates_both_automatic_ratings_and_closes()
    {
        var (job, bid) = Done();
        var created = job.AddAutomaticRatings(Due, bid, []);

        created.Count.ShouldBe(2);
        created.ShouldAllBe(r => r.Stars == 5 && r.IsAutomatic && r.Comment == Job.AutomaticComment);
        created.Select(r => r.RaterId).ShouldBe([job.ClientId, bid.WorkerId], ignoreOrder: true);
        job.Status.ShouldBe(JobStatus.Closed);
        job.ClosedAt.ShouldBe(Due);
    }

    [Fact]
    public void One_rated_creates_only_the_missing_one()
    {
        var (job, bid) = Done();
        var mine = job.AddRating(job.ClientId, 2, "meh", Finished.AddDays(1), bid, []);
        var created = job.AddAutomaticRatings(Due, bid, [mine]);

        created.Single().RaterId.ShouldBe(bid.WorkerId);
        created.Single().RateeId.ShouldBe(job.ClientId);
        mine.IsAutomatic.ShouldBeFalse();
        job.Status.ShouldBe(JobStatus.Closed);
    }

    [Fact]
    public void Not_due_or_not_done_changes_nothing()
    {
        var (job, bid) = Done();
        Should.Throw<DomainException>(() => job.AddAutomaticRatings(Due.AddSeconds(-1), bid, [])).Code.ShouldBe("rating_not_due");
        job.Status.ShouldBe(JobStatus.Done);
        job.ClosedAt.ShouldBeNull();

        var assigned = new Job { Id = Guid.NewGuid(), ClientId = Guid.NewGuid() };
        var b = new Bid { Id = Guid.NewGuid(), JobId = assigned.Id, WorkerId = Guid.NewGuid() };
        assigned.Hire(b, [b]);
        Should.Throw<DomainException>(() => assigned.AddAutomaticRatings(Due, b, [])).Code.ShouldBe("job_not_done");
    }

    [Fact]
    public void A_person_typing_the_automatic_comment_is_not_flagged()
    {
        var (job, bid) = Done();
        var typed = job.AddRating(job.ClientId, 5, Job.AutomaticComment, Finished.AddDays(1), bid, []);
        typed.IsAutomatic.ShouldBeFalse();
    }

    [Fact]
    public void Rating_due_at_only_while_done()
    {
        Job.RatingDueAt(JobStatus.Done, Finished).ShouldBe(Due);
        Job.RatingDueAt(JobStatus.Closed, Finished).ShouldBeNull();
        Job.RatingDueAt(JobStatus.Assigned, null).ShouldBeNull();
    }
}
