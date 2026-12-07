using System.Text.Json;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using YTPlaylistSearcherWebApp.Services;

namespace YTPlaylistSearcherWebApp.Controllers;

[ApiController]
[Authorize]
[EnableRateLimiting("playback")]
[Route("playback")]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class PlaybackController(IConfiguration configuration, IHttpClientFactory clients) : ControllerBase
{
    [HttpGet("eligibility/{id}")]
    public async Task<IActionResult> Eligibility(string id, CancellationToken ct)
    {
        if (id.Length != 11 || !id.All(ch => char.IsAsciiLetterOrDigit(ch) || ch is '-' or '_'))
            return ApiErrors.Result(HttpContext, 400, "validation_failed", "Invalid YouTube video ID.");

        var key = configuration["YTKey"];
        if (string.IsNullOrWhiteSpace(key)) return Unknown();

        using var deadline = CancellationTokenSource.CreateLinkedTokenSource(ct);
        deadline.CancelAfter(TimeSpan.FromSeconds(10));
        using var request = new HttpRequestMessage(HttpMethod.Get, "https://www.googleapis.com/youtube/v3/videos?part=status&id=" + id);
        request.Headers.Add("X-Goog-Api-Key", key);
        using var client = clients.CreateClient("PublicPlaylist");
        try
        {
            using var response = await client.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, deadline.Token);
            if (!response.IsSuccessStatusCode) return Unknown();

            await using var stream = await response.Content.ReadAsStreamAsync(deadline.Token);
            using var result = await JsonDocument.ParseAsync(stream, cancellationToken: deadline.Token);
            return Ok(new { eligible = AllowsEmbedding(result.RootElement, id) });
        }
        catch (Exception error) when (error is HttpRequestException or IOException or JsonException ||
            error is OperationCanceledException && !ct.IsCancellationRequested)
        {
            return Unknown();
        }
    }

    internal static bool AllowsEmbedding(JsonElement root, string id) =>
        root.ValueKind == JsonValueKind.Object && root.TryGetProperty("items", out var items) &&
        items.ValueKind == JsonValueKind.Array && items.GetArrayLength() == 1 &&
        items[0].ValueKind == JsonValueKind.Object &&
        items[0].TryGetProperty("id", out var videoId) && videoId.ValueKind == JsonValueKind.String && videoId.GetString() == id &&
        items[0].TryGetProperty("status", out var status) && status.ValueKind == JsonValueKind.Object &&
        status.TryGetProperty("madeForKids", out var kids) && kids.ValueKind == JsonValueKind.False &&
        status.TryGetProperty("embeddable", out var embeddable) && embeddable.ValueKind == JsonValueKind.True;

    private ObjectResult Unknown() =>
        ApiErrors.Result(HttpContext, 503, "playback_check_unavailable", "YouTube playback eligibility could not be verified.");
}
