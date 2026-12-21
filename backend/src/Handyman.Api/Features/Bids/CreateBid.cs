using Handyman.Api.Auth;
using Handyman.Api.Cqrs;
using Handyman.Api.Data;

namespace Handyman.Api.Features.Bids;

/// <summary>
/// Body of POST /api/jobs/{id}/bids. Limits: window start not before now (1 minute leeway) and within 30 days, end after start,
/// window at most 12 hours; diagnostic fee 0-100000 RSD; hourly rate 1-100000 RSD; whole numbers; note optional, trimmed, max 500
/// (empty or spaces is stored as no note). Times are instants, stored in UTC. Other properties are ignored.
/// Invalid body: 400 validation_failed naming arrivalWindowStart, arrivalWindowEnd, diagnosticFee, hourlyRate, note.
/// </summary>
public sealed record CreateBidRequest(
    DateTimeOffset ArrivalWindowStart,
    DateTimeOffset ArrivalWindowEnd,
    int DiagnosticFee,
    int HourlyRate,
    string? Note = null);

/// <summary>
/// Order of checks: 401, 403 user_blocked, 404 profile_missing, 403 not_allowed (not a worker), 403 worker_not_approved,
/// 409 rating_pending (before the body), 400 validation_failed, 404 job_not_found (unknown, not matching the worker, or blocked client's job),
/// 409 job_not_open, 409 already_bid (also after a withdrawn bid). One bid per worker per job, also under a double tap.
/// </summary>
public sealed record CreateBidCommand(Guid WorkerId, Guid JobId, CreateBidRequest Request) : ICommand<BidResponse>;

public sealed class CreateBidHandler : ICommandHandler<CreateBidCommand, BidResponse>
{
    public Task<BidResponse> Handle(CreateBidCommand command, CancellationToken ct) => throw new NotImplementedException();
}

public static class CreateBid
{
    public static void Map(RouteGroupBuilder api) =>
        api.MapPost("/jobs/{id:guid}/bids", async (Guid id, CreateBidRequest request, System.Security.Claims.ClaimsPrincipal user, ICommandHandler<CreateBidCommand, BidResponse> handler, CancellationToken ct) =>
                Results.Created("/api/bids/mine", await handler.Handle(new CreateBidCommand(user.Id(), id, request), ct)))
            .WithName("CreateBid")
            .Produces<BidResponse>(StatusCodes.Status201Created)
            .ProducesProblem(StatusCodes.Status400BadRequest)   // validation_failed
            .ProducesProblem(StatusCodes.Status401Unauthorized) // unauthorized
            .ProducesProblem(StatusCodes.Status403Forbidden)    // user_blocked, not_allowed, worker_not_approved
            .ProducesProblem(StatusCodes.Status404NotFound)     // profile_missing, job_not_found
            .ProducesProblem(StatusCodes.Status409Conflict);    // rating_pending, job_not_open, already_bid
}
