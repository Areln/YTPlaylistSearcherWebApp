using System.Text.Json;

namespace YTPlaylistSearcherWebApp.Models;

internal sealed record YouTubeManagementPage<T>(List<T> Items, string NextPageToken, YouTubeManagementPageInfo PageInfo);
internal sealed record YouTubeManagementPageInfo(int? TotalResults);
internal sealed record YouTubeManagedPlaylist(string Id, YouTubeManagedPlaylistSnippet Snippet,
    YouTubeManagedPlaylistStatus Status, YouTubeManagedPlaylistDetails ContentDetails);
internal sealed record YouTubeManagedPlaylistSnippet(string Title, string Description, string ChannelId,
    string ChannelTitle, string PublishedAt, string DefaultLanguage, Dictionary<string, YouTubeManagementThumbnail> Thumbnails);
internal sealed record YouTubeManagedPlaylistStatus(string PrivacyStatus, string PodcastStatus);
internal sealed record YouTubeManagedPlaylistDetails(int? ItemCount);
internal sealed record YouTubeManagementThumbnail(string Url, int? Width, int? Height);
internal sealed record YouTubeManagedItem(string Id, YouTubeManagedItemSnippet Snippet, YouTubeManagedItemDetails ContentDetails);
internal sealed record YouTubeManagedItemSnippet(string PlaylistId, string Title, string Description, JsonElement Position,
    string ChannelId, string VideoOwnerChannelId, string VideoOwnerChannelTitle, string PublishedAt,
    YouTubeManagedResource ResourceId, Dictionary<string, YouTubeManagementThumbnail> Thumbnails);
internal sealed record YouTubeManagedResource(string Kind, string VideoId);
internal sealed record YouTubeManagedItemDetails(string VideoId, string VideoPublishedAt);
internal sealed record YouTubeManagedChannel(string Id);
