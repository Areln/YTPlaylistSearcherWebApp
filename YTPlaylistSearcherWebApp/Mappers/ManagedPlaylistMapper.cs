using System.Globalization;
using System.Text.Json;
using YTPlaylistSearcherWebApp.DTOs;
using YTPlaylistSearcherWebApp.Models;
using YTPlaylistSearcherWebApp.Repositories;

namespace YTPlaylistSearcherWebApp.Mappers;

internal static class ManagedPlaylistMapper
{
    public static ManagedPlaylistPage<TOutput> Page<TSource, TOutput>(
        YouTubeManagementPage<TSource> source, string requestedToken, Func<TSource, TOutput> map)
    {
        if (source?.Items is null || source.Items.Count > 50)
            throw new JsonException();

        var next = source.NextPageToken;
        if (next is not null && !ValidOpaque(next, 4096))
            throw new JsonException();

        var total = Nonnegative(source.PageInfo?.TotalResults);
        var items = source.Items.Select(map).ToArray();
        return new(items, next, total, next is null && string.IsNullOrEmpty(requestedToken) && (total is null || total <= items.Length));
    }

    public static ManagedPlaylistDTO Playlist(YouTubeManagedPlaylist source)
    {
        if (!PublicPlaylistReader.ValidIdentifier(source?.Id))
            throw new JsonException();

        var snippet = source.Snippet;
        return new(source.Id, Nonblank(snippet?.Title), snippet?.Description, Visibility(source.Status?.PrivacyStatus),
            Thumbnails(snippet?.Thumbnails), Nonblank(snippet?.ChannelId), Nonblank(snippet?.ChannelTitle),
            Nonnegative(source.ContentDetails?.ItemCount), Date(snippet?.PublishedAt), Nonblank(snippet?.DefaultLanguage),
            Nonblank(source.Status?.PodcastStatus));
    }

    public static ManagedPlaylistItemDTO Item(YouTubeManagedItem source, string requestedPlaylistId)
    {
        if (!ValidOpaque(source?.Id, 512))
            throw new JsonException();

        var snippet = source.Snippet;
        var playlistId = Nonblank(snippet?.PlaylistId);
        if (playlistId is not null && !string.Equals(playlistId, requestedPlaylistId, StringComparison.Ordinal))
            throw new JsonException();

        var contentId = VideoId(source.ContentDetails?.VideoId);
        var resourceId = snippet?.ResourceId?.Kind is null or "youtube#video" ? VideoId(snippet?.ResourceId?.VideoId) : null;
        // Conflicting optional IDs cannot reliably identify the referenced video.
        var videoId = contentId is not null && resourceId is not null && contentId != resourceId
            ? null : contentId ?? resourceId;
        var title = Nonblank(snippet?.Title);
        var ownerId = Nonblank(snippet?.VideoOwnerChannelId);
        var placeholder = ownerId is null && Nonblank(snippet?.VideoOwnerChannelTitle) is null && (string.Equals(title, "Private video", StringComparison.OrdinalIgnoreCase) ||
            string.Equals(title, "Deleted video", StringComparison.OrdinalIgnoreCase));

        return new(source.Id, videoId, playlistId, Position(snippet?.Position), title, snippet?.Description,
            Thumbnails(snippet?.Thumbnails), ownerId, Nonblank(snippet?.VideoOwnerChannelTitle), Nonblank(snippet?.ChannelId),
            Date(snippet?.PublishedAt), Date(source.ContentDetails?.VideoPublishedAt), null,
            placeholder ? ManagedAvailability.Unavailable : ManagedAvailability.Unknown, playlistId is not null);
    }

    public static bool ValidOpaque(string value, int max) =>
        value is { Length: > 0 } && value.Length <= max && !value.Any(c => char.IsWhiteSpace(c) || char.IsControl(c));

    private static string VideoId(string value) => value?.Length == 11 && PublicPlaylistReader.ValidIdentifier(value) ? value : null;

    private static string Nonblank(string value) => string.IsNullOrWhiteSpace(value) ? null : value;

    private static int? Nonnegative(int? value) => value >= 0 ? value : null;

    private static int? Position(JsonElement? value) =>
        value is { ValueKind: JsonValueKind.Number } number && number.TryGetInt32(out var position)
            ? Nonnegative(position) : null;

    private static DateTimeOffset? Date(string value) =>
        value is { Length: >= 20 } && value[10] == 'T' && (value.EndsWith('Z') || value[^6] is '+' or '-') &&
        DateTimeOffset.TryParse(value, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out var date) ? date : null;

    private static ManagedVisibility? Visibility(string value) => value switch
    {
        "public" => ManagedVisibility.Public,
        "unlisted" => ManagedVisibility.Unlisted,
        "private" => ManagedVisibility.Private,
        _ => null
    };

    private static IReadOnlyDictionary<string, ManagedThumbnail> Thumbnails(Dictionary<string, YouTubeManagementThumbnail> source)
    {
        var thumbnails = new Dictionary<string, ManagedThumbnail>();
        if (source is null) return thumbnails;

        foreach (var (size, image) in source)
        {
            if (Uri.TryCreate(image?.Url, UriKind.Absolute, out var url) && url.Scheme == Uri.UriSchemeHttps)
                thumbnails[size] = new(image.Url, image.Width > 0 ? image.Width : null, image.Height > 0 ? image.Height : null);
        }
        return thumbnails;
    }
}
