using System.Globalization;
using YTPlaylistSearcherWebApp.Data;

namespace YTPlaylistSearcherWebApp.Services;

public sealed class BrowserSessionIssuer(YTPSContext database, ILoginService login)
{
    public async Task SignIn(HttpResponse response, int userId) => Append(response, await Create(userId));

    public async Task<(string Value, DateTimeOffset Expires)> Create(int userId)
    {
        var secret = BrowserSession.NewSecret();
        var expires = DateTimeOffset.UtcNow.AddDays(7);
        await login.SaveSession(database, userId, BrowserSession.HashSecret(Convert.FromHexString(secret)), expires.UtcDateTime);
        return (userId.ToString(CultureInfo.InvariantCulture) + "." + secret, expires);
    }

    public void Append(HttpResponse response, (string Value, DateTimeOffset Expires) session)
    {
        response.Headers.CacheControl = "no-store";
        response.Cookies.Append(BrowserSession.CookieName, session.Value, BrowserSession.CookieSettings(session.Expires));
    }
}
