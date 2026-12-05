using Handyman.Api.Auth;
using Handyman.Api.Cqrs;
using Handyman.Api.Data;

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
public sealed record SaveMeRequest(string? Role, string? Name, string? Bio, int[]? TradeIds, int[]? AreaIds);

public sealed record SaveMeCommand(Guid UserId, SaveMeRequest Request) : ICommand<MeResponse>;

public sealed class SaveMeHandler : ICommandHandler<SaveMeCommand, MeResponse>
{
    private readonly AppDbContext _db;

    public SaveMeHandler(AppDbContext db) => _db = db;

    // TODO(build mode): validate, create or update user + worker profile through domain methods, clear approval
    // only when the trade or area set really changes, return the saved profile. Idempotent for double submits.
    public Task<MeResponse> Handle(SaveMeCommand command, CancellationToken ct) => throw new NotImplementedException();
}

public static class SaveMe
{
    public static void Map(RouteGroupBuilder api) =>
        api.MapPut("/me", async (SaveMeRequest request, System.Security.Claims.ClaimsPrincipal user, ICommandHandler<SaveMeCommand, MeResponse> handler, CancellationToken ct) =>
                Results.Ok(await handler.Handle(new SaveMeCommand(user.Id(), request), ct)))
            .WithName("SaveMe")
            .Produces<MeResponse>(StatusCodes.Status200OK)
            .ProducesProblem(StatusCodes.Status400BadRequest)   // validation_failed
            .ProducesProblem(StatusCodes.Status401Unauthorized) // unauthorized
            .ProducesProblem(StatusCodes.Status403Forbidden);   // user_blocked
}
