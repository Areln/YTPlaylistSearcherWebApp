using System.Net.Http.Headers;
using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.WebUtilities;

namespace YTPlaylistSearcherWebApp.Services;

public sealed class GoogleOAuth(HttpClient http, IConfiguration configuration, IDataProtectionProvider protection)
{
    public const string YouTubeScope = "https://www.googleapis.com/auth/youtube";
    public bool Enabled => Origin is not null && !string.IsNullOrWhiteSpace(ClientId) && !string.IsNullOrWhiteSpace(ClientSecret);
    private string ClientId => configuration["Google:ClientId"];
    private string ClientSecret => configuration["Google:ClientSecret"];
    private string Origin => Uri.TryCreate(configuration["Google:AppOrigin"], UriKind.Absolute, out var uri) &&
        uri.Scheme == Uri.UriSchemeHttps && uri.AbsolutePath == "/" && uri.Query.Length == 0 &&
        uri.Fragment.Length == 0 && uri.UserInfo.Length == 0 ? uri.GetLeftPart(UriPartial.Authority) : null;
    private string RedirectUri => Origin + "/google/callback";

    public string AuthorizationUrl(string state, string challenge, bool youtube)
    {
        var values = new Dictionary<string, string>
        {
            ["client_id"] = ClientId,
            ["response_type"] = "code",
            ["redirect_uri"] = RedirectUri,
            ["scope"] = youtube ? "openid " + YouTubeScope : "openid email",
            ["state"] = state,
            ["code_challenge"] = challenge,
            ["code_challenge_method"] = "S256",
            ["prompt"] = youtube ? "consent select_account" : "select_account"
        };
        if (youtube) values["access_type"] = "offline";
        return QueryHelpers.AddQueryString("https://accounts.google.com/o/oauth2/v2/auth", values);
    }

    public Task<GoogleTokens> Exchange(string code, string verifier, CancellationToken ct) =>
        TokenRequest(new()
        {
            ["grant_type"] = "authorization_code", ["code"] = code,
            ["redirect_uri"] = RedirectUri, ["code_verifier"] = verifier
        }, ct);

    public Task<GoogleTokens> Refresh(string protectedToken, CancellationToken ct) =>
        TokenRequest(new()
        {
            ["grant_type"] = "refresh_token", ["refresh_token"] = TokenProtector.Unprotect(protectedToken)
        }, ct);

    private IDataProtector TokenProtector => protection.CreateProtector("YouTube.RefreshToken.v1");
    public string ProtectRefreshToken(string token) => TokenProtector.Protect(token);

    public async Task<GoogleProfile> Profile(string token, CancellationToken ct)
    {
        using var request = new HttpRequestMessage(HttpMethod.Get, "https://openidconnect.googleapis.com/v1/userinfo");
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        using var response = await http.SendAsync(request, ct);
        response.EnsureSuccessStatusCode();
        return await response.Content.ReadFromJsonAsync<GoogleProfile>(cancellationToken: ct);
    }

    private async Task<GoogleTokens> TokenRequest(Dictionary<string, string> values, CancellationToken ct)
    {
        values["client_id"] = ClientId;
        values["client_secret"] = ClientSecret;
        using var form = new FormUrlEncodedContent(values);
        using var response = await http.PostAsync("https://oauth2.googleapis.com/token", form, ct);
        if (!response.IsSuccessStatusCode)
        {
            if (response.StatusCode == System.Net.HttpStatusCode.BadRequest)
                throw new InvalidGoogleGrantException();
            response.EnsureSuccessStatusCode();
        }
        return await response.Content.ReadFromJsonAsync<GoogleTokens>(cancellationToken: ct);
    }

    public string AppUrl(string path) => Origin + path;
}

public sealed class InvalidGoogleGrantException : Exception;
public sealed record GoogleTokens(
    [property: JsonPropertyName("access_token")] string AccessToken,
    [property: JsonPropertyName("refresh_token")] string RefreshToken,
    string Scope);
public sealed record GoogleProfile(
    [property: JsonPropertyName("sub")] string Subject,
    string Email,
    [property: JsonPropertyName("email_verified")] bool EmailVerified);
