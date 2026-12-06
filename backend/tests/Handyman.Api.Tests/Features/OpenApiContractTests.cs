using System.Text.Json;
using Handyman.Api.Tests.Infrastructure;
using Shouldly;

namespace Handyman.Api.Tests.Features;

public class OpenApiContractTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    private async Task<JsonDocument> LoadAsync() =>
        JsonDocument.Parse(await factory.CreateClient().GetStringAsync("/openapi/v1.json"));

    [Fact]
    public async Task Get_me_documents_typed_200_and_problem_responses()
    {
        using var doc = await LoadAsync();
        var responses = doc.RootElement.GetProperty("paths").GetProperty("/api/me").GetProperty("get").GetProperty("responses");

        var ok = responses.GetProperty("200").GetProperty("content").GetProperty("application/json").GetProperty("schema");
        ok.GetProperty("$ref").GetString().ShouldBe("#/components/schemas/MeResponse");

        foreach (var status in new[] { "401", "403", "404" })
            responses.GetProperty(status).GetProperty("content").GetProperty("application/problem+json").GetProperty("schema")
                .GetProperty("$ref").GetString().ShouldBe("#/components/schemas/ProblemDetails", status);

        var id = doc.RootElement.GetProperty("components").GetProperty("schemas").GetProperty("MeResponse").GetProperty("properties").GetProperty("id");
        id.GetProperty("type").GetString().ShouldBe("string");
        id.GetProperty("format").GetString().ShouldBe("uuid");
    }

    [Fact]
    public async Task Save_me_request_has_no_required_properties_and_keeps_all_five()
    {
        using var doc = await LoadAsync();
        var schema = doc.RootElement.GetProperty("components").GetProperty("schemas").GetProperty("SaveMeRequest");

        if (schema.TryGetProperty("required", out var required))
            required.GetArrayLength().ShouldBe(0);
        var names = schema.GetProperty("properties").EnumerateObject().Select(p => p.Name).ToArray();
        names.ShouldBe(new[] { "role", "name", "bio", "tradeIds", "areaIds" }, ignoreOrder: true);
    }

    [Fact]
    public async Task Problem_details_documents_a_string_code_property()
    {
        using var doc = await LoadAsync();
        var code = doc.RootElement.GetProperty("components").GetProperty("schemas").GetProperty("ProblemDetails")
            .GetProperty("properties").GetProperty("code");
        code.GetProperty("type").GetString().ShouldBe("string");
    }
}
