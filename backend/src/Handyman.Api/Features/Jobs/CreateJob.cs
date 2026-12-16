using System.ComponentModel.DataAnnotations;
using Handyman.Api.Auth;
using Handyman.Api.Cqrs;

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
public sealed record CreateJobCommand(Guid ClientId, CreateJobRequest Request) : ICommand<ClientJobResponse>;

public sealed class CreateJobHandler : ICommandHandler<CreateJobCommand, ClientJobResponse>
{
    public Task<ClientJobResponse> Handle(CreateJobCommand command, CancellationToken ct) =>
        throw new NotImplementedException();
}

public static class CreateJob
{
    public static void Map(RouteGroupBuilder api) =>
        api.MapPost("/jobs", async (CreateJobRequest request, System.Security.Claims.ClaimsPrincipal user, ICommandHandler<CreateJobCommand, ClientJobResponse> handler, CancellationToken ct) =>
                Results.Created("/api/jobs/mine", await handler.Handle(new CreateJobCommand(user.Id(), request), ct)))
            .WithName("CreateJob")
            .Produces<ClientJobResponse>(StatusCodes.Status201Created)
            .ProducesProblem(StatusCodes.Status400BadRequest)   // validation_failed
            .ProducesProblem(StatusCodes.Status401Unauthorized) // unauthorized
            .ProducesProblem(StatusCodes.Status403Forbidden)    // user_blocked, not_allowed
            .ProducesProblem(StatusCodes.Status404NotFound)     // profile_missing
            .ProducesProblem(StatusCodes.Status409Conflict);    // rating_pending
}
