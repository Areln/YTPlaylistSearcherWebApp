using System.Globalization;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;
using YTPlaylistSearcherWebApp.Data;
using YTPlaylistSearcherWebApp.Models;
using YTPlaylistSearcherWebApp.Services;

namespace YTPlaylistSearcherWebApp.Controllers;

[ApiController]
[Route("google")]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class GoogleController(
    GoogleOAuth google, IDataProtectionProvider protection, YTPSContext db,
    BrowserSessionIssuer sessions, IPasswordHasher<User> passwords,
    ILogger<GoogleController> logger) : ControllerBase
{
    private const string FlowCookie = "__Host-ytps-google";
    private ITimeLimitedDataProtector FlowProtector =>
        protection.CreateProtector("Google.Authorization.v1").ToTimeLimitedDataProtector();

    [HttpGet("available")]
    public IActionResult Available() => Ok(new { enabled = google.Enabled });

    [HttpPost("signin")]
    [EnableRateLimiting("credentials")]
    public Task<IActionResult> SignInWithGoogle() => Begin("signin");

    [HttpPost("link")]
    [Authorize(Roles = "Admin, Trusted, Standard")]
    public Task<IActionResult> Link() => Begin("link");

    [HttpPost("youtube")]
    [Authorize(Roles = "Admin, Trusted, Standard")]
    public Task<IActionResult> ConnectYouTube() => Begin("youtube");

    private async Task<IActionResult> Begin(string purpose)
    {
        if (!google.Enabled) return NotFound();

        var verifier = BrowserSession.NewSecret();
        var state = BrowserSession.NewSecret();
        var session = purpose == "signin" ? null : await HttpContext.AuthenticateAsync();
        var userId = session is null ? null : User.FindFirstValue(ClaimTypes.Upn);
        var sessionHash = session?.Properties?.Items["sessionHash"];
        if (purpose != "signin" && (userId is null || sessionHash is null))
            return Unauthorized();

        var flow = new GoogleFlow(purpose, verifier, state, userId, sessionHash);
        var options = BrowserSession.CookieSettings(DateTimeOffset.UtcNow.AddMinutes(10));
        options.SameSite = SameSiteMode.Lax;
        Response.Cookies.Append(FlowCookie, FlowProtector.Protect(JsonSerializer.Serialize(flow), TimeSpan.FromMinutes(10)), options);
        var challenge = Microsoft.AspNetCore.WebUtilities.WebEncoders.Base64UrlEncode(
            SHA256.HashData(Encoding.ASCII.GetBytes(verifier)));
        return Ok(new { url = google.AuthorizationUrl(state, challenge, purpose == "youtube") });
    }

    [HttpGet("callback")]
    public async Task<IActionResult> Callback([FromQuery] string code, [FromQuery] string state, CancellationToken ct)
    {
        if (!google.Enabled) return NotFound();
        Response.Headers["Referrer-Policy"] = "no-referrer";
        var options = BrowserSession.CookieSettings();
        options.SameSite = SameSiteMode.Lax;
        Request.Cookies.TryGetValue(FlowCookie, out var flowCookie);
        Response.Cookies.Delete(FlowCookie, options);

        GoogleFlow flow;
        try
        {
            flow = flowCookie is null ? null : JsonSerializer.Deserialize<GoogleFlow>(FlowProtector.Unprotect(flowCookie));
        }
        catch (Exception exception) when (exception is CryptographicException or JsonException)
        {
            flow = null;
        }

        var page = flow?.Purpose is "link" or "youtube" ? "/my-playlists" : "/loggedout";
        IActionResult Result(string status) => Redirect(google.AppUrl(page + "?google=" + status));
        if (flow is null || !string.Equals(state, flow.State, StringComparison.Ordinal) || string.IsNullOrWhiteSpace(code))
            return Result("cancelled");

        try
        {
            var tokens = await google.Exchange(code, flow.Verifier, ct);
            if (string.IsNullOrEmpty(tokens?.AccessToken)) return Result("failed");
            var profile = await google.Profile(tokens.AccessToken, ct);
            if (string.IsNullOrEmpty(profile?.Subject) || profile.Subject.Length > 255) return Result("failed");

            if (flow.Purpose == "signin")
            {
                var linked = await db.GoogleConnections.SingleOrDefaultAsync(x => x.Subject == profile.Subject, ct);
                var user = linked is null ? await CreateGoogleUser(profile, ct) : await db.Users
                    .SingleOrDefaultAsync(x => x.Id == linked.UserId && x.AccountStatusNavigation.StatusName == "Active", ct);
                if (user is null) return Result(linked is null ? "link-required" : "failed");
                await sessions.SignIn(Response, user.Id);
                return Redirect(google.AppUrl("/search"));
            }

            var now = DateTime.UtcNow;
            if (!int.TryParse(flow.UserId, NumberStyles.None, CultureInfo.InvariantCulture, out var id) ||
                !await db.Users.AnyAsync(x => x.Id == id && x.AccountStatusNavigation.StatusName == "Active" &&
                    (x.RoleNavigation.RoleName == "Admin" || x.RoleNavigation.RoleName == "Trusted" || x.RoleNavigation.RoleName == "Standard") &&
                    x.AuthenticationNavigation.RefreshToken == flow.SessionHash && x.AuthenticationNavigation.RefreshDate > now, ct))
                return Result("session-expired");

            var connection = await db.GoogleConnections.FindAsync([id], ct);
            if (connection is null)
            {
                connection = new GoogleConnection { UserId = id };
                db.GoogleConnections.Add(connection);
            }

            if (flow.Purpose == "link")
            {
                if ((connection.Subject is not null && connection.Subject != profile.Subject) ||
                    await db.GoogleConnections.AnyAsync(x => x.Subject == profile.Subject && x.UserId != id, ct))
                    return Result("already-linked");
                connection.Subject = profile.Subject;
            }
            else
            {
                if (string.IsNullOrEmpty(tokens.RefreshToken) ||
                    !(tokens.Scope ?? "").Split(' ').Contains(GoogleOAuth.YouTubeScope, StringComparer.Ordinal))
                    return Result("permission-required");
                connection.YouTubeRefreshToken = google.ProtectRefreshToken(tokens.RefreshToken);
            }

            await db.SaveChangesAsync(ct);
            return Result(flow.Purpose == "link" ? "linked" : "connected");
        }
        catch (Exception exception) when (exception is HttpRequestException or InvalidGoogleGrantException or DbUpdateException or JsonException)
        {
            logger.LogWarning("Google authorization failed for flow {Purpose} ({ErrorType}). Reference {Reference}.",
                flow.Purpose, exception.GetType().Name, HttpContext.TraceIdentifier);
            return Result("failed");
        }
    }

    private async Task<User> CreateGoogleUser(GoogleProfile profile, CancellationToken ct)
    {
        if (!profile.EmailVerified || string.IsNullOrWhiteSpace(profile.Email) ||
            await db.Users.AnyAsync(x => x.Email == profile.Email || x.UserName == profile.Email, ct))
            return null;

        var user = new User
        {
            UserName = "google-" + Guid.NewGuid().ToString("N"),
            Email = profile.Email.Length <= 45 ? profile.Email : null,
            AccountStatusNavigation = await db.Accountstatuses.SingleAsync(x => x.StatusName == "Active", ct),
            RoleNavigation = await db.Roles.SingleAsync(x => x.RoleName == "Standard", ct),
            AuthenticationNavigation = new Userauthentication { PasswordSalt = string.Empty }
        };
        user.AuthenticationNavigation.Password = passwords.HashPassword(user, BrowserSession.NewSecret());
        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        db.Users.Add(user);
        await db.SaveChangesAsync(ct);
        db.GoogleConnections.Add(new GoogleConnection { UserId = user.Id, Subject = profile.Subject });
        await db.SaveChangesAsync(ct);
        await transaction.CommitAsync(ct);
        return user;
    }

    private sealed record GoogleFlow(string Purpose, string Verifier, string State, string UserId, string SessionHash);
}
