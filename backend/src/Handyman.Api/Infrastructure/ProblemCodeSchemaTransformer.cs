using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.OpenApi;
using Microsoft.OpenApi;

namespace Handyman.Api.Infrastructure;

/// <summary>
/// Every problem+json body carries a stable <c>code</c> (see <see cref="ApiExceptionHandler"/>), set as a ProblemDetails
/// extension. The framework does not know that, so the contract gets the property added here.
/// </summary>
public sealed class ProblemCodeSchemaTransformer : IOpenApiSchemaTransformer
{
    public Task TransformAsync(OpenApiSchema schema, OpenApiSchemaTransformerContext context, CancellationToken cancellationToken)
    {
        if (context.JsonTypeInfo.Type == typeof(ProblemDetails))
        {
            schema.Properties ??= new Dictionary<string, IOpenApiSchema>();
            schema.Properties["code"] = new OpenApiSchema
            {
                Type = JsonSchemaType.String,
                Description = "Stable machine-readable error code, e.g. user_blocked, profile_missing, unauthorized, validation_failed.",
            };
        }
        return Task.CompletedTask;
    }
}
