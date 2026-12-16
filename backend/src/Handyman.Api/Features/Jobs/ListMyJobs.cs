using Handyman.Api.Auth;
using Handyman.Api.Cqrs;

namespace Handyman.Api.Features.Jobs;

/// <summary>
/// One page of the caller's own jobs, newest first (created time descending, then id). NextCursor is null on the last page.
/// Cursor is opaque; pass it back unchanged. Page size is 20. Invalid cursor: 400 validation_failed naming cursor.
/// </summary>
public sealed record MyJobsPageResponse(IReadOnlyList<ClientJobResponse> Items, string? NextCursor);

public sealed record ListMyJobsQuery(Guid ClientId, string? Cursor) : IQuery<MyJobsPageResponse>;

public sealed class ListMyJobsHandler : IQueryHandler<ListMyJobsQuery, MyJobsPageResponse>
{
    public Task<MyJobsPageResponse> Handle(ListMyJobsQuery query, CancellationToken ct) =>
        throw new NotImplementedException();
}

public static class ListMyJobs
{
    public static void Map(RouteGroupBuilder api) =>
        api.MapGet("/jobs/mine", async (string? cursor, System.Security.Claims.ClaimsPrincipal user, IQueryHandler<ListMyJobsQuery, MyJobsPageResponse> handler, CancellationToken ct) =>
                Results.Ok(await handler.Handle(new ListMyJobsQuery(user.Id(), cursor), ct)))
            .WithName("ListMyJobs")
            .Produces<MyJobsPageResponse>(StatusCodes.Status200OK)
            .ProducesProblem(StatusCodes.Status400BadRequest)   // validation_failed (cursor)
            .ProducesProblem(StatusCodes.Status401Unauthorized) // unauthorized
            .ProducesProblem(StatusCodes.Status403Forbidden)    // user_blocked, not_allowed
            .ProducesProblem(StatusCodes.Status404NotFound);    // profile_missing
}
