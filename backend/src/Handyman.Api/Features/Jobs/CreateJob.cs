using Handyman.Api.Auth;
using Handyman.Api.Cqrs;
using Handyman.Api.Data;
using Handyman.Api.Domain;
using Handyman.Api.Domain.Entities;
using Handyman.Api.Features.Me;
using Handyman.Api.Features.Trades;
using Handyman.Api.Infrastructure;
using Microsoft.EntityFrameworkCore;

namespace Handyman.Api.Features.Jobs;

/// <summary>
/// Body of POST /api/jobs. All text is trimmed first. Limits: title 3-100, description 10-2000, street 2-100,
/// house number 1-10, entrance/floor/apartment optional max 10, address note optional max 500. AreaId must be a
/// neighborhood, TradeId a known trade. StoreCode is optional, matched ignoring case and spaces, linked only to the
/// caller's first job; unknown or empty codes are ignored silently. Other properties (clientId, status, number, storeId,
/// homeAreaId) are ignored. Invalid body: 400 validation_failed naming tradeId, title, description, areaId, street,
/// houseNumber, entrance, floor, apartment, addressNote.
/// </summary>
public sealed record CreateJobRequest(
    int TradeId,
    string Title,
    string Description,
    int AreaId,
    string Street,
    string HouseNumber,
    string? Entrance = null,
    string? Floor = null,
    string? Apartment = null,
    string? AddressNote = null,
    string? StoreCode = null);

/// <summary>
/// Order of checks: 401, 403 user_blocked, 404 profile_missing, 403 not_allowed (not a client),
/// 409 rating_pending (before the body), then 400 validation_failed.
/// Side effect: sets the caller's home neighborhood to AreaId when still empty.
/// </summary>
public sealed record CreateJobCommand(Guid ClientId, LenientBody<CreateJobRequest> Body) : ICommand<ClientJobResponse>;

public sealed class CreateJobHandler : ICommandHandler<CreateJobCommand, ClientJobResponse>
{
    private const int MaxStoreCodeLength = 50;

    private readonly AppDbContext _db;

    public CreateJobHandler(AppDbContext db) => _db = db;

    public async Task<ClientJobResponse> Handle(CreateJobCommand command, CancellationToken ct)
    {
        var clientId = command.ClientId;
        await ClientCaller.Require(_db.Users, clientId, ct);

        // One post per client at a time (released at commit): the first-job and home-neighborhood rules see each other's result.
        await _db.Database.ExecuteSqlInterpolatedAsync(
            $"SELECT pg_advisory_xact_lock(hashtextextended({"post-job:" + clientId}, 0))", ct);

        // The rating gate comes before the body (decision Q7).
        var owesRating = await _db.Jobs.AnyAsync(j => j.ClientId == clientId && j.Status == JobStatus.Done
            && !_db.Ratings.Any(r => r.JobId == j.Id && r.RaterId == clientId), ct);
        if (owesRating)
            throw new DomainException("rating_pending", "Rate your finished job before posting a new request.");

        // A wrongly typed field is a 400 naming it, but only now: after the caller check and the rating gate.
        var request = command.Body.Read();
        var errors = new Dictionary<string, string>();
        var title = RequestText.Required(request.Title, "title", 3, 100, multiline: false, errors);
        var description = RequestText.Required(request.Description, "description", 10, 2000, multiline: true, errors);
        var street = RequestText.Required(request.Street, "street", 2, 100, multiline: false, errors);
        var houseNumber = RequestText.Required(request.HouseNumber, "houseNumber", 1, 10, multiline: false, errors);
        var entrance = RequestText.Optional(request.Entrance, "entrance", 10, multiline: false, errors);
        var floor = RequestText.Optional(request.Floor, "floor", 10, multiline: false, errors);
        var apartment = RequestText.Optional(request.Apartment, "apartment", 10, multiline: false, errors);
        var note = RequestText.Optional(request.AddressNote, "addressNote", 500, multiline: true, errors);

        var trade = await _db.Trades.Where(t => t.Id == request.TradeId).Select(t => new TradeResponse(t.Id, t.Name)).FirstOrDefaultAsync(ct);
        if (trade is null) errors["tradeId"] = "Pick a trade.";
        var area = await _db.Areas.Where(a => a.Id == request.AreaId && a.Kind == AreaKind.Neighborhood && a.ParentId != null)
            .Join(_db.Areas, a => a.ParentId, p => p.Id, (a, p) => new MeAreaResponse(a.Id, a.Name, p.Id, p.Name))
            .FirstOrDefaultAsync(ct);
        if (area is null) errors["areaId"] = "Pick a neighborhood, not a municipality or city.";

        if (errors.Count > 0) throw InvalidParameterException.ForFields(errors);

        // The store code counts only on the client's first job, whatever the status of other jobs.
        var isFirstJob = !await _db.Jobs.AnyAsync(j => j.ClientId == clientId, ct);
        var storeId = isFirstJob ? await FindStoreId(request.StoreCode, ct) : null;

        var job = Job.Post(clientId, trade!.Id, title!, description!, area!.Id, street!, houseNumber!, entrance, floor, apartment, note,
            storeId, DateTimeOffset.UtcNow);
        _db.Jobs.Add(job);

        var client = await _db.Users.FirstAsync(u => u.Id == clientId, ct);
        client.SetHomeAreaIfEmpty(area.Id);

        await _db.SaveChangesAsync(ct);

        return new ClientJobResponse(job.Id, job.Number, job.Title, job.Description, trade, area, job.Street, job.HouseNumber,
            job.Entrance, job.Floor, job.Apartment, job.AddressNote, "open", job.CreatedAt, 0, [], 0, []);
    }

    /// <summary>Unknown, empty, over-long or odd codes are ignored: the caller can't tell whether a code exists.</summary>
    private async Task<int?> FindStoreId(string? rawCode, CancellationToken ct)
    {
        var code = rawCode?.Trim();
        if (string.IsNullOrEmpty(code) || code.Length > MaxStoreCodeLength || code.Any(char.IsControl)) return null;
        var upper = code.ToUpperInvariant();
        return await _db.Stores.Where(s => s.ReferralCode.ToUpper() == upper).Select(s => (int?)s.Id).FirstOrDefaultAsync(ct);
    }
}

/// <summary>Trimming and checking of free text fields for the request body.</summary>
internal static class RequestText
{
    public static string? Required(string? raw, string field, int min, int max, bool multiline, Dictionary<string, string> errors)
    {
        var value = (raw ?? "").Trim();
        var length = Length(value);
        if (length < min || length > max || !IsClean(value, multiline))
        {
            errors[field] = $"Enter {min} to {max} characters, without control or invisible characters.";
            return null;
        }
        return value;
    }

    /// <summary>Empty or only spaces is null.</summary>
    public static string? Optional(string? raw, string field, int max, bool multiline, Dictionary<string, string> errors)
    {
        var value = (raw ?? "").Trim();
        if (value.Length == 0) return null;
        if (Length(value) > max || !IsClean(value, multiline))
        {
            errors[field] = $"Enter at most {max} characters, without control or invisible characters.";
            return null;
        }
        return value;
    }

    /// <summary>Letters and marks that draw nothing: combining grapheme joiner, Hangul fillers, Khmer inherent vowels, Mongolian
    /// variation selectors, braille blank, halfwidth Hangul filler. Refused like the other invisible characters.</summary>
    private static readonly HashSet<int> Invisible =
        [0x034F, 0x115F, 0x1160, 0x17B4, 0x17B5, 0x180B, 0x180C, 0x180D, 0x180E, 0x180F, 0x2800, 0x3164, 0xFFA0];

    private static int Length(string value) => value.EnumerateRunes().Count();

    /// <summary>No control characters (line breaks and tabs only in multi-line fields), no invisible format characters (zero-width space, BOM), no broken surrogates.</summary>
    private static bool IsClean(string value, bool multiline)
    {
        for (var i = 0; i < value.Length;)
        {
            if (System.Text.Rune.DecodeFromUtf16(value.AsSpan(i), out var rune, out var consumed) != System.Buffers.OperationStatus.Done)
                return false;
            i += consumed;
            if (System.Text.Rune.IsControl(rune) && !(multiline && rune.Value is '\n' or '\r' or '\t')) return false;
            if (Invisible.Contains(rune.Value)) return false;
            if (System.Text.Rune.GetUnicodeCategory(rune) is System.Globalization.UnicodeCategory.Format
                or System.Globalization.UnicodeCategory.LineSeparator
                or System.Globalization.UnicodeCategory.ParagraphSeparator) return false;
        }
        return true;
    }
}

public static class CreateJob
{
    public static void Map(RouteGroupBuilder api) =>
        api.MapPost("/jobs", async (LenientBody<CreateJobRequest> body, System.Security.Claims.ClaimsPrincipal user, ICommandHandler<CreateJobCommand, ClientJobResponse> handler, CancellationToken ct) =>
                Results.Created("/api/jobs/mine", await handler.Handle(new CreateJobCommand(user.Id(), body), ct)))
            .WithName("CreateJob")
            .Accepts<CreateJobRequest>("application/json")
            .Produces<ClientJobResponse>(StatusCodes.Status201Created)
            .ProducesProblem(StatusCodes.Status400BadRequest)   // validation_failed
            .ProducesProblem(StatusCodes.Status401Unauthorized) // unauthorized
            .ProducesProblem(StatusCodes.Status403Forbidden)    // user_blocked, not_allowed
            .ProducesProblem(StatusCodes.Status404NotFound)     // profile_missing
            .ProducesProblem(StatusCodes.Status409Conflict);    // rating_pending
}
