using System.Net;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.WebUtilities;
using YTPlaylistSearcherWebApp.Models;
using static YTPlaylistSearcherWebApp.Models.PlaylistRetrievalOutcome;

namespace YTPlaylistSearcherWebApp.Repositories;

public sealed class PublicPlaylistReader(IConfiguration configuration, IHttpClientFactory clients)
{
    private const int MaxAttempts = 3;
    private const int PageSize = 50;
    private static readonly TimeSpan MaxRetryDelay = TimeSpan.FromSeconds(5);
    private static readonly TimeSpan AttemptTimeout = TimeSpan.FromSeconds(15);

    public static bool ValidIdentifier(string id) =>
        id is { Length: > 0 and <= 128 } && Regex.IsMatch(id, @"\A[A-Za-z0-9_-]+\z");

    public async Task<PublicPlaylistResult> Read(string id, CancellationToken ct)
    {
        List<YTVideo> items = [];
        PlaylistDetails details = null;
        var pages = 0;
        var completed = false;
        PublicPlaylistResult Failure(PlaylistRetrievalOutcome cause, HttpStatusCode? status = null,
            string reason = null, bool limit = false) =>
            new(cause != Cancelled && (items.Count > 0 || pages > 1 || limit || reason == "repeatedPageToken")
                ? Incomplete : cause, items, details, pages, completed, limit, cause, status, reason);

        if (ct.IsCancellationRequested) return Failure(Cancelled);
        if (!ValidIdentifier(id)) return Failure(InvalidIdentifier);

        var key = configuration["YTKey"];
        if (string.IsNullOrWhiteSpace(key)) return Failure(UpstreamRejected, reason: "missingApiKey");

        var limit = Math.Clamp(configuration.GetValue("PublicPlaylist:MaxPages", 120), 1, 500);
        using var client = clients.CreateClient("PublicPlaylist");
        using var deadline = CancellationTokenSource.CreateLinkedTokenSource(ct);
        deadline.CancelAfter(TimeSpan.FromMinutes(2));
        var token = deadline.Token;
        try
        {
            var metadata = await ReadResponse(client, key, "playlists", new() { ["part"] = "snippet", ["id"] = id }, token);
            if (metadata.Failure is { } metadataFailure)
                return Failure(metadataFailure, metadata.Status, metadata.Reason);

            var detailItems = Deserialize<YTGetPlaylistDetailsResponse>(metadata.Body)?.items;
            if (detailItems is { Count: 0 }) return Failure(Inaccessible, metadata.Status);
            if (detailItems is not { Count: 1 } || detailItems[0]?.id != id ||
                string.IsNullOrWhiteSpace(detailItems[0].snippet?.title) ||
                string.IsNullOrWhiteSpace(detailItems[0].snippet.channelTitle))
                return Failure(InvalidResponse, metadata.Status, "invalidMetadata");
            details = detailItems[0];

            var query = new Dictionary<string, string>
            {
                ["part"] = "snippet,contentDetails", ["playlistId"] = id, ["maxResults"] = PageSize.ToString(System.Globalization.CultureInfo.InvariantCulture)
            };
            var tokens = new HashSet<string>(StringComparer.Ordinal);
            var itemIds = new HashSet<string>(StringComparer.Ordinal);
            while (true)
            {
                token.ThrowIfCancellationRequested();
                pages++;
                var response = await ReadResponse(client, key, "playlistItems", query, token);
                if (response.Failure is { } failure) return Failure(failure, response.Status, response.Reason);

                var page = Deserialize<YTPlaylist>(response.Body);
                if (page?.items is null || page.items.Count() > PageSize || page.items.Any(item => !ValidItem(item, id) || !itemIds.Add(item.id)) ||
                    response.Body.TryGetProperty("nextPageToken", out var nextToken) &&
                    (nextToken.ValueKind != JsonValueKind.String || string.IsNullOrWhiteSpace(page.nextPageToken)))
                    return Failure(InvalidResponse, response.Status, "invalidPage");

                items.AddRange(page.items);
                if (page.nextPageToken is null)
                {
                    // A reported shortfall can signal a missing continuation token.
                    if (page.pageInfo?.totalResults > items.Count)
                        return Failure(Incomplete, response.Status, "missingPageToken");
                    completed = true;
                    return new(items.Count == 0 ? Empty : Complete, items, details, pages, completed,
                        Status: response.Status);
                }
                if (!tokens.Add(page.nextPageToken)) return Failure(InvalidResponse, response.Status, "repeatedPageToken");
                if (pages >= limit) return Failure(Incomplete, response.Status, "pageLimit", limit: true);
                query["pageToken"] = page.nextPageToken;
            }
        }
        catch (OperationCanceledException)
        {
            return ct.IsCancellationRequested ? Failure(Cancelled) : Failure(TemporaryFailure, reason: "retrievalTimeout");
        }
        catch (JsonException)
        {
            return Failure(InvalidResponse, HttpStatusCode.OK, "invalidPayload");
        }
    }

    private static bool ValidItem(YTVideo item, string playlistId) =>
        !string.IsNullOrWhiteSpace(item?.id) && item.snippet?.playlistId == playlistId &&
        !string.IsNullOrWhiteSpace(item.snippet.title) && item.snippet.publishedAt != default &&
        item.contentDetails?.videoId is { Length: 11 } id && ValidIdentifier(id);

    private static T Deserialize<T>(JsonElement body) => body.Deserialize<T>();

    private static async Task<Response> ReadResponse(HttpClient client, string key, string resource,
        Dictionary<string, string> query, CancellationToken ct)
    {
        var url = QueryHelpers.AddQueryString("https://youtube.googleapis.com/youtube/v3/" + resource, query);
        for (var attempt = 1; ; attempt++)
        {
            Response result;
            TimeSpan? retryAfter = null;
            using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
            timeout.CancelAfter(AttemptTimeout);
            try
            {
                using var request = new HttpRequestMessage(HttpMethod.Get, url);
                request.Headers.Add("X-Goog-Api-Key", key);
                using var response = await client.SendAsync(request, timeout.Token);
                var status = response.StatusCode;
                if (response.IsSuccessStatusCode)
                {
                    using var payload = await JsonDocument.ParseAsync(
                        await response.Content.ReadAsStreamAsync(timeout.Token), cancellationToken: timeout.Token);
                    return payload.RootElement.ValueKind == JsonValueKind.Object && !payload.RootElement.TryGetProperty("error", out _)
                        ? new(payload.RootElement.Clone(), Status: status)
                        : new(Failure: InvalidResponse, Status: status, Reason: "invalidJsonShape");
                }

                var retry = response.Headers.RetryAfter;
                retryAfter = retry?.Delta ?? (retry?.Date - DateTimeOffset.UtcNow);
                var reason = await ReadErrorReason(response, timeout.Token);
                result = new(Failure: Classify(status, reason), Status: status, Reason: reason);
            }
            catch (JsonException)
            {
                return new(Failure: InvalidResponse, Status: HttpStatusCode.OK, Reason: "invalidJson");
            }
            catch (HttpRequestException)
            {
                result = new(Failure: TemporaryFailure, Reason: "networkFailure");
            }
            catch (OperationCanceledException) when (!ct.IsCancellationRequested)
            {
                result = new(Failure: TemporaryFailure, Reason: "attemptTimeout");
            }

            var delay = retryAfter ?? TimeSpan.FromMilliseconds(250 * attempt);
            if (attempt == MaxAttempts || result.Failure is not (TemporaryFailure or RateLimited) || delay > MaxRetryDelay)
                return result;
            await Task.Delay(delay > TimeSpan.Zero ? delay : TimeSpan.Zero, ct);
        }
    }

    private static PlaylistRetrievalOutcome Classify(HttpStatusCode status, string reason) => reason switch
    {
        "quotaExceeded" or "dailyLimitExceeded" or "dailyLimitExceededUnreg" => QuotaExceeded,
        "rateLimitExceeded" or "userRateLimitExceeded" => RateLimited,
        "playlistNotFound" or "playlistItemsNotAccessible" or "playlistForbidden" or "playlistOperationUnsupported" => Inaccessible,
        "invalidPlaylistId" => InvalidIdentifier,
        _ when status == HttpStatusCode.TooManyRequests => RateLimited,
        _ when status == HttpStatusCode.NotFound => Inaccessible,
        _ when status == HttpStatusCode.RequestTimeout || (int)status >= 500 => TemporaryFailure,
        _ => UpstreamRejected
    };

    private static async Task<string> ReadErrorReason(HttpResponseMessage response, CancellationToken ct)
    {
        try
        {
            using var body = JsonDocument.Parse(await response.Content.ReadAsStringAsync(ct));
            if (body.RootElement.TryGetProperty("error", out var error) && error.TryGetProperty("errors", out var entries))
            {
                foreach (var entry in entries.EnumerateArray())
                {
                    if (!entry.TryGetProperty("reason", out var value)) continue;
                    var reason = value.GetString();
                    if (reason is "quotaExceeded" or "dailyLimitExceeded" or "dailyLimitExceededUnreg" or
                        "rateLimitExceeded" or "userRateLimitExceeded" or "playlistNotFound" or
                        "playlistItemsNotAccessible" or "playlistForbidden" or "playlistOperationUnsupported" or
                        "invalidPlaylistId" or "accessNotConfigured" or "keyInvalid")
                        return reason;
                }
            }
        }
        catch (Exception error) when (error is JsonException or InvalidOperationException)
        {
            // The HTTP status still classifies an unreadable error body.
        }
        return "unknown";
    }

    private sealed record Response(JsonElement Body = default, PlaylistRetrievalOutcome? Failure = null,
        HttpStatusCode? Status = null, string Reason = null);
}
