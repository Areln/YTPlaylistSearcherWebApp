using System.Globalization;
using YTPlaylistSearcherWebApp.Data;

namespace YTPlaylistSearcherWebApp.Services;

public sealed class BrowserSessionIssuer(YTPSContext database, ILoginService login)
{
    public async Task SignIn(HttpResponse response, int userId)
    {
        var secret = BrowserSession.NewSecret();
        var expires = DateTimeOffset.UtcNow.AddDays(7);
        await login.SaveSession(database, userId, BrowserSession.HashSecret(Convert.FromHexString(secret)), expires.UtcDateTime);
        response.Cookies.Append(BrowserSession.CookieName,
            userId.ToString(CultureInfo.InvariantCulture) + "." + secret, BrowserSession.CookieSettings(expires));
    }
}
