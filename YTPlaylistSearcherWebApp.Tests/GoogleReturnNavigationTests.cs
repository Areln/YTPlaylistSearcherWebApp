using System.Security.Claims;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.WebUtilities;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Net.Http.Headers;
using Xunit;
using YTPlaylistSearcherWebApp.Controllers;
using YTPlaylistSearcherWebApp.Models;
using YTPlaylistSearcherWebApp.Services;
using static YTPlaylistSearcherWebApp.Tests.OperationIntegrityTests;

namespace YTPlaylistSearcherWebApp.Tests;

public sealed class GoogleReturnNavigationTests
{
    [Theory]
    [InlineData("https://other.test")]
    [InlineData("//other.test")]
    [InlineData("/settings")]
    public async Task RejectsArbitraryReturnDestinations(string from)
    {
        await using var db = await PublicPlaylistTests.Database();
        var controller = Create(db);
        var result = Assert.IsType<ObjectResult>(await controller.ConnectYouTube(from));
        Assert.Equal(400, result.StatusCode);
        Assert.Equal(0, controller.Response.Headers.SetCookie.Count);
    }

    [Theory]
    [InlineData(true, "settings", "linked", "/settings?section=connections&google=linked")]
    [InlineData(false, "settings", "connected", "/settings?section=connections&google=connected")]
    [InlineData(false, "playlists", "connected", "/my-playlists?google=connected")]
    public async Task CompletesExistingGrantFlowAndReturnsToAllowedLocalPage(bool link, string from, string outcome, string expected)
    {
        await using var db = await PublicPlaylistTests.Database();
        await PublicPlaylistTests.Seed(db);
        var user = await db.Users.Include(row => row.AuthenticationNavigation).SingleAsync();
        user.AuthenticationNavigation.RefreshToken = "test-session-hash";
        user.AuthenticationNavigation.RefreshDate = DateTime.UtcNow.AddMinutes(5);
        await db.SaveChangesAsync();

        var controller = Create(db, user.Id);
        var start = Assert.IsType<OkObjectResult>(link ? await controller.Link(from) : await controller.ConnectYouTube(from));
        var url = new Uri(Assert.IsType<string>(start.Value.GetType().GetProperty("url")!.GetValue(start.Value)));
        var query = QueryHelpers.ParseQuery(url.Query);
        Assert.Equal("S256", query["code_challenge_method"].ToString());
        Assert.Equal(link ? "openid email" : "openid " + GoogleOAuth.YouTubeScope, query["scope"].ToString());
        var cookie = SetCookieHeaderValue.Parse(controller.Response.Headers.SetCookie.ToString());
        var callback = new DefaultHttpContext();
        callback.Request.Headers.Cookie = $"{cookie.Name}={cookie.Value}";
        controller.ControllerContext = new() { HttpContext = callback };

        var result = Assert.IsType<RedirectResult>(await controller.Callback("test-code", query["state"].ToString(), default));
        Assert.Equal("https://app.test" + expected, result.Url);
        var connection = await db.GoogleConnections.SingleAsync();
        Assert.Equal(link ? "provider-user" : null, connection.Subject);
        Assert.Equal(!link, connection.YouTubeRefreshToken is not null);
        Assert.Contains(outcome, result.Url);
    }

    [Fact]
    public async Task CancelledConsentReturnsToSettingsWithoutSaving()
    {
        await using var db = await PublicPlaylistTests.Database();
        var controller = Create(db, 7);
        var start = Assert.IsType<OkObjectResult>(await controller.ConnectYouTube("settings"));
        var cookie = SetCookieHeaderValue.Parse(controller.Response.Headers.SetCookie.ToString());
        var callback = new DefaultHttpContext();
        callback.Request.Headers.Cookie = $"{cookie.Name}={cookie.Value}";
        controller.ControllerContext = new() { HttpContext = callback };
        var redirect = Assert.IsType<RedirectResult>(await controller.Callback(null, "mismatched-state", default));
        Assert.Equal("https://app.test/settings?section=connections&google=cancelled", redirect.Url);
        Assert.Empty(await db.GoogleConnections.ToListAsync());
    }

    private static GoogleController Create(YTPlaylistSearcherWebApp.Data.YTPSContext db, int id = 1)
    {
        var configuration = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string>
        {
            ["Google:ClientId"] = "test-client", ["Google:ClientSecret"] = "test-secret", ["Google:AppOrigin"] = "https://app.test"
        }).Build();
        var provider = new EphemeralDataProtectionProvider();
        var upstream = new ScriptedHttp(request => request.RequestUri!.Host == "oauth2.googleapis.com"
            ? Json("""{"access_token":"test-access","refresh_token":"test-refresh","scope":"openid https://www.googleapis.com/auth/youtube"}""")
            : Json("""{"sub":"provider-user","email":"example@example.test","email_verified":true}"""));
        var context = new DefaultHttpContext
        {
            User = new ClaimsPrincipal(new ClaimsIdentity([new Claim(ClaimTypes.Upn, id.ToString())], "test")),
            RequestServices = new ServiceCollection().AddSingleton<IAuthenticationService, TestAuthentication>().BuildServiceProvider()
        };
        return new(new GoogleOAuth(upstream.CreateClient("google"), configuration, provider), provider, db,
            null, new PasswordHasher<User>(), NullLogger<GoogleController>.Instance)
            { ControllerContext = new() { HttpContext = context } };
    }

    private sealed class TestAuthentication : IAuthenticationService
    {
        public Task<AuthenticateResult> AuthenticateAsync(HttpContext context, string scheme) => Task.FromResult(
            AuthenticateResult.Success(new AuthenticationTicket(context.User,
                new AuthenticationProperties(new Dictionary<string, string> { ["sessionHash"] = "test-session-hash" }), "test")));
        public Task ChallengeAsync(HttpContext context, string scheme, AuthenticationProperties properties) => throw new NotSupportedException();
        public Task ForbidAsync(HttpContext context, string scheme, AuthenticationProperties properties) => throw new NotSupportedException();
        public Task SignInAsync(HttpContext context, string scheme, ClaimsPrincipal principal, AuthenticationProperties properties) => throw new NotSupportedException();
        public Task SignOutAsync(HttpContext context, string scheme, AuthenticationProperties properties) => throw new NotSupportedException();
    }
}
