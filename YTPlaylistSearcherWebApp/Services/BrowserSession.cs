using Microsoft.AspNetCore.Authentication;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using System.Globalization;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text.Encodings.Web;
using YTPlaylistSearcherWebApp.Data;

namespace YTPlaylistSearcherWebApp.Services;

public sealed class BrowserSession(
    IOptionsMonitor<AuthenticationSchemeOptions> options,
    ILoggerFactory logger,
    UrlEncoder encoder,
    YTPSContext database) : AuthenticationHandler<AuthenticationSchemeOptions>(options, logger, encoder)
{
    public const string SchemeName = "BrowserSession";
    public const string CookieName = "__Host-ytps-session";

    public static string NewSecret() => Convert.ToHexString(RandomNumberGenerator.GetBytes(32));

    public static string HashSecret(byte[] secret) =>
        "session:" + Convert.ToHexString(SHA256.HashData(secret));

    public static CookieOptions CookieSettings(DateTimeOffset? expires = null) => new()
    {
        HttpOnly = true,
        Secure = true,
        SameSite = SameSiteMode.Strict,
        Path = "/",
        Expires = expires
    };

    protected override async Task<AuthenticateResult> HandleAuthenticateAsync()
    {
        if (!Request.Cookies.TryGetValue(CookieName, out var cookie))
            return AuthenticateResult.NoResult();

        var parts = cookie.Split('.', 2);
        if (parts.Length != 2 || !int.TryParse(parts[0], NumberStyles.None, CultureInfo.InvariantCulture, out var userId)
            || parts[1].Length != 64)
            return AuthenticateResult.Fail("Invalid session.");

        byte[] secret;
        try { secret = Convert.FromHexString(parts[1]); }
        catch (FormatException) { return AuthenticateResult.Fail("Invalid session."); }

        var now = DateTime.UtcNow;
        var hash = HashSecret(secret);
        var user = await database.Users.AsNoTracking()
            .Where(account => account.Id == userId &&
                account.AccountStatusNavigation.StatusName == "Active" &&
                account.AuthenticationNavigation.RefreshToken == hash &&
                account.AuthenticationNavigation.RefreshDate > now)
            .Select(account => new { account.UserName, account.RoleNavigation.RoleName, account.Authentication })
            .SingleOrDefaultAsync(Context.RequestAborted);

        if (user is null)
            return AuthenticateResult.Fail("Invalid or expired session.");

        Claim[] claims =
        [
            new(ClaimTypes.Name, user.UserName),
            new(ClaimTypes.Upn, userId.ToString(CultureInfo.InvariantCulture)),
            new(ClaimTypes.Role, user.RoleName)
        ];
        var properties = new AuthenticationProperties(new Dictionary<string, string>
        {
            ["authId"] = user.Authentication.ToString(CultureInfo.InvariantCulture),
            ["sessionHash"] = hash
        });
        return AuthenticateResult.Success(new AuthenticationTicket(
            new ClaimsPrincipal(new ClaimsIdentity(claims, SchemeName)), properties, SchemeName));
    }
}
