using Handyman.Api.Domain;
using Handyman.Api.Domain.Entities;
using Shouldly;

namespace Handyman.Api.Tests.Domain;

public class BidTests
{
    private static readonly DateTimeOffset Now = new(2026, 12, 21, 10, 0, 0, TimeSpan.Zero);

    private static Job OpenJob() => new() { Id = Guid.NewGuid() };

    private static Job JobIn(JobStatus status)
    {
        var job = OpenJob();
        typeof(Job).GetProperty(nameof(Job.Status))!.SetValue(job, status);
        return job;
    }

    private static Bid NewBid(Job job) =>
        Bid.Create(job, Guid.NewGuid(), Now.AddDays(1), Now.AddDays(1).AddHours(2), 1500, 2500, "Note", Now);

    [Fact]
    public void Create_makes_an_active_bid_in_utc()
    {
        var job = OpenJob();
        var worker = Guid.NewGuid();
        var start = new DateTimeOffset(2026, 12, 22, 10, 0, 0, TimeSpan.FromHours(1));

        var bid = Bid.Create(job, worker, start, start.AddHours(2), 0, 2500, null, Now);

        bid.Status.ShouldBe(BidStatus.Active);
        bid.JobId.ShouldBe(job.Id);
        bid.WorkerId.ShouldBe(worker);
        bid.ArrivalWindowStart.Offset.ShouldBe(TimeSpan.Zero);
        bid.ArrivalWindowStart.ShouldBe(start);
        bid.ArrivalWindowEnd.ShouldBe(start.AddHours(2));
        bid.DiagnosticFee.ShouldBe(0);
        bid.HourlyRate.ShouldBe(2500);
        bid.Note.ShouldBeNull();
        bid.CreatedAt.ShouldBe(Now);
        bid.Id.ShouldNotBe(Guid.Empty);
    }

    [Theory]
    [InlineData(JobStatus.Assigned)]
    [InlineData(JobStatus.Done)]
    [InlineData(JobStatus.Closed)]
    [InlineData(JobStatus.Cancelled)]
    public void Create_refuses_a_job_that_is_not_open(JobStatus status)
    {
        var ex = Should.Throw<DomainException>(() => NewBid(JobIn(status)));
        ex.Code.ShouldBe("job_not_open");
    }

    [Fact]
    public void Withdraw_moves_an_active_bid_on_an_open_job_to_withdrawn()
    {
        var bid = NewBid(OpenJob());
        bid.Withdraw(JobStatus.Open);
        bid.Status.ShouldBe(BidStatus.Withdrawn);
    }

    [Theory]
    [InlineData(JobStatus.Assigned)]
    [InlineData(JobStatus.Done)]
    [InlineData(JobStatus.Closed)]
    [InlineData(JobStatus.Cancelled)]
    public void Withdraw_checks_the_job_state_first(JobStatus status)
    {
        var bid = NewBid(OpenJob());
        Should.Throw<DomainException>(() => bid.Withdraw(status)).Code.ShouldBe("job_not_open");
        bid.Status.ShouldBe(BidStatus.Active);

        // Job state wins even when the bid is not active either.
        bid.Withdraw(JobStatus.Open);
        Should.Throw<DomainException>(() => bid.Withdraw(status)).Code.ShouldBe("job_not_open");
    }

    [Theory]
    [InlineData(BidStatus.Withdrawn)]
    [InlineData(BidStatus.Accepted)]
    [InlineData(BidStatus.Rejected)]
    public void Withdraw_refuses_a_bid_that_is_not_active(BidStatus status)
    {
        var bid = NewBid(OpenJob());
        typeof(Bid).GetProperty(nameof(Bid.Status))!.SetValue(bid, status);
        Should.Throw<DomainException>(() => bid.Withdraw(JobStatus.Open)).Code.ShouldBe("bid_not_active");
        bid.Status.ShouldBe(status);
    }
}
