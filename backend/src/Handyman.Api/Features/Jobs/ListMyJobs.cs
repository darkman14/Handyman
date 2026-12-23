using Handyman.Api.Auth;
using Handyman.Api.Cqrs;
using Handyman.Api.Data;
using Handyman.Api.Infrastructure;
using Microsoft.EntityFrameworkCore;

namespace Handyman.Api.Features.Jobs;

/// <summary>
/// One page of the caller's own jobs, newest first (created time descending, then id). NextCursor is null on the last page.
/// Cursor is opaque; pass it back unchanged. Page size is 20. Invalid cursor: 400 validation_failed naming cursor.
/// </summary>
public sealed record MyJobsPageResponse(IReadOnlyList<ClientJobResponse> Items, string? NextCursor);

public sealed record ListMyJobsQuery(Guid ClientId, string? Cursor) : IQuery<MyJobsPageResponse>;

public sealed class ListMyJobsHandler : IQueryHandler<ListMyJobsQuery, MyJobsPageResponse>
{
    public const int PageSize = 20;
    private const int MaxCursorLength = 100;

    private readonly ReadDbContext _db;

    public ListMyJobsHandler(ReadDbContext db) => _db = db;

    public async Task<MyJobsPageResponse> Handle(ListMyJobsQuery query, CancellationToken ct)
    {
        await ClientCaller.Require(_db.Users, query.ClientId, ct);
        var after = DecodeCursor(query.Cursor, "j");

        var jobs = _db.Jobs.Where(j => j.ClientId == query.ClientId);
        if (after is { } c)
            jobs = jobs.Where(j => j.CreatedAt < c.CreatedAt || (j.CreatedAt == c.CreatedAt && j.Id.CompareTo(c.Id) < 0));

        // One more than a page tells whether there is a next page.
        var ordered = jobs.OrderByDescending(j => j.CreatedAt).ThenByDescending(j => j.Id).Take(PageSize + 1);
        var items = await ClientJobProjection.Load(_db, ordered, storage: null, log: null, ct);

        if (items.Count <= PageSize) return new MyJobsPageResponse(items, null);
        items.RemoveAt(PageSize);
        var last = items[^1];
        return new MyJobsPageResponse(items, EncodeCursor("j", last.CreatedAt, last.Id));
    }

    /// <summary>"{list tag}_{created ticks}_{id}" as base64url; the tag ties a cursor to its list (j My requests, o Open jobs, b My bids). Decoding is strict: only what <see cref="EncodeCursor"/> writes is accepted.</summary>
    internal static string EncodeCursor(string list, DateTimeOffset createdAt, Guid id) =>
        Convert.ToBase64String(System.Text.Encoding.ASCII.GetBytes($"{list}_{createdAt.UtcTicks}_{id:N}"))
            .TrimEnd('=').Replace('+', '-').Replace('/', '_');

    internal static (DateTimeOffset CreatedAt, Guid Id)? DecodeCursor(string? cursor, string list)
    {
        if (string.IsNullOrEmpty(cursor)) return null;
        var invalid = new InvalidParameterException("cursor", "The cursor is not valid. Start again from the first page.");
        if (cursor.Length > MaxCursorLength) throw invalid;

        try
        {
            var padded = cursor.Replace('-', '+').Replace('_', '/');
            padded = padded.PadRight(padded.Length + (4 - padded.Length % 4) % 4, '=');
            var text = System.Text.Encoding.ASCII.GetString(Convert.FromBase64String(padded));
            var parts = text.Split('_');
            if (parts.Length == 3 && parts[0] == list
                && long.TryParse(parts[1], System.Globalization.NumberStyles.None, System.Globalization.CultureInfo.InvariantCulture, out var ticks)
                && ticks >= DateTime.MinValue.Ticks && ticks <= DateTime.MaxValue.Ticks
                && Guid.TryParseExact(parts[2], "N", out var id))
            {
                var createdAt = new DateTimeOffset(ticks, TimeSpan.Zero);
                if (EncodeCursor(list, createdAt, id) == cursor) return (createdAt, id); // canonical spelling only
            }
        }
        catch (FormatException) { }
        throw invalid;
    }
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
