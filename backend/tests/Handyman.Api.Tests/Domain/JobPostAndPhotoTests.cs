using Handyman.Api.Domain;
using Handyman.Api.Domain.Entities;
using Shouldly;

namespace Handyman.Api.Tests.Domain;

public class JobPostAndPhotoTests
{
    private static readonly DateTimeOffset Now = new(2026, 12, 16, 10, 0, 0, TimeSpan.Zero);

    private static Job NewJob(int? storeId = null) =>
        Job.Post(Guid.NewGuid(), 1, "Dishwasher does not drain", "It stops mid-cycle.", 10, "Njegoševa", "24", null, null, null, null, storeId, Now);

    [Fact]
    public void Post_creates_an_open_job_for_the_client_with_utc_created_time()
    {
        var clientId = Guid.NewGuid();
        var job = Job.Post(clientId, 3, "Title", "Description long enough", 10, "Street", "1", "B", "4", "15", "Note", 7, Now.ToOffset(TimeSpan.FromHours(2)));

        job.Status.ShouldBe(JobStatus.Open);
        job.ClientId.ShouldBe(clientId);
        job.StoreId.ShouldBe(7);
        job.Entrance.ShouldBe("B");
        job.CreatedAt.Offset.ShouldBe(TimeSpan.Zero);
        job.CreatedAt.ShouldBe(Now);
    }

    [Fact]
    public void A_new_job_accepts_photos_until_it_has_five()
    {
        var job = NewJob();

        for (var count = 0; count < Job.MaxPhotos; count++)
            job.AddPhoto($"jobs/{job.Id}/{count}.jpg", count).JobId.ShouldBe(job.Id);

        var error = Should.Throw<DomainException>(() => job.AddPhoto("jobs/x/6.jpg", Job.MaxPhotos));
        error.Code.ShouldBe("photo_limit_reached");
    }

    [Fact]
    public void Photo_ids_sort_in_creation_order()
    {
        var job = NewJob();
        var first = job.AddPhoto("a.jpg", 0);
        Thread.Sleep(2);
        var second = job.AddPhoto("b.jpg", 1);

        first.Id.CompareTo(second.Id).ShouldBeLessThan(0);
    }

    [Theory]
    [InlineData(JobStatus.Assigned)]
    [InlineData(JobStatus.Done)]
    [InlineData(JobStatus.Closed)]
    [InlineData(JobStatus.Cancelled)]
    public void Photos_cannot_be_added_unless_the_job_is_open(JobStatus status)
    {
        var job = NewJob();
        typeof(Job).GetProperty(nameof(Job.Status))!.SetValue(job, status);

        Should.Throw<DomainException>(() => job.AddPhoto("a.jpg", 0)).Code.ShouldBe("job_not_open");
    }

    [Fact]
    public void Post_truncates_the_created_time_to_microseconds()
    {
        var job = Job.Post(Guid.NewGuid(), 1, "Title", "Description long enough", 10, "Street", "1", null, null, null, null, null, new DateTimeOffset(2026, 12, 18, 10, 0, 0, TimeSpan.Zero).AddTicks(1234567));

        job.CreatedAt.Ticks.ShouldBe(new DateTimeOffset(2026, 12, 18, 10, 0, 0, TimeSpan.Zero).AddTicks(1234560).Ticks);
    }

    [Fact]
    public void Home_area_is_set_once_and_never_overwritten()
    {
        var user = User.Register(Guid.NewGuid(), "+381600000301", UserRole.Client, "Petar");

        user.SetHomeAreaIfEmpty(5).ShouldBeTrue();
        user.SetHomeAreaIfEmpty(9).ShouldBeFalse();

        user.HomeAreaId.ShouldBe(5);
    }
}
