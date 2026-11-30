using Microsoft.EntityFrameworkCore;
using System.Linq;
using YTPlaylistSearcherWebApp.Data;
using YTPlaylistSearcherWebApp.DTOs;
using YTPlaylistSearcherWebApp.Mappers;
using YTPlaylistSearcherWebApp.Models;
using YTPlaylistSearcherWebApp.Repositories;

namespace YTPlaylistSearcherWebApp.Services
{
    public class PlaylistService : IPlaylistService
    {
        private readonly IConfiguration _configuration;
        private readonly IPlaylistRepository _playlistRepository;
        private readonly PublicPlaylistReader _reader;

        public PlaylistService(IPlaylistRepository playlistRepository, IConfiguration configuration, PublicPlaylistReader reader)
        {
            _playlistRepository = playlistRepository;
            _configuration = configuration;
            _reader = reader;
        }

        public async Task<PlaylistLoadResult> LoadPlaylist(YTPSContext context, string playlistId,
            PlaylistLoadMode mode, CancellationToken ct)
        {
            if (!PublicPlaylistReader.ValidIdentifier(playlistId))
                return new(null, new(PlaylistRetrievalOutcome.InvalidIdentifier, [], null, 0));

            if (mode == PlaylistLoadMode.Direct)
            {
                var direct = await _reader.Read(playlistId, ct);
                return new(direct.IsComplete ? FromYouTube(direct) : null, direct);
            }

            var cached = await _playlistRepository.GetPlaylist(context, playlistId, ct, track: false);
            if (mode == PlaylistLoadMode.Refresh && cached is null)
                return new(null, new(PlaylistRetrievalOutcome.Inaccessible, [], null, 0));

            if (mode == PlaylistLoadMode.Cached && cached is not null &&
                cached.UpdatedDate.AddMinutes(_configuration.GetValue<int>("PlaylistRefreshTimeInMinutes")) >= DateTime.UtcNow)
                return new(ToSearchDto(cached), null);

            var result = await _reader.Read(playlistId, ct);
            if (!result.IsComplete)
            {
                var fallback = mode == PlaylistLoadMode.Cached && cached is not null &&
                    result.Outcome != PlaylistRetrievalOutcome.Cancelled ? ToSearchDto(cached) : null;
                return new(fallback, result, CachePreserved: cached is not null);
            }

            ct.ThrowIfCancellationRequested();
            var source = FromYouTube(result);
            // Re-read inside the transaction so overlapping requests use current committed data.
            await using var transaction = await context.Database.BeginTransactionAsync(System.Data.IsolationLevel.Serializable, ct);
            var current = await _playlistRepository.GetPlaylist(context, playlistId, ct);
            if (cached is not null && current is null)
                throw new ApiOperationException(409, "cache_refresh_conflict", "The cached playlist changed during the request. Reload to check whether it is accessible.");
            if (current is not null && (cached is null || !SameCachedSnapshot(cached, current)))
            {
                if (mode == PlaylistLoadMode.Refresh)
                    throw new ApiOperationException(409, "cache_refresh_conflict", "The playlist was refreshed by another request. Reload to see the current results.");
                return new(ToSearchDto(current), null);
            }
            var playlist = current ?? new Playlist { PlaylistId = playlistId };
            await Reconcile(context, playlist, source, ct);
            if (current is null) context.Playlists.Add(playlist);

            // All membership, metadata and timestamp changes commit together in one EF save.
            await context.SaveChangesAsync(ct);
            await transaction.CommitAsync(ct);
            return new(ToSearchDto(playlist), result);
        }

        private static bool SameCachedSnapshot(Playlist before, Playlist current) =>
            before.UpdatedDate == current.UpdatedDate && before.PlaylistTitle == current.PlaylistTitle &&
            before.ChannelTitle == current.ChannelTitle &&
            before.Playlistvideos.Select(item => (item.VideoId, item.AddedDate)).ToHashSet()
                .SetEquals(current.Playlistvideos.Select(item => (item.VideoId, item.AddedDate)));

        private static PlaylistDTO FromYouTube(PublicPlaylistResult result) => new()
        {
            PlaylistID = result.Details.id,
            PlaylistTitle = result.Details.snippet.title,
            ChannelOwner = result.Details.snippet.channelTitle,
            Videos = result.Items
                .Where(item => !string.Equals(item.snippet.title, "private video", StringComparison.OrdinalIgnoreCase) &&
                    !string.Equals(item.snippet.title, "deleted video", StringComparison.OrdinalIgnoreCase))
                .Select(item => new VideoDTO
                {
                    VideoID = item.contentDetails.videoId,
                    Title = item.snippet.title,
                    ChannelTitle = item.snippet.videoOwnerChannelTitle,
                    Thumbnail = item.snippet.thumbnails?.high?.url,
                    AddedToPlaylistDate = item.snippet.publishedAt
                }).ToList()
        };

        private static PlaylistDTO ToSearchDto(Playlist playlist)
        {
            var dto = PlaylistMapper.MapToDTO(playlist);
            dto.Videos = dto.Videos.OrderByDescending(video => video.AddedToPlaylistDate).ToList();
            return dto;
        }

        private static async Task Reconcile(YTPSContext context, Playlist playlist, PlaylistDTO source, CancellationToken ct)
        {
            // The current join key represents one membership per video ID.
            var incoming = source.Videos.DistinctBy(item => item.VideoID)
                .ToDictionary(item => item.VideoID, StringComparer.Ordinal);
            var removed = playlist.Playlistvideos.Where(link => !incoming.ContainsKey(link.Video.VideoId)).ToList();
            foreach (var link in removed)
            {
                context.Playlistvideos.Remove(link);
                playlist.Playlistvideos.Remove(link);
            }

            foreach (var link in playlist.Playlistvideos)
            {
                if (incoming.Remove(link.Video.VideoId, out var item)) link.AddedDate = item.AddedToPlaylistDate;
            }

            if (incoming.Count > 0)
            {
                var ids = incoming.Keys.ToArray();
                var existing = await context.Videos.Where(video => ids.Contains(video.VideoId)).ToListAsync(ct);
                var byId = existing.ToLookup(video => video.VideoId, StringComparer.Ordinal);
                foreach (var item in incoming.Values)
                {
                    playlist.Playlistvideos.Add(new Playlistvideo
                    {
                        AddedDate = item.AddedToPlaylistDate,
                        Video = byId[item.VideoID].FirstOrDefault() ?? new Video
                        {
                            VideoId = item.VideoID, Title = item.Title,
                            ChannelTitle = item.ChannelTitle, Thumbnail = item.Thumbnail
                        }
                    });
                }
            }

            playlist.PlaylistTitle = source.PlaylistTitle;
            playlist.ChannelTitle = source.ChannelOwner;
            playlist.UpdatedDate = DateTime.UtcNow;
        }
        public Task<IEnumerable<PlaylistDTO>> GetPlaylists(YTPSContext _context)
        {
            return _playlistRepository.GetPlaylists(_context);
        }

        public async Task<IEnumerable<SharedPostDTO>> GetSharedPosts(YTPSContext context, int userId)
        {
            var posts = await _playlistRepository.GetSharedPosts(context);
            return posts.Select(post =>
            {
                var dto = PlaylistMapper.MapToDTO(post);
                dto.isOwned = post.UserId == userId;
                return dto;
            }).ToList();
        }

        public async Task<int> CreateSharedPost(YTPSContext context, CreateSharedPostModel input,
            int userId, CancellationToken ct)
        {
            var post = new Sharedpost { UserId = userId, Type = input.Type, CreatedDate = DateTime.Now };
            if (input.Type == "video")
            {
                var video = await context.Videos.FirstOrDefaultAsync(
                    row => row.Id == input.ContentID && row.Playlistvideos.Any(), ct);
                if (video is null) throw new ApiOperationException(404, "not_found", "The cached video was not found.");
                post.Content = video.Title;
                post.Thumbnail = video.Thumbnail;
                post.Link = video.VideoId;
            }
            else
            {
                var playlist = await context.Playlists.Include(row => row.Playlistvideos)
                    .ThenInclude(item => item.Video).FirstOrDefaultAsync(row => row.Id == input.ContentID, ct);
                if (playlist is null) throw new ApiOperationException(404, "not_found", "The cached playlist was not found.");
                post.Content = playlist.PlaylistTitle;
                post.Link = playlist.PlaylistId;
                // The legacy column permits 300 characters. Keep complete thumbnail URLs.
                var urls = new List<string>();
                var remaining = 300;
                foreach (var thumbnail in playlist.Playlistvideos.Select(item => item.Video.Thumbnail)
                    .Where(url => !string.IsNullOrWhiteSpace(url)).Distinct().Take(6))
                {
                    var length = thumbnail.Length + (urls.Count == 0 ? 0 : 1);
                    if (length > remaining) continue;
                    urls.Add(thumbnail);
                    remaining -= length;
                }
                post.Thumbnail = string.Join(',', urls);
            }
            context.Sharedposts.Add(post);
            await context.SaveChangesAsync(ct);
            return post.Id;
        }

        public async Task<bool> DeletePost(YTPSContext context, int id, int userId, CancellationToken ct) =>
            await context.Sharedposts.Where(post => post.Id == id && post.UserId == userId).ExecuteDeleteAsync(ct) > 0;
        public async Task<IEnumerable<VideoDTO>> SearchVideos(YTPSContext context, AdvancedSearchRequestDTO searchRequest)
        {
            var searchResults = await _playlistRepository.SearchVideos(context, searchRequest);
            var dtos = PlaylistMapper.MapToDTO(searchResults).ToList();
            return dtos.Take(100);
        }

        public async Task<IEnumerable<VideoCommentDTO>> GetVideoComments(YTPSContext context, int videoID, int userId)
        {
            var commentEntities = await _playlistRepository.GetVideoComments(context, videoID);
            var dtos = PlaylistMapper.MapToDTO(commentEntities);



            dtos = dtos.Select(x =>
            {
                if (x.UserId == userId)
                {
                    x.CanDelete = true;
                }
                return x;
            }).ToList();

            return dtos;
        }

        public async Task CreateComment(YTPSContext context, int videoId, string comment, int userId, CancellationToken ct)
        {
            if (!await context.Videos.AnyAsync(video => video.Id == videoId, ct))
                throw new ApiOperationException(404, "not_found", "The cached video was not found.");
            context.Videocomments.Add(new Videocomment
            {
                VideoId = videoId, UserId = userId, Comment = comment, CreatedDate = DateTime.Now
            });
            await context.SaveChangesAsync(ct);
        }

        public async Task<bool> DeleteComment(YTPSContext context, int id, int userId, CancellationToken ct) =>
            await context.Videocomments.Where(comment => comment.Id == id && comment.UserId == userId).ExecuteDeleteAsync(ct) > 0;
    }
    public interface IPlaylistService
    {
        Task<PlaylistLoadResult> LoadPlaylist(YTPSContext context, string playlistId, PlaylistLoadMode mode, CancellationToken ct);
        Task<IEnumerable<PlaylistDTO>> GetPlaylists(YTPSContext _context);
        Task<IEnumerable<SharedPostDTO>> GetSharedPosts(YTPSContext context, int userId);
        Task<int> CreateSharedPost(YTPSContext context, CreateSharedPostModel input, int userId, CancellationToken ct);
        Task<bool> DeletePost(YTPSContext context, int id, int userId, CancellationToken ct);
        Task<IEnumerable<VideoDTO>> SearchVideos(YTPSContext context, AdvancedSearchRequestDTO searchRequest);
        Task<IEnumerable<VideoCommentDTO>> GetVideoComments(YTPSContext context, int videoID, int userId);
        Task CreateComment(YTPSContext context, int videoId, string comment, int userId, CancellationToken ct);
        Task<bool> DeleteComment(YTPSContext context, int id, int userId, CancellationToken ct);
    }

    public enum PlaylistLoadMode { Direct, Cached, Refresh }

    public sealed record PlaylistLoadResult(PlaylistDTO Playlist, PublicPlaylistResult Retrieval, bool CachePreserved = false);
}
