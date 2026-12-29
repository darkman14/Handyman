using System.Reflection;
using System.Text.Json;
using Microsoft.AspNetCore.Http.Json;
using Microsoft.Extensions.Options;

namespace Handyman.Api.Infrastructure;

/// <summary>
/// A JSON request body that is bound but not yet read into its record. The endpoint takes this instead of the record, so a
/// wrongly typed field (1.5 for a whole number, "abc" for a number, "tomorrow" for a date) can't fail before the handler's
/// caller checks and gates (worker_not_approved, rating_pending). The handler calls <see cref="Read"/> at the point where the
/// body is due: every wrongly typed field is reported by name as 400 validation_failed with an <c>errors</c> entry.
/// Missing and null fields get the record's default (same as before). Other properties are ignored. A wrong content type is
/// still 415 and a body that is not JSON is still 400, both at once (they say nothing about the caller).
/// The endpoint declares the record with <c>.Accepts&lt;T&gt;("application/json")</c>, so the OpenAPI contract is unchanged.
/// </summary>
public sealed class LenientBody<T> where T : class
{
    private readonly JsonElement _root;
    private readonly JsonSerializerOptions _options;

    private LenientBody(JsonElement root, JsonSerializerOptions options)
    {
        _root = root;
        _options = options;
    }

    /// <summary>Minimal API custom binding.</summary>
    public static async ValueTask<LenientBody<T>?> BindAsync(HttpContext context)
    {
        if (!context.Request.HasJsonContentType())
            throw new BadHttpRequestException("Send the body as application/json.", StatusCodes.Status415UnsupportedMediaType);
        var options = context.RequestServices.GetRequiredService<IOptions<JsonOptions>>().Value.SerializerOptions;
        try
        {
            using var document = await JsonDocument.ParseAsync(context.Request.Body, cancellationToken: context.RequestAborted);
            return new LenientBody<T>(document.RootElement.Clone(), options);
        }
        catch (JsonException e)
        {
            throw new BadHttpRequestException("Failed to read the request body.", StatusCodes.Status400BadRequest, e);
        }
    }

    /// <summary>The JSON type of a top-level property as sent (Undefined when absent), for fields that must not be read from a string ("4").</summary>
    public JsonValueKind KindOf(string property) =>
        _root.ValueKind != JsonValueKind.Object
            ? JsonValueKind.Undefined
            : _root.EnumerateObject().FirstOrDefault(p => string.Equals(p.Name, property, StringComparison.OrdinalIgnoreCase)).Value.ValueKind;

    /// <summary>Reads the record. Throws 400 validation_failed naming every field whose value has the wrong type.</summary>
    public T Read()
    {
        if (_root.ValueKind != JsonValueKind.Object)
            throw new InvalidParameterException("body", "The body must be a JSON object.");

        var constructor = typeof(T).GetConstructors().OrderByDescending(c => c.GetParameters().Length).First();
        var parameters = constructor.GetParameters();
        var values = new object?[parameters.Length];
        var errors = new Dictionary<string, string>();
        for (var i = 0; i < parameters.Length; i++)
        {
            var parameter = parameters[i];
            var name = _options.PropertyNamingPolicy?.ConvertName(parameter.Name!) ?? parameter.Name!;
            var property = _root.EnumerateObject().FirstOrDefault(p => string.Equals(p.Name, name, StringComparison.OrdinalIgnoreCase));
            var kind = property.Value.ValueKind;
            if (kind == JsonValueKind.Null && parameter.ParameterType.IsValueType && Nullable.GetUnderlyingType(parameter.ParameterType) is null)
            {
                // An explicit null for a number or date is wrong; a field that is absent just gets the default.
                errors[name] = "This value has the wrong type or format.";
                values[i] = DefaultFor(parameter);
                continue;
            }
            if (kind is JsonValueKind.Undefined or JsonValueKind.Null)
            {
                values[i] = DefaultFor(parameter);
                continue;
            }
            try
            {
                values[i] = property.Value.Deserialize(parameter.ParameterType, _options);
            }
            catch (Exception e) when (e is JsonException or FormatException or InvalidOperationException)
            {
                errors[name] = "This value has the wrong type or format.";
                values[i] = DefaultFor(parameter);
            }
        }
        if (errors.Count > 0) throw InvalidParameterException.ForFields(errors);
        return (T)constructor.Invoke(values);
    }

    private static object? DefaultFor(ParameterInfo parameter) =>
        parameter.HasDefaultValue ? parameter.DefaultValue
        : parameter.ParameterType.IsValueType ? Activator.CreateInstance(parameter.ParameterType) : null;
}
