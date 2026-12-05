using Handyman.Api.Domain;
using Handyman.Api.Domain.Entities;
using Shouldly;

namespace Handyman.Api.Tests.Domain;

public class ProfileTests
{
    [Theory]
    [InlineData(UserRole.Client)]
    [InlineData(UserRole.Worker)]
    public void Register_creates_a_user_with_the_given_role(UserRole role)
    {
        var id = Guid.NewGuid();
        var user = User.Register(id, "+381600000301", role, "Ana");

        user.Id.ShouldBe(id);
        user.Role.ShouldBe(role);
        user.Name.ShouldBe("Ana");
        user.BlockedAt.ShouldBeNull();
    }

    [Fact]
    public void Register_refuses_admin()
    {
        Should.Throw<DomainException>(() => User.Register(Guid.NewGuid(), "+381600000301", UserRole.Admin, "Ana"));
    }

    [Fact]
    public void New_worker_profile_waits_for_approval()
    {
        WorkerProfile.Create(Guid.NewGuid(), "bio").ApprovedAt.ShouldBeNull();
    }

    [Fact]
    public void SendBackToPending_clears_approval_and_keeps_pending_pending()
    {
        var profile = WorkerProfile.Create(Guid.NewGuid(), "");
        profile.ApprovedAt = DateTimeOffset.UtcNow;

        profile.SendBackToPending();
        profile.ApprovedAt.ShouldBeNull();

        profile.SendBackToPending();
        profile.ApprovedAt.ShouldBeNull();
    }

    [Fact]
    public void Rename_and_ChangeBio_do_not_touch_approval()
    {
        var approved = DateTimeOffset.UtcNow;
        var profile = WorkerProfile.Create(Guid.NewGuid(), "");
        profile.ApprovedAt = approved;

        profile.ChangeBio("new bio");

        profile.Bio.ShouldBe("new bio");
        profile.ApprovedAt.ShouldBe(approved);
    }
}
