using System.Text.Json;
using Handyman.Api.Domain;
using Microsoft.AspNetCore.Diagnostics;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace Handyman.Api.Infrastructure;

/// <summary>A query/route parameter that cannot be read; answered as 400 validation_failed with <c>errors</c> naming it.</summary>
public sealed class InvalidParameterException(string parameter, string message)
    : BadHttpRequestException(message, StatusCodes.Status400BadRequest)
{
    public string Parameter { get; } = parameter;

    /// <summary>Every invalid field with its message. One entry unless created with <see cref="ForFields"/>.</summary>
    public IReadOnlyDictionary<string, string> Fields { get; private init; } = new Dictionary<string, string> { [parameter] = message };

    /// <summary>Reports several invalid fields in one 400 (the first one is also <see cref="Parameter"/>).</summary>
    public static InvalidParameterException ForFields(IReadOnlyDictionary<string, string> fields)
    {
        var first = fields.First();
        return new InvalidParameterException(first.Key, first.Value) { Fields = fields };
    }
}

/// <summary>
/// The one place where exceptions become HTTP responses (RFC 7807, content type application/problem+json).
/// Every body has a stable <c>code</c>. Unknown failures give a fixed 500 text: no message, stack, SQL or connection details,
/// in every environment; the exception is logged here instead.
///
/// Codes (DomainException.Code is set where the rule is thrown, see Domain/Entities/Jobs.cs):
///   job_not_open          Hire on a non-Open job, and the loser of a concurrent save (DbUpdateConcurrencyException)
///   bid_job_mismatch      A bid belongs to another job
///   bid_not_active        The bid to hire is not Active
///   job_not_assigned      Finish on a job that is not Assigned
///   job_not_done          Rate on a job that is not Done
///   bid_not_accepted      The bid is not the accepted bid of the job
///   not_allowed           The user may not do this on the job (rating: 409); a non-client on client-only endpoints (403, ForbiddenException)
///   rating_pending        Client with a Done job they have not rated posts a request (409)
///   photo_limit_reached   A job already has 5 photos (409)
///   invalid_stars         Stars outside 1..5
///   rating_job_mismatch   A rating belongs to another job
///   already_rated         The user already rated the job
///   job_not_cancellable   Cancel on a job that is not Open or Assigned
///   business_rule_violated  DomainException created without an explicit code (fallback)
///   &lt;thing&gt;_not_found    NotFoundException(thing) -> 404
///   not_found             Unknown route (framework 404, no handler)
///   method_not_allowed    Known route, wrong HTTP method (405)
///   unsupported_media_type  Wrong content type (415)
///   unauthorized          Missing, invalid or expired token (401)
///   forbidden             Authorization policy refused (403)
///   request_rejected      Any other framework 4xx
///   validation_failed     Bad or malformed request -> 400
///   server_error          Anything else -> 500
/// </summary>
public sealed class ApiExceptionHandler(ILogger<ApiExceptionHandler> logger, IOptions<Microsoft.AspNetCore.Http.Json.JsonOptions> jsonOptions) : IExceptionHandler
{
    public const string ValidationFailed = "validation_failed";
    public const string ServerError = "server_error";
    public const string JobNotOpen = "job_not_open";

    public async ValueTask<bool> TryHandleAsync(HttpContext httpContext, Exception exception, CancellationToken cancellationToken)
    {
        var (status, code, title, detail) = Map(exception);

        if (status == StatusCodes.Status500InternalServerError)
            logger.LogError(exception, "Unhandled exception for {Method} {Path}", httpContext.Request.Method, httpContext.Request.Path);
        else
            logger.LogInformation("Request refused with {Status} {Code}: {Message}", status, code, exception.Message);

        var problem = ProblemFor(status, code, title, detail);
        if (exception is InvalidParameterException invalid)
            problem.Extensions["errors"] = invalid.Fields.ToDictionary(f => f.Key, f => new[] { f.Value });
        await WriteAsync(httpContext, problem, jsonOptions.Value.SerializerOptions, cancellationToken);
        return true;
    }

    private static (int Status, string Code, string Title, string Detail) Map(Exception exception) => exception switch
    {
        DomainException e => (StatusCodes.Status409Conflict, e.Code, "Conflict", e.Message),
        DbUpdateConcurrencyException => (StatusCodes.Status409Conflict, JobNotOpen, "Conflict",
            "The job changed while you were working on it. It is no longer open."),
        ForbiddenException e => (StatusCodes.Status403Forbidden, e.Code, "Forbidden", e.Message),
        NotFoundException e => (StatusCodes.Status404NotFound, e.Code, "Not found", e.Message),
        // Malformed JSON, wrong content type, unparsable route/query values: the framework's own 4xx.
        InvalidParameterException e => (StatusCodes.Status400BadRequest, ValidationFailed, "Validation failed", e.Message),
        BadHttpRequestException { StatusCode: not StatusCodes.Status400BadRequest } e => (e.StatusCode, CodeForStatus(e.StatusCode),
            "Request rejected", "The request was rejected."),
        BadHttpRequestException => (StatusCodes.Status400BadRequest, ValidationFailed, "Validation failed",
            "The request could not be read. Check the body and parameters."),
        UnauthorizedAccessException => (StatusCodes.Status401Unauthorized, "unauthorized", "Unauthorized",
            "Sign in again."),
        _ => (StatusCodes.Status500InternalServerError, ServerError, "Server error",
            "Something went wrong. Try again."),
    };

    /// <summary>Stable code for a framework 4xx that never reached a handler (unknown route, wrong method, wrong content type).</summary>
    public static string CodeForStatus(int status) => status switch
    {
        StatusCodes.Status401Unauthorized => "unauthorized",
        StatusCodes.Status403Forbidden => "forbidden",
        StatusCodes.Status404NotFound => "not_found",
        StatusCodes.Status405MethodNotAllowed => "method_not_allowed",
        StatusCodes.Status415UnsupportedMediaType => "unsupported_media_type",
        _ => "request_rejected",
    };

    /// <summary>Fills in problem+json for a 4xx/5xx the framework answered with an empty body.</summary>
    public static Task WriteStatusCodeAsync(StatusCodeContext context)
    {
        var http = context.HttpContext;
        var status = http.Response.StatusCode;
        var title = Microsoft.AspNetCore.WebUtilities.ReasonPhrases.GetReasonPhrase(status);
        var problem = ProblemFor(status, CodeForStatus(status), title.Length > 0 ? title : "Request rejected", "The request was rejected.");
        var options = http.RequestServices.GetRequiredService<IOptions<Microsoft.AspNetCore.Http.Json.JsonOptions>>().Value.SerializerOptions;
        return WriteAsync(http, problem, options, http.RequestAborted);
    }

    public static ProblemDetails ProblemFor(int status, string code, string title, string detail)
    {
        var problem = new ProblemDetails
        {
            Type = $"https://httpstatuses.io/{status}",
            Title = title,
            Status = status,
            Detail = detail,
        };
        problem.Extensions["code"] = code;
        return problem;
    }

    public static Task WriteAsync(HttpContext httpContext, ProblemDetails problem, JsonSerializerOptions options, CancellationToken ct)
    {
        httpContext.Response.StatusCode = problem.Status ?? StatusCodes.Status500InternalServerError;
        return httpContext.Response.WriteAsJsonAsync(problem, options, "application/problem+json", ct);
    }
}
