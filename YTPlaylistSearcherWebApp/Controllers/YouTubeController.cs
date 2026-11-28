using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Net;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text.Json;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.WebUtilities;
using Microsoft.EntityFrameworkCore;
using YTPlaylistSearcherWebApp.Data;
using YTPlaylistSearcherWebApp.Services;

namespace YTPlaylistSearcherWebApp.Controllers;

[ApiController]
[Route("youtube")]
[Authorize(Roles = "Admin, Trusted, Standard")]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class YouTubeController(GoogleOAuth google, IHttpClientFactory clients, YTPSContext db,
    ILogger<YouTubeController> logger) : ControllerBase
{
    private int UserId => int.Parse(User.FindFirstValue(ClaimTypes.Upn), System.Globalization.CultureInfo.InvariantCulture);

    [HttpGet("status")]
    public async Task<IActionResult> ConnectionStatus(CancellationToken ct)
    {
        var connection = google.Enabled ? await db.GoogleConnections.FindAsync([UserId], ct) : null;
        return Ok(new { enabled = google.Enabled, linked = connection?.Subject is not null,
            connected = connection?.YouTubeRefreshToken is not null });
    }

    [HttpPost("disconnect")]
    public async Task<IActionResult> Disconnect(CancellationToken ct)
    {
        if (!google.Enabled) return NotFound();
        await db.GoogleConnections.Where(x => x.UserId == UserId).ExecuteUpdateAsync(setters =>
            setters.SetProperty(x => x.YouTubeRefreshToken, (string)null), ct);
        return NoContent();
    }

    [HttpGet("playlists")]
    public Task<IActionResult> Playlists([FromQuery] string pageToken, CancellationToken ct) =>
        WithAccess(async token =>
        {
            var result = await Send(token, HttpMethod.Get, "playlists", Page("snippet,status", pageToken, ("mine", "true")), null, ct);
            return Ok(result);
        }, ct);

    [HttpPost("playlists")]
    public Task<IActionResult> Create(PlaylistEdit input, CancellationToken ct) =>
        !Valid(input) ? Task.FromResult<IActionResult>(BadRequest()) : WithAccess(async token =>
            Ok(await Send(token, HttpMethod.Post, "playlists", new() { ["part"] = "snippet,status" },
                new { snippet = new { title = input.Title.Trim(), description = input.Description ?? "" },
                    status = new { privacyStatus = input.PrivacyStatus } }, ct)), ct);

    [HttpPut("playlists/{id}")]
    public Task<IActionResult> Update(string id, PlaylistEdit input, CancellationToken ct) =>
        !Valid(input) ? Task.FromResult<IActionResult>(BadRequest()) : WithAccess(async token =>
        {
            var item = await OwnedPlaylist(token, id, ct);
            if (item is null) return Forbid();
            var snippet = item.Value.GetProperty("snippet");
            var updates = new Dictionary<string, object> { ["title"] = input.Title.Trim(), ["description"] = input.Description ?? "" };
            if (snippet.TryGetProperty("defaultLanguage", out var language)) updates["defaultLanguage"] = language;
            var status = new Dictionary<string, object> { ["privacyStatus"] = input.PrivacyStatus };
            if (item.Value.TryGetProperty("status", out var existingStatus) &&
                existingStatus.TryGetProperty("podcastStatus", out var podcastStatus))
                status["podcastStatus"] = podcastStatus;
            return Ok(await Send(token, HttpMethod.Put, "playlists", new() { ["part"] = "snippet,status" },
                new { id, snippet = updates, status }, ct));
        }, ct);

    [HttpGet("playlists/{id}/items")]
    public Task<IActionResult> Items(string id, [FromQuery] string pageToken, CancellationToken ct) =>
        WithAccess(async token => await OwnedPlaylist(token, id, ct) is null ? Forbid() :
            Ok(await Send(token, HttpMethod.Get, "playlistItems", Page("snippet,contentDetails", pageToken, ("playlistId", id)), null, ct)), ct);

    [HttpPost("playlists/{id}/items")]
    public Task<IActionResult> AddItem(string id, VideoInput input, CancellationToken ct) =>
        !System.Text.RegularExpressions.Regex.IsMatch(input.VideoId ?? "", "^[A-Za-z0-9_-]{11}$")
            ? Task.FromResult<IActionResult>(BadRequest()) : WithAccess(async token =>
        {
            if (await OwnedPlaylist(token, id, ct) is null) return Forbid();
            await Send(token, HttpMethod.Post, "playlistItems", new() { ["part"] = "snippet" },
                new { snippet = new { playlistId = id, resourceId = new { kind = "youtube#video", videoId = input.VideoId } } }, ct);
            return NoContent();
        }, ct);

    [HttpDelete("playlists/{id}/items/{itemId}")]
    public Task<IActionResult> RemoveItem(string id, string itemId, CancellationToken ct) =>
        WithAccess(async token =>
        {
            if (await OwnedPlaylist(token, id, ct) is null) return Forbid();
            var item = First(await Send(token, HttpMethod.Get, "playlistItems", new() { ["part"] = "snippet", ["id"] = itemId }, null, ct));
            if (item?.GetProperty("snippet").GetProperty("playlistId").GetString() != id) return NotFound();
            await Send(token, HttpMethod.Delete, "playlistItems", new() { ["id"] = itemId }, null, ct);
            return NoContent();
        }, ct);

    private async Task<JsonElement?> OwnedPlaylist(string token, string id, CancellationToken ct)
    {
        var playlist = First(await Send(token, HttpMethod.Get, "playlists",
            new() { ["part"] = "snippet,status", ["id"] = id }, null, ct));
        if (playlist is null) return null;
        var owner = playlist.Value.GetProperty("snippet").GetProperty("channelId").GetString();
        var channels = await Send(token, HttpMethod.Get, "channels", Page("id", null, ("mine", "true")), null, ct);
        return channels.GetProperty("items").EnumerateArray().Any(channel => channel.GetProperty("id").GetString() == owner)
            ? playlist : null;
    }

    private async Task<IActionResult> WithAccess(Func<string, Task<IActionResult>> action, CancellationToken ct)
    {
        if (!google.Enabled) return NotFound();
        var connection = await db.GoogleConnections.FindAsync([UserId], ct);
        if (connection?.YouTubeRefreshToken is null) return Conflict(new { message = "Connect YouTube to manage your playlists." });
        var reference = Guid.NewGuid().ToString("N");
        ObjectResult Failure(int status, string message) => StatusCode(status, new { message, reference });
        var stage = "Google token refresh";
        try
        {
            var tokens = await google.Refresh(connection.YouTubeRefreshToken, ct);
            if (string.IsNullOrEmpty(tokens?.AccessToken))
            {
                logger.LogWarning("Google token refresh returned no access token. Reference {Reference}.", reference);
                return Failure(502, "Google did not return a YouTube access token. Try reconnecting YouTube.");
            }
            stage = "YouTube API";
            return await action(tokens.AccessToken);
        }
        catch (Exception error) when (error is InvalidGoogleGrantException or CryptographicException)
        {
            logger.LogWarning("YouTube grant could not be used ({ErrorType}). Reference {Reference}.",
                error.GetType().Name, reference);
            return Failure(409, "Reconnect YouTube to restore playlist access.");
        }
        catch (YouTubeApiException error)
        {
            logger.LogWarning("YouTube {Resource} returned {StatusCode} ({Reason}). Reference {Reference}.",
                error.Resource, (int)error.Status, error.Reason ?? "unknown", reference);
            return error.Reason switch
            {
                "youtubeSignupRequired" or "channelNotFound" =>
                    Failure(409, "YouTube could not find a channel for the selected account. Reconnect using the account that owns your playlists, or create a YouTube channel first."),
                "accessNotConfigured" or "SERVICE_DISABLED" =>
                    Failure(502, "Enable YouTube Data API v3 in the Google Cloud project that owns your OAuth client."),
                "quotaExceeded" or "dailyLimitExceeded" =>
                    Failure(429, "The YouTube API quota for this app has been reached. Try again later."),
                "insufficientPermissions" or "ACCESS_TOKEN_SCOPE_INSUFFICIENT" or "authorizationRequired" =>
                    Failure(409, "YouTube did not grant playlist access. Reconnect YouTube and allow the requested permissions."),
                _ when error.Status == HttpStatusCode.Unauthorized =>
                    Failure(409, "YouTube rejected the access token. Reconnect YouTube and select the channel that owns your playlists."),
                _ when error.Status is HttpStatusCode.Forbidden or HttpStatusCode.BadRequest =>
                    Failure(400, "YouTube rejected this request. Check the selected playlist and account permissions."),
                _ => Failure(502, $"YouTube returned HTTP {(int)error.Status}. Try again or check the server log for details.")
            };
        }
        catch (HttpRequestException error)
        {
            logger.LogWarning("{Stage} failed with HTTP status {StatusCode}. Reference {Reference}.",
                stage, error.StatusCode, reference);
            return Failure(502, $"The app could not complete {stage}. Check the server log for details.");
        }
    }

    private async Task<JsonElement> Send(string token, HttpMethod method, string resource,
        Dictionary<string, string> query, object body, CancellationToken ct)
    {
        using var request = new HttpRequestMessage(method, QueryHelpers.AddQueryString("https://www.googleapis.com/youtube/v3/" + resource, query));
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        if (body is not null) request.Content = JsonContent.Create(body);
        using var response = await clients.CreateClient().SendAsync(request, ct);
        if (!response.IsSuccessStatusCode)
        {
            string reason = null;
            try
            {
                var payload = await response.Content.ReadFromJsonAsync<JsonElement>(cancellationToken: ct);
                if (payload.ValueKind == JsonValueKind.Object && payload.TryGetProperty("error", out var error) &&
                    error.ValueKind == JsonValueKind.Object && error.TryGetProperty("errors", out var errors) &&
                    errors.ValueKind == JsonValueKind.Array && errors.GetArrayLength() > 0 &&
                    errors[0].ValueKind == JsonValueKind.Object && errors[0].TryGetProperty("reason", out var value) &&
                    value.ValueKind == JsonValueKind.String)
                {
                    var candidate = value.GetString();
                    if (candidate?.Length is > 0 and <= 64 &&
                        candidate.All(character => char.IsAsciiLetterOrDigit(character) || character == '_'))
                        reason = candidate;
                }
            }
            catch (JsonException) { }
            throw new YouTubeApiException(response.StatusCode, resource, reason);
        }
        return response.StatusCode == System.Net.HttpStatusCode.NoContent ? default :
            await response.Content.ReadFromJsonAsync<JsonElement>(cancellationToken: ct);
    }

    private static Dictionary<string, string> Page(string part, string pageToken, (string Key, string Value) filter)
    {
        var query = new Dictionary<string, string> { ["part"] = part, ["maxResults"] = "50", [filter.Key] = filter.Value };
        if (!string.IsNullOrEmpty(pageToken)) query["pageToken"] = pageToken;
        return query;
    }

    private static JsonElement? First(JsonElement result) =>
        result.TryGetProperty("items", out var items) && items.GetArrayLength() > 0 ? items[0] : null;

    private static bool Valid(PlaylistEdit input) => !string.IsNullOrWhiteSpace(input.Title) && input.Title.Trim().Length <= 150 &&
        (input.Description?.Length ?? 0) <= 5000 && input.PrivacyStatus is "private" or "unlisted" or "public";

    private sealed class YouTubeApiException(HttpStatusCode status, string resource, string reason) : Exception
    {
        public HttpStatusCode Status { get; } = status;
        public string Resource { get; } = resource;
        public string Reason { get; } = reason;
    }
}

public sealed record PlaylistEdit(string Title, string Description, string PrivacyStatus);
public sealed record VideoInput(string VideoId);
