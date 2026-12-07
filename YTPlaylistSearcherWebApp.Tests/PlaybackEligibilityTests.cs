using System.Net;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Configuration;
using Xunit;
using YTPlaylistSearcherWebApp.Controllers;
using static YTPlaylistSearcherWebApp.Tests.OperationIntegrityTests;

namespace YTPlaylistSearcherWebApp.Tests;

public class PlaybackEligibilityTests
{
    [Theory]
    [InlineData("""{"items":[{"id":"abcdefghijk","status":{"madeForKids":false,"embeddable":true}}]}""", true)]
    [InlineData("""{"items":[{"id":"abcdefghijk","status":{"madeForKids":true,"embeddable":true}}]}""", false)]
    [InlineData("""{"items":[{"id":"abcdefghijk","status":{"embeddable":true}}]}""", false)]
    [InlineData("""{"items":[{"id":"abcdefghijk","status":{"madeForKids":false,"embeddable":false}}]}""", false)]
    [InlineData("""{"items":[{"id":"ZYXWVUTSRQP","status":{"madeForKids":false,"embeddable":true}}]}""", false)]
    public async Task OnlyExplicitEligibleStatusAllowsEmbedding(string json, bool expected)
    {
        var http = new ScriptedHttp(request =>
        {
            Assert.Equal("?part=status&id=abcdefghijk", request.RequestUri!.Query);
            Assert.Equal("test-key", Assert.Single(request.Headers.GetValues("X-Goog-Api-Key")));
            return Json(json);
        });
        var result = Assert.IsType<OkObjectResult>(await Controller(http).Eligibility("abcdefghijk", default));
        var actual = System.Text.Json.JsonSerializer.SerializeToElement(result.Value);
        Assert.Equal(expected, actual.GetProperty("eligible").GetBoolean());
        Assert.Single(http.Methods);
    }

    [Fact]
    public async Task InvalidInputAndProviderFailureDoNotAuthorizeEmbedding()
    {
        var http = new ScriptedHttp(_ => Json("private provider error", HttpStatusCode.ServiceUnavailable));
        var controller = Controller(http);
        Assert.Equal(400, Assert.IsType<ObjectResult>(await controller.Eligibility("bad/id", default)).StatusCode);
        Assert.Empty(http.Methods);
        var result = Assert.IsType<ObjectResult>(await controller.Eligibility("abcdefghijk", default));
        Assert.Equal(503, result.StatusCode);
        Assert.Equal("playback_check_unavailable", Assert.IsType<ProblemDetails>(result.Value).Extensions["code"]);
    }

    private static PlaybackController Controller(ScriptedHttp http) =>
        new(new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string> {["YTKey"] = "test-key"}).Build(), http)
        { ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext() } };
}
