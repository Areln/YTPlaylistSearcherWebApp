#nullable enable
using System.Text.Json.Serialization;

namespace YTPlaylistSearcherWebApp.DTOs;

[JsonConverter(typeof(JsonStringEnumConverter<ManagedVisibility>))]
public enum ManagedVisibility
{
    [JsonStringEnumMemberName("public")] Public,
    [JsonStringEnumMemberName("unlisted")] Unlisted,
    [JsonStringEnumMemberName("private")] Private
}

[JsonConverter(typeof(JsonStringEnumConverter<ManagedAvailability>))]
public enum ManagedAvailability
{
    [JsonStringEnumMemberName("unknown")] Unknown,
    [JsonStringEnumMemberName("unavailable")] Unavailable
}

public sealed record ManagedThumbnail(string Url, int? Width, int? Height);

public sealed record ManagedPlaylistDTO(
    string PlaylistId, string? Title, string? Description, ManagedVisibility? Visibility,
    IReadOnlyDictionary<string, ManagedThumbnail> Thumbnails, string? OwnerChannelId, string? OwnerChannelTitle,
    int? VideoCount, DateTimeOffset? PublishedAt, string? DefaultLanguage, string? PodcastStatus);

public sealed record ManagedPlaylistItemDTO(
    string PlaylistItemId, string? VideoId, string? PlaylistId, int? Position,
    string? Title, string? Description, IReadOnlyDictionary<string, ManagedThumbnail> Thumbnails,
    string? VideoOwnerChannelId, string? VideoOwnerChannelTitle, string? AddedByChannelId,
    DateTimeOffset? AddedAt, DateTimeOffset? VideoPublishedAt, string? Duration,
    ManagedAvailability Availability, bool HasRemovalIdentity);

public sealed record ManagedPlaylistPage<T>(
    IReadOnlyList<T> Items, string? NextPageToken, int? TotalCount, bool IsComplete)
{
    public bool HasMore => NextPageToken is not null;
}
