using Handyman.Api.Auth;
using Handyman.Api.Cqrs;
using Handyman.Api.Data;
using Handyman.Api.Infrastructure;

namespace Handyman.Api.Features.Me;

/// <summary>Trades are ordered like GET /api/trades; areas by municipality name then neighborhood name (Serbian Latin).</summary>
public sealed record GetMeQuery(Guid UserId) : IQuery<MeResponse>;

public sealed class GetMeHandler : IQueryHandler<GetMeQuery, MeResponse>
{
    private readonly ReadDbContext _db;

    public GetMeHandler(ReadDbContext db) => _db = db;

    // TODO(build mode): project the caller's user, worker profile, trades and areas. No profile: ProfileMissing.
    public Task<MeResponse> Handle(GetMeQuery query, CancellationToken ct) => throw new NotImplementedException();
}

public static class GetMe
{
    public static void Map(RouteGroupBuilder api) =>
        api.MapGet("/me", async (System.Security.Claims.ClaimsPrincipal user, IQueryHandler<GetMeQuery, MeResponse> handler, CancellationToken ct) =>
                Results.Ok(await handler.Handle(new GetMeQuery(user.Id()), ct)))
            .WithName("GetMe")
            .Produces<MeResponse>(StatusCodes.Status200OK)
            .ProducesProblem(StatusCodes.Status401Unauthorized) // unauthorized
            .ProducesProblem(StatusCodes.Status403Forbidden)    // user_blocked
            .ProducesProblem(StatusCodes.Status404NotFound);    // profile_missing
}
