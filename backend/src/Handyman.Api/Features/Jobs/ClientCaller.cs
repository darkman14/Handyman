using Handyman.Api.Domain;
using Handyman.Api.Domain.Entities;
using Microsoft.EntityFrameworkCore;

namespace Handyman.Api.Features.Jobs;

/// <summary>
/// The caller checks of every client-only endpoint, after the token (401) and the block check (403 user_blocked, middleware):
/// no profile is 404 profile_missing, a worker or admin is 403 not_allowed. Takes a plain queryable so it works with either context.
/// </summary>
public static class ClientCaller
{
    public static async Task Require(IQueryable<User> users, Guid userId, CancellationToken ct)
    {
        var role = await users.AsNoTracking().Where(u => u.Id == userId).Select(u => (UserRole?)u.Role).FirstOrDefaultAsync(ct)
            ?? throw new ProfileMissingException();
        if (role != UserRole.Client) throw ForbiddenException.NotAllowed();
    }
}
