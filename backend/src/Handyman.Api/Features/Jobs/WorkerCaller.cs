using Handyman.Api.Domain;
using Handyman.Api.Domain.Entities;
using Microsoft.EntityFrameworkCore;

namespace Handyman.Api.Features.Jobs;

/// <summary>
/// The caller checks of every worker-only endpoint, after the token (401) and the block check (403 user_blocked, middleware):
/// no profile is 404 profile_missing, a client or admin is 403 not_allowed. Approval is a separate step because
/// My bids and withdrawing do not need it.
/// </summary>
public static class WorkerCaller
{
    public static async Task Require(IQueryable<User> users, Guid userId, CancellationToken ct)
    {
        var role = await users.AsNoTracking().Where(u => u.Id == userId).Select(u => (UserRole?)u.Role).FirstOrDefaultAsync(ct)
            ?? throw new ProfileMissingException();
        if (role != UserRole.Worker) throw ForbiddenException.NotAllowed();
    }

    /// <summary>403 worker_not_approved while an admin has not approved the profile (or approved it again after a change).</summary>
    public static async Task RequireApproved(IQueryable<WorkerProfile> profiles, Guid userId, CancellationToken ct)
    {
        var approved = await profiles.AsNoTracking().AnyAsync(p => p.UserId == userId && p.ApprovedAt != null, ct);
        if (!approved)
            throw new ForbiddenException("worker_not_approved", "Your profile is waiting for approval. You'll see jobs once an admin approves it.");
    }
}
