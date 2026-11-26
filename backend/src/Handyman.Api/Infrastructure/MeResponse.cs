namespace Handyman.Api.Infrastructure;

/// <summary>Response of GET /api/me: the caller's user id.</summary>
public sealed record MeResponse(Guid Id);
