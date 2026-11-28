#nullable enable
namespace YTPlaylistSearcherWebApp.Models;

public sealed class GoogleConnection
{
    public int UserId { get; set; }
    public string? Subject { get; set; }
    public string? YouTubeRefreshToken { get; set; }
}
