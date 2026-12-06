using System.Globalization;
using System.Text;
using Handyman.Api.Auth;
using Handyman.Api.Cqrs;
using Handyman.Api.Data;
using Handyman.Api.Domain;
using Handyman.Api.Domain.Entities;
using Handyman.Api.Infrastructure;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace Handyman.Api.Features.Me;

/// <summary>
/// Body of PUT /api/me. Create (no profile yet): Role is required, "client" or "worker".
/// Update: Role is optional but must equal the stored role. Name is required, trimmed, 2 to 60 characters.
/// Worker only: Bio (optional, max 500), TradeIds (at least one known trade), AreaIds (at least one neighborhood).
/// Clients must send no TradeIds, AreaIds or Bio. Unknown properties (phone, id, approved) are ignored.
/// A worker update replaces trades and areas with exactly the sent sets; omitted TradeIds/AreaIds on an update
/// mean "unchanged" so a name/bio edit never touches them. Invalid body: 400 validation_failed naming
/// role, name, bio, tradeIds or areaIds.
/// </summary>
public sealed record SaveMeRequest(string? Role = null, string? Name = null, string? Bio = null, int[]? TradeIds = null, int[]? AreaIds = null);

/// <summary>Phone comes from the sign-in token (never the body); it is only needed when the profile is created.</summary>
public sealed record SaveMeCommand(Guid UserId, SaveMeRequest Request, string? Phone = null) : ICommand<MeResponse>;

public sealed class SaveMeHandler : ICommandHandler<SaveMeCommand, MeResponse>
{
    private const int NameMin = 2, NameMax = 60, BioMax = 500, MaxIds = 500;

    private readonly AppDbContext _db;

    public SaveMeHandler(AppDbContext db) => _db = db;

    public async Task<MeResponse> Handle(SaveMeCommand command, CancellationToken ct)
    {
        var request = command.Request;

        // One save per user at a time (released at commit): a double submit or two first calls queue up here, the
        // second one then finds the committed profile and takes the update path, so there is exactly one profile.
        await _db.Database.ExecuteSqlInterpolatedAsync(
            $"SELECT pg_advisory_xact_lock(hashtextextended({command.UserId.ToString()}, 0))", ct);

        var user = await _db.Users.FirstOrDefaultAsync(u => u.Id == command.UserId, ct);
        var errors = new Dictionary<string, string>();

        var role = ResolveRole(request.Role, user, errors);
        var name = ValidName(request.Name, errors);
        var bio = request.Bio?.Trim();
        var tradeIds = request.TradeIds?.Distinct().ToArray();
        var areaIds = request.AreaIds?.Distinct().ToArray();
        var creating = user is null;

        if (role == UserRole.Worker)
        {
            if (bio is not null && CountCharacters(bio) > BioMax)
                errors["bio"] = $"Bio can be at most {BioMax} characters.";
            else if (bio is not null && HasForbiddenBioControl(bio))
                errors["bio"] = "Bio cannot contain control characters.";
            await CheckTrades(tradeIds, creating, errors, ct);
            await CheckAreas(areaIds, creating, errors, ct);
        }
        else if (role is not null)
        {
            if (request.Bio is not null) errors["bio"] = "Only workers have a bio.";
            if (request.TradeIds is not null) errors["tradeIds"] = "Only workers have trades.";
            if (request.AreaIds is not null) errors["areaIds"] = "Only workers have covered areas.";
        }

        if (errors.Count > 0)
            throw InvalidParameterException.ForFields(errors);

        if (user is null)
            Create(command, role!.Value, name!, bio, tradeIds, areaIds);
        else
            await Update(user, name!, bio, tradeIds, areaIds, ct);

        try
        {
            await _db.SaveChangesAsync(ct);
        }
        catch (DbUpdateException e) when (e.InnerException is PostgresException { SqlState: PostgresErrorCodes.UniqueViolation })
        {
            // The id cannot collide (saves of one user are serialized above), so the phone belongs to another account.
            throw new DomainException("phone_in_use", "This phone number already belongs to another profile.");
        }

        return await MeProjection.Load(_db.Users, _db.WorkerProfiles, _db.WorkerTrades, _db.Trades, _db.WorkerAreas, _db.Areas,
            command.UserId, ct);
    }

    private void Create(SaveMeCommand command, UserRole role, string name, string? bio, int[]? tradeIds, int[]? areaIds)
    {
        var phone = NormalizePhone(command.Phone)
            ?? throw new UnauthorizedAccessException("Token has no phone claim.");
        _db.Users.Add(User.Register(command.UserId, phone, role, name));
        if (role != UserRole.Worker) return;

        _db.WorkerProfiles.Add(WorkerProfile.Create(command.UserId, bio ?? ""));
        _db.WorkerTrades.AddRange(tradeIds!.Select(id => new WorkerTrade { WorkerId = command.UserId, TradeId = id }));
        _db.WorkerAreas.AddRange(areaIds!.Select(id => new WorkerArea { WorkerId = command.UserId, AreaId = id }));
    }

    private async Task Update(User user, string name, string? bio, int[]? tradeIds, int[]? areaIds, CancellationToken ct)
    {
        user.Rename(name);
        if (user.Role != UserRole.Worker) return;

        var profile = await _db.WorkerProfiles.FirstOrDefaultAsync(p => p.UserId == user.Id, ct);
        if (profile is null)
        {
            profile = WorkerProfile.Create(user.Id, "");
            _db.WorkerProfiles.Add(profile);
        }
        if (bio is not null) profile.ChangeBio(bio);

        var changed = false;
        if (tradeIds is not null)
        {
            var stored = await _db.WorkerTrades.Where(w => w.WorkerId == user.Id).ToListAsync(ct);
            var remove = stored.Where(w => !tradeIds.Contains(w.TradeId)).ToList();
            var add = tradeIds.Except(stored.Select(w => w.TradeId)).ToList();
            _db.WorkerTrades.RemoveRange(remove);
            _db.WorkerTrades.AddRange(add.Select(id => new WorkerTrade { WorkerId = user.Id, TradeId = id }));
            changed |= remove.Count > 0 || add.Count > 0;
        }
        if (areaIds is not null)
        {
            var stored = await _db.WorkerAreas.Where(w => w.WorkerId == user.Id).ToListAsync(ct);
            var remove = stored.Where(w => !areaIds.Contains(w.AreaId)).ToList();
            var add = areaIds.Except(stored.Select(w => w.AreaId)).ToList();
            _db.WorkerAreas.RemoveRange(remove);
            _db.WorkerAreas.AddRange(add.Select(id => new WorkerArea { WorkerId = user.Id, AreaId = id }));
            changed |= remove.Count > 0 || add.Count > 0;
        }
        if (changed) profile.SendBackToPending();
    }

    /// <summary>The role the profile has or will have; null (with an error) when the request names an unusable one.</summary>
    private static UserRole? ResolveRole(string? requested, User? stored, Dictionary<string, string> errors)
    {
        UserRole? parsed = requested?.Trim().ToLowerInvariant() switch
        {
            "client" => UserRole.Client,
            "worker" => UserRole.Worker,
            "admin" => UserRole.Admin,
            _ => null,
        };

        if (stored is null)
        {
            if (parsed is UserRole.Client or UserRole.Worker) return parsed;
            errors["role"] = "Role must be client or worker.";
            return null;
        }

        if (requested is not null && parsed != stored.Role)
        {
            errors["role"] = "The role of an existing profile cannot be changed.";
            return null;
        }
        return stored.Role;
    }

    private static string? ValidName(string? raw, Dictionary<string, string> errors)
    {
        var name = raw?.Trim() ?? "";
        var length = CountCharacters(name);
        // Not only letters (Ana-Marija, O'Neil), but at least one letter: a name of only emoji or digits is refused.
        // Control characters (NUL, line breaks, tabs) and invisible format characters (zero-width space, BOM) are refused.
        if (length < NameMin || length > NameMax || !name.EnumerateRunes().Any(Rune.IsLetter)
            || name.EnumerateRunes().Any(r => IsControl(r) || Rune.GetUnicodeCategory(r) == UnicodeCategory.Format))
        {
            errors["name"] = $"Name must have {NameMin} to {NameMax} characters, including a letter.";
            return null;
        }
        return name;
    }

    private async Task CheckTrades(int[]? ids, bool required, Dictionary<string, string> errors, CancellationToken ct)
    {
        if (ids is null)
        {
            if (required) errors["tradeIds"] = "Pick at least one trade.";
            return;
        }
        if (ids.Length is 0 or > MaxIds)
        {
            errors["tradeIds"] = "Pick at least one trade.";
            return;
        }
        var known = await _db.Trades.Where(t => ids.Contains(t.Id)).CountAsync(ct);
        if (known != ids.Length) errors["tradeIds"] = "One or more trades are not known.";
    }

    private async Task CheckAreas(int[]? ids, bool required, Dictionary<string, string> errors, CancellationToken ct)
    {
        if (ids is null)
        {
            if (required) errors["areaIds"] = "Pick at least one neighborhood.";
            return;
        }
        if (ids.Length is 0 or > MaxIds)
        {
            errors["areaIds"] = "Pick at least one neighborhood.";
            return;
        }
        var neighborhoods = await _db.Areas.Where(a => ids.Contains(a.Id) && a.Kind == AreaKind.Neighborhood).CountAsync(ct);
        if (neighborhoods != ids.Length) errors["areaIds"] = "Only known neighborhoods can be covered, not municipalities or cities.";
    }

    private static bool IsControl(Rune r) => Rune.IsControl(r);

    /// <summary>A bio may hold ordinary line breaks and tabs, but no other control character (NUL breaks Postgres text).</summary>
    private static bool HasForbiddenBioControl(string bio) =>
        bio.EnumerateRunes().Any(r => Rune.IsControl(r) && r.Value is not ('\n' or '\r' or '\t'));

    private static int CountCharacters(string value) => value.EnumerateRunes().Count();

    /// <summary>Supabase puts the phone in the token as digits ("381600000301"); the table stores "+381600000301".</summary>
    private static string? NormalizePhone(string? phone)
    {
        var digits = new string((phone ?? "").Where(char.IsAsciiDigit).ToArray());
        return digits.Length == 0 ? null : "+" + digits;
    }
}

public static class SaveMe
{
    public static void Map(RouteGroupBuilder api) =>
        api.MapPut("/me", async (SaveMeRequest request, System.Security.Claims.ClaimsPrincipal user, ICommandHandler<SaveMeCommand, MeResponse> handler, CancellationToken ct) =>
                Results.Ok(await handler.Handle(new SaveMeCommand(user.Id(), request, user.FindFirst("phone")?.Value), ct)))
            .WithName("SaveMe")
            .Produces<MeResponse>(StatusCodes.Status200OK)
            .ProducesProblem(StatusCodes.Status400BadRequest)   // validation_failed
            .ProducesProblem(StatusCodes.Status401Unauthorized) // unauthorized
            .ProducesProblem(StatusCodes.Status403Forbidden);   // user_blocked
}
