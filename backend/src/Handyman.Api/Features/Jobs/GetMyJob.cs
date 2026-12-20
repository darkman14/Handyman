using Handyman.Api.Auth;
using Handyman.Api.Cqrs;
using Handyman.Api.Data;
using Handyman.Api.Domain;
using Handyman.Api.Infrastructure;

namespace Handyman.Api.Features.Jobs;

/// <summary>
/// The caller's own job with full address, bids and signed photo URLs (so a request page loads from its URL).
/// Another client's job and a missing job both answer 404 job_not_found. Clients only (E06 adds the worker view later).
/// </summary>
public sealed record GetMyJobQuery(Guid ClientId, Guid JobId) : IQuery<ClientJobResponse>;

public sealed class GetMyJobHandler : IQueryHandler<GetMyJobQuery, ClientJobResponse>
{
    private readonly ReadDbContext _db;
    private readonly IBlobStorage _storage;
    private readonly ILogger<GetMyJobHandler> _log;

    public GetMyJobHandler(ReadDbContext db, IBlobStorage storage, ILogger<GetMyJobHandler> log)
    {
        _db = db;
        _storage = storage;
        _log = log;
    }

    public async Task<ClientJobResponse> Handle(GetMyJobQuery query, CancellationToken ct)
    {
        await ClientCaller.Require(_db.Users, query.ClientId, ct);
        var jobs = _db.Jobs.Where(j => j.Id == query.JobId && j.ClientId == query.ClientId);
        var found = await ClientJobProjection.Load(_db, jobs, _storage, _log, ct);
        return found.FirstOrDefault() ?? throw new NotFoundException("job");
    }
}

public static class GetMyJob
{
    public static void Map(RouteGroupBuilder api) =>
        api.MapGet("/jobs/{id:guid}", async (Guid id, System.Security.Claims.ClaimsPrincipal user, IQueryHandler<GetMyJobQuery, ClientJobResponse> handler, CancellationToken ct) =>
                Results.Ok(await handler.Handle(new GetMyJobQuery(user.Id(), id), ct)))
            .WithName("GetMyJob")
            .Produces<ClientJobResponse>(StatusCodes.Status200OK)
            .ProducesProblem(StatusCodes.Status401Unauthorized) // unauthorized
            .ProducesProblem(StatusCodes.Status403Forbidden)    // user_blocked, not_allowed
            .ProducesProblem(StatusCodes.Status404NotFound);    // profile_missing, job_not_found
}
