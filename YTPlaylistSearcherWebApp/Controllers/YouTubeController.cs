using YTPlaylistSearcherWebApp.Repositories;
using YTPlaylistSearcherWebApp.DTOs;
using YTPlaylistSearcherWebApp.Mappers;
using YTPlaylistSearcherWebApp.Models;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Net;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text.Json;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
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
        if (!google.Enabled) return ApiErrors.Result(HttpContext, 503, "youtube_unavailable", "YouTube management is currently unavailable.");
        await db.GoogleConnections.Where(x => x.UserId == UserId).ExecuteUpdateAsync(setters =>
            setters.SetProperty(x => x.YouTubeRefreshToken, (string)null), ct);
        return NoContent();
    }

    [HttpGet("playlists")]
    public Task<IActionResult> Playlists([FromQuery] string pageToken, CancellationToken ct) =>
        !ValidPageToken(pageToken) ? Invalid("Invalid playlist page token.") :
        WithAccess(async token => Ok(await SendJson<YouTubeManagementPage<YouTubeManagedPlaylist>, ManagedPlaylistPage<ManagedPlaylistDTO>>(
            token, HttpMethod.Get, "playlists", Page("snippet,status,contentDetails", pageToken, ("mine", "true")),
            null, page => ManagedPlaylistMapper.Page(page, pageToken, ManagedPlaylistMapper.Playlist), ct)), ct);

    [HttpGet("playlists/{id}")]
    public Task<IActionResult> Playlist(string id, CancellationToken ct) =>
        !PublicPlaylistReader.ValidIdentifier(id) ? Invalid("Invalid playlist ID.") :
        WithAccess(async token =>
        {
            var playlist = await OwnedPlaylist(token, id, ct, includeCount: true);
            return playlist is null
                ? ApiErrors.Result(HttpContext, 404, "not_found", "This playlist no longer exists or is not owned by the connected YouTube channel.")
                : Ok(ManagedPlaylistMapper.Playlist(playlist));
        }, ct);

    [HttpPost("playlists")]
    public Task<IActionResult> Create(PlaylistEdit input, CancellationToken ct) =>
        !Valid(input) ? Invalid("Enter a playlist title (up to 150 characters), description (up to 5000 characters), and valid visibility.") :
        WithAccess(async token => Ok(await WritePlaylist(token, HttpMethod.Post, null,
            new { snippet = new { title = input.Title.Trim(), description = input.Description ?? "" },
                status = new { privacyStatus = input.PrivacyStatus } }, ct)), ct);

    [HttpPost("queue-exports")]
    [EnableRateLimiting("queue-export-create")]
    public Task<IActionResult> CreateQueueExport(PlaylistEdit input, CancellationToken ct) => Create(input, ct);

    [HttpPut("playlists/{id}")]
    public Task<IActionResult> Update(string id, PlaylistEdit input, CancellationToken ct) =>
        !PublicPlaylistReader.ValidIdentifier(id) ? Invalid("Invalid playlist ID.") :
        !Valid(input) ? Invalid("Enter a playlist title (up to 150 characters), description (up to 5000 characters), and valid visibility.") :
        WithAccess(async token =>
        {
            var item = await OwnedPlaylist(token, id, ct);
            if (item is null) return Forbid();
            var updates = new Dictionary<string, object> { ["title"] = input.Title.Trim(), ["description"] = input.Description ?? "" };
            if (item.Snippet.DefaultLanguage is { } language) updates["defaultLanguage"] = language;
            var status = new Dictionary<string, object> { ["privacyStatus"] = input.PrivacyStatus };
            if (item.Status?.PodcastStatus is { } podcastStatus) status["podcastStatus"] = podcastStatus;
            if (input.PrivacyStatus == "private") await EvictPublicPlaylist(id, ct);
            return Ok(await WritePlaylist(token, HttpMethod.Put, id, new { id, snippet = updates, status }, ct));
        }, ct);

    [HttpDelete("playlists/{id}")]
    public Task<IActionResult> Delete(string id, CancellationToken ct) =>
        !PublicPlaylistReader.ValidIdentifier(id) ? Invalid("Invalid playlist ID.") :
        WithAccess(async token =>
        {
            if (await OwnedPlaylist(token, id, ct) is null) return Forbid();
            await EvictPublicPlaylist(id, ct);
            await Send<object>(token, HttpMethod.Delete, "playlists", new() { ["id"] = id }, null, null, ct);
            return NoContent();
        }, ct);

    private async Task EvictPublicPlaylist(string id, CancellationToken ct)
    {
        // Evict before sending a privacy-sensitive write, including writes whose outcome may be uncertain.
        await using var transaction = await db.Database.BeginTransactionAsync(System.Data.IsolationLevel.Serializable, ct);
        var candidates = await db.Playlists.Where(playlist => playlist.PlaylistId == id)
            .Select(playlist => new { playlist.Id, playlist.PlaylistId }).ToListAsync(ct);
        // YouTube IDs are case-sensitive even when the database collation is not.
        var keys = candidates.Where(playlist => playlist.PlaylistId == id).Select(playlist => playlist.Id).ToArray();
        if (keys.Length > 0)
        {
            await db.Playlistvideos.Where(item => keys.Contains(item.PlaylistId)).ExecuteDeleteAsync(ct);
            await db.Playlists.Where(playlist => keys.Contains(playlist.Id)).ExecuteDeleteAsync(ct);
        }
        await transaction.CommitAsync(ct);
    }

    [HttpGet("playlists/{id}/items")]
    public Task<IActionResult> Items(string id, [FromQuery] string pageToken, CancellationToken ct) =>
        !PublicPlaylistReader.ValidIdentifier(id) || !ValidPageToken(pageToken) ? Invalid("Invalid playlist ID or page token.") :
        WithAccess(async token => await OwnedPlaylist(token, id, ct) is null ? Forbid() :
            Ok(await SendJson<YouTubeManagementPage<YouTubeManagedItem>, ManagedPlaylistPage<ManagedPlaylistItemDTO>>(
                token, HttpMethod.Get, "playlistItems", Page("snippet,contentDetails", pageToken, ("playlistId", id)),
                null, page => ManagedPlaylistMapper.Page(page, pageToken, item => ManagedPlaylistMapper.Item(item, id)), ct)), ct);

    [HttpPost("playlists/{id}/items")]
    public Task<IActionResult> AddItem(string id, VideoInput input, CancellationToken ct)
    {
        var videoId = ParseVideoId(input.VideoId);
        if (!PublicPlaylistReader.ValidIdentifier(id) || videoId is null)
            return Invalid("Enter a valid playlist ID and a YouTube video URL or 11-character ID.");
        return WithAccess(async token =>
        {
            if (await OwnedPlaylist(token, id, ct) is null) return Forbid();
            await InsertVideo(token, id, videoId, null, ct);
            return NoContent();
        }, ct);
    }

    public const int QueueExportLimit = 30;

    [HttpPost("queue-exports/{id}/items/{position:int}")]
    [EnableRateLimiting("queue-export-insert")]
    public Task<IActionResult> InsertQueueExportItem(string id, int position, VideoInput input, CancellationToken ct)
    {
        var videoId = ParseVideoId(input.VideoId);
        if (!PublicPlaylistReader.ValidIdentifier(id) || videoId is null || videoId != input.VideoId ||
            position < 0 || position >= QueueExportLimit)
            return Invalid("Use a valid playlist, video ID, and queue position within the 30-video limit.");
        return WithAccess(async token =>
        {
            if (await OwnedPlaylist(token, id, ct) is null) return Forbid();
            await InsertVideo(token, id, videoId, position, ct);
            return NoContent();
        }, ct);
    }

    private Task<object> InsertVideo(string token, string id, string videoId, int? position, CancellationToken ct)
    {
        var snippet = new Dictionary<string, object>
        {
            ["playlistId"] = id,
            ["resourceId"] = new { kind = "youtube#video", videoId }
        };
        if (position.HasValue) snippet["position"] = position.Value;
        return Send<object>(token, HttpMethod.Post, "playlistItems", new() { ["part"] = "snippet" }, new { snippet }, null, ct);
    }

    [HttpDelete("playlists/{id}/items/{itemId}")]
    public Task<IActionResult> RemoveItem(string id, string itemId, CancellationToken ct) =>
        !PublicPlaylistReader.ValidIdentifier(id) || !ManagedPlaylistMapper.ValidOpaque(itemId, 512) ? Invalid("Invalid playlist or item ID.") :
        WithAccess(async token =>
        {
            if (await OwnedPlaylist(token, id, ct) is null) return Forbid();
            var item = await SendJson<YouTubeManagementPage<YouTubeManagedItem>, YouTubeManagedItem>(token, HttpMethod.Get,
                "playlistItems", new() { ["part"] = "snippet", ["id"] = itemId }, null, First, ct);
            if (item?.Id != itemId || item.Snippet?.PlaylistId != id) return NotFound();
            await Send<object>(token, HttpMethod.Delete, "playlistItems", new() { ["id"] = itemId }, null, null, ct);
            return NoContent();
        }, ct);

    private Task<ManagedPlaylistDTO> WritePlaylist(string token, HttpMethod method, string expectedId, object body,
        CancellationToken ct) =>
        SendJson<YouTubeManagedPlaylist, ManagedPlaylistDTO>(token, method, "playlists", new() { ["part"] = "snippet,status" },
            body, payload =>
            {
                var playlist = ManagedPlaylistMapper.Playlist(payload);
                if (playlist.Title is null || playlist.Visibility is null ||
                    expectedId is not null && playlist.PlaylistId != expectedId) throw new JsonException();
                return playlist;
            }, ct);

    private async Task<YouTubeManagedPlaylist> OwnedPlaylist(string token, string id, CancellationToken ct, bool includeCount = false)
    {
        var playlist = await SendJson<YouTubeManagementPage<YouTubeManagedPlaylist>, YouTubeManagedPlaylist>(
            token, HttpMethod.Get, "playlists", new() { ["part"] = includeCount ? "snippet,status,contentDetails" : "snippet,status", ["id"] = id }, null, First, ct);
        if (playlist is null) return null;
        if (playlist.Id != id || string.IsNullOrWhiteSpace(playlist.Snippet?.ChannelId)) throw new JsonException();

        var channels = await SendJson<YouTubeManagementPage<YouTubeManagedChannel>, List<YouTubeManagedChannel>>(
            token, HttpMethod.Get, "channels", Page("id", null, ("mine", "true")), null,
            page => page?.Items ?? throw new JsonException(), ct);
        return channels.Any(channel => channel?.Id == playlist.Snippet.ChannelId) ? playlist : null;
    }

    private static T First<T>(YouTubeManagementPage<T> page) where T : class =>
        page?.Items switch
        {
            { Count: 0 } => null,
            { Count: 1 } when page.Items[0] is not null => page.Items[0],
            _ => throw new JsonException()
        };

    private async Task<IActionResult> WithAccess(Func<string, Task<IActionResult>> action, CancellationToken ct)
    {
        if (!google.Enabled) return ApiErrors.Result(HttpContext, 503, "youtube_unavailable", "YouTube management is currently unavailable.");
        var connection = await db.GoogleConnections.FindAsync([UserId], ct);
        if (connection?.YouTubeRefreshToken is null) return ApiErrors.Result(HttpContext, 409, "youtube_connection_required", "Connect YouTube to manage your playlists.");
        var reference = HttpContext.TraceIdentifier;
        ObjectResult Failure(int status, string code, string message) => ApiErrors.Result(HttpContext, status, code, message);
        var stage = "Google token refresh";
        try
        {
            var tokens = await google.Refresh(connection.YouTubeRefreshToken, ct);
            if (string.IsNullOrEmpty(tokens?.AccessToken))
            {
                logger.LogWarning("Google token refresh returned no access token. Reference {Reference}.", reference);
                return Failure(502, "youtube_grant_invalid", "Google did not return a YouTube access token. Try reconnecting YouTube.");
            }
            stage = "YouTube API";
            return await action(tokens.AccessToken);
        }
        catch (Exception error) when (error is InvalidGoogleGrantException or CryptographicException)
        {
            logger.LogWarning("YouTube grant could not be used ({ErrorType}). Reference {Reference}.",
                error.GetType().Name, reference);
            return Failure(409, "youtube_grant_invalid", "Reconnect YouTube to restore playlist access.");
        }
        catch (YouTubeApiException error)
        {
            logger.LogWarning("YouTube {Resource} returned {StatusCode} ({Reason}). Reference {Reference}.",
                error.Resource, (int)error.Status, error.Reason ?? "unknown", reference);
            return error.Reason switch
            {
                "youtubeSignupRequired" or "channelNotFound" =>
                    Failure(409, "youtube_channel_not_found", "YouTube could not find a channel for the selected account. Reconnect using the account that owns your playlists, or create a YouTube channel first."),
                "playlistOperationUnsupported" =>
                    Failure(400, "youtube_playlist_operation_unsupported", "YouTube does not support this action for this playlist."),
                "accessNotConfigured" or "SERVICE_DISABLED" =>
                    Failure(502, "youtube_api_disabled", "Enable YouTube Data API v3 in the Google Cloud project that owns your OAuth client."),
                "quotaExceeded" or "dailyLimitExceeded" =>
                    Failure(503, "youtube_quota_exceeded", "The YouTube API quota for this app has been reached. Try again later."),
                "insufficientPermissions" or "ACCESS_TOKEN_SCOPE_INSUFFICIENT" or "authorizationRequired" =>
                    Failure(409, "youtube_grant_invalid", "YouTube did not grant playlist access. Reconnect YouTube and allow the requested permissions."),
                _ when error.Status == HttpStatusCode.Unauthorized =>
                    Failure(409, "youtube_grant_invalid", "YouTube rejected the access token. Reconnect YouTube and select the channel that owns your playlists."),
                "rateLimitExceeded" or "userRateLimitExceeded" => Failure(429, "rate_limited", "YouTube is limiting requests. Try again later."),
                _ when error.Status == HttpStatusCode.TooManyRequests => Failure(429, "rate_limited", "YouTube is limiting requests. Try again later."),
                _ when error.Status == HttpStatusCode.NotFound => Failure(404, "not_found", "The YouTube resource no longer exists."),
                _ when error.Status == HttpStatusCode.Forbidden => Failure(403, "permission_denied", "YouTube denied access to this resource."),
                _ when error.Status == HttpStatusCode.BadRequest => Failure(400, "validation_failed", "YouTube rejected the request. Check the selected playlist and fields."),
                _ => Failure(502, "upstream_unavailable", "YouTube could not complete the request. Try again later.")
            };
        }
        catch (YouTubeWriteException error)
        {
            var code = error.Confirmed ? "youtube_write_confirmed" : "youtube_write_uncertain";
            logger.LogWarning("YouTube {Operation} outcome {Code} ({Status}). Reference {Reference}.",
                error.Operation, code, (int?)error.Status, reference);
            return Failure(502, code, error.Confirmed
                ? "YouTube saved the change, but its response could not be read. Refresh to see the current playlist."
                : "YouTube may have saved the change. Refresh to verify before submitting it again.");
        }
        catch (JsonException)
        {
            logger.LogWarning("{Stage} returned an invalid response. Reference {Reference}.", stage, reference);
            return Failure(502, "upstream_invalid_response", "Google or YouTube returned an invalid response. Try again later.");
        }
        catch (Exception error) when (error is HttpRequestException or IOException ||
            error is OperationCanceledException && !ct.IsCancellationRequested)
        {
            logger.LogWarning("{Stage} failed with {ErrorType}. Reference {Reference}.", stage, error.GetType().Name, reference);
            return Failure(502, "upstream_unavailable", "Could not reach Google or YouTube. Try again later.");
        }
    }

    private Task<TResult> SendJson<TSource, TResult>(string token, HttpMethod method, string resource,
        Dictionary<string, string> query, object body, Func<TSource, TResult> map, CancellationToken ct) =>
        Send<TResult>(token, method, resource, query, body,
            async (content, cancellation) => map(await content.ReadFromJsonAsync<TSource>(cancellationToken: cancellation)), ct);

    private async Task<T> Send<T>(string token, HttpMethod method, string resource,
        Dictionary<string, string> query, object body, Func<HttpContent, CancellationToken, Task<T>> read, CancellationToken ct)
    {
        using var request = new HttpRequestMessage(method, QueryHelpers.AddQueryString("https://www.googleapis.com/youtube/v3/" + resource, query));
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        if (body is not null) request.Content = JsonContent.Create(body);
        using var client = clients.CreateClient("YouTubeManagement");
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
        timeout.CancelAfter(TimeSpan.FromSeconds(30));
        var requestToken = timeout.Token;
        var write = method != HttpMethod.Get;
        var operation = method.Method + " " + resource;
        var confirmed = false;
        HttpStatusCode? status = null;
        try
        {
            using var response = await client.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, requestToken);
            status = response.StatusCode;
            if (!response.IsSuccessStatusCode)
            {
                if (write && ((int)status >= 500 || status == HttpStatusCode.RequestTimeout))
                    throw new YouTubeWriteException(operation, false, status);
                var reason = await ReadReason(response, requestToken);
                throw new YouTubeApiException(response.StatusCode, resource, reason);
            }

            confirmed = write;
            if (read is null) return default;
            if (response.StatusCode == HttpStatusCode.NoContent) throw new JsonException();
            return await read(response.Content, requestToken);
        }
        catch (Exception error) when (write &&
            (error is HttpRequestException or IOException or JsonException or OperationCanceledException))
        {
            throw new YouTubeWriteException(operation, confirmed, status);
        }
    }

    private static async Task<string> ReadReason(HttpResponseMessage response, CancellationToken ct)
    {
        try
        {
            var payload = await response.Content.ReadFromJsonAsync<JsonElement>(cancellationToken: ct);
            if (payload.ValueKind != JsonValueKind.Object || !payload.TryGetProperty("error", out var error) ||
                error.ValueKind != JsonValueKind.Object || !error.TryGetProperty("errors", out var errors) ||
                errors.ValueKind != JsonValueKind.Array) return null;
            foreach (var entry in errors.EnumerateArray())
            {
                if (entry.ValueKind != JsonValueKind.Object || !entry.TryGetProperty("reason", out var value) ||
                    value.ValueKind != JsonValueKind.String) continue;
                var reason = value.GetString();
                if (reason is "youtubeSignupRequired" or "channelNotFound" or "accessNotConfigured" or "SERVICE_DISABLED" or
                    "quotaExceeded" or "dailyLimitExceeded" or "insufficientPermissions" or "ACCESS_TOKEN_SCOPE_INSUFFICIENT" or
                    "authorizationRequired" or "rateLimitExceeded" or "userRateLimitExceeded" or "playlistOperationUnsupported") return reason;
            }
        }
        catch (Exception error) when (error is JsonException or IOException or HttpRequestException) { }
        return null;
    }

    private Task<IActionResult> Invalid(string message) =>
        Task.FromResult<IActionResult>(ApiErrors.Result(HttpContext, 400, "validation_failed", message));

    private static bool ValidPageToken(string value) => string.IsNullOrEmpty(value) || ManagedPlaylistMapper.ValidOpaque(value, 4096);

    private static string ParseVideoId(string input)
    {
        var id = input?.Trim();
        if (id is null || id.Length > 4096) return null;
        if (Uri.TryCreate(id, UriKind.Absolute, out var url) && url.Scheme is "https" or "http")
        {
            var parts = url.AbsolutePath.Split('/', StringSplitOptions.RemoveEmptyEntries);
            id = url.Host switch
            {
                "youtu.be" when parts.Length == 1 => parts[0],
                "youtube.com" or "www.youtube.com" or "m.youtube.com" =>
                    QueryHelpers.ParseQuery(url.Query).TryGetValue("v", out var video)
                        ? video.ToString()
                        : parts.Length == 2 && parts[0] is "shorts" or "live" or "embed" ? parts[1] : null,
                _ => null
            };
        }
        return id?.Length == 11 && PublicPlaylistReader.ValidIdentifier(id) ? id : null;
    }

    private sealed class YouTubeWriteException(string operation, bool confirmed, HttpStatusCode? status) : Exception
    {
        public string Operation { get; } = operation;
        public bool Confirmed { get; } = confirmed;
        public HttpStatusCode? Status { get; } = status;
    }
    private static Dictionary<string, string> Page(string part, string pageToken, (string Key, string Value) filter)
    {
        var query = new Dictionary<string, string> { ["part"] = part, ["maxResults"] = "50", [filter.Key] = filter.Value };
        if (!string.IsNullOrEmpty(pageToken)) query["pageToken"] = pageToken;
        return query;
    }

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
