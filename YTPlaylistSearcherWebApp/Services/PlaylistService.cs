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

            var cached = await _playlistRepository.GetPlaylist(context, playlistId, ct);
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
            var playlist = cached ?? new Playlist { PlaylistId = playlistId };
            await Reconcile(context, playlist, source, ct);
            if (cached is null) context.Playlists.Add(playlist);

            // All membership, metadata and timestamp changes commit together in one EF save.
            await context.SaveChangesAsync(ct);
            return new(ToSearchDto(playlist), result);
        }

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

        public async Task<IEnumerable<SharedPostDTO>> GetSharedPosts(YTPSContext _context, string username)
        {
            var result = await _playlistRepository.GetSharedPosts(_context);

            var dto = PlaylistMapper.MapToDTO(result).ToList();

            foreach (var item in dto)
            {
                if (item.userName == username)
                {
                    item.isOwned = true;
                }
            }

            return dto;
        }

        public async Task<int> CreateSharedPost(YTPSContext context, CreateSharedPostModel sharedPostModel)
        {
            string thumbnails = string.Empty;

            if (sharedPostModel.Type == "playlist")
            {
                var _thumbnails = await GetPlaylistThumbnails(context, sharedPostModel.ContentID);
                thumbnails = string.Join(',', _thumbnails);
            }

            var newPost = new Sharedpost
            {
                User = context.Users.Where(x => x.UserName == sharedPostModel.UserName).FirstOrDefault(),
                Content = sharedPostModel.Type == "video" ? context.Playlistvideos.Select(x => x.Video).Where(x => x.Id == sharedPostModel.ContentID).FirstOrDefault().Title : context.Playlists.Where(x => x.Id == sharedPostModel.ContentID).FirstOrDefault().PlaylistTitle,
                CreatedDate = DateTime.Now,
                Thumbnail = sharedPostModel.Type == "video" ? context.Playlistvideos.Select(x => x.Video).Where(x => x.Id == sharedPostModel.ContentID).FirstOrDefault().Thumbnail : thumbnails,
                Link = sharedPostModel.Type == "video" ? context.Playlistvideos.Select(x => x.Video).Where(x => x.Id == sharedPostModel.ContentID).FirstOrDefault().VideoId : context.Playlists.Where(x => x.Id == sharedPostModel.ContentID).FirstOrDefault().PlaylistId,
                Type = sharedPostModel.Type,
            };

            await _playlistRepository.AddSharedPost(context, newPost);
            await context.SaveChangesAsync();

            return newPost.Id;
        }

        public async Task<IEnumerable<string>> GetPlaylistThumbnails(YTPSContext context, int playlistID)
        {
            var temp = context.Playlists.Include(x => x.Playlistvideos)
                                            .ThenInclude(x => x.Video)
                                                .Where(x => x.Id == playlistID)
                                                .FirstOrDefault().Playlistvideos.Take(6).Select(x => x.Video.Thumbnail).AsEnumerable();
            return temp;
        }

        public async Task<bool> DeletePost(YTPSContext context, int id, string username)
        {
            var post = await _playlistRepository.GetPost(context, id);

            if (post.User.UserName == username)
            {
                context.Sharedposts.Remove(post);
                await context.SaveChangesAsync();

                return true;
            }

            return false;
        }

        public async Task<IEnumerable<VideoDTO>> SearchVideos(YTPSContext context, AdvancedSearchRequestDTO searchRequest)
        {
            var searchResults = await _playlistRepository.SearchVideos(context, searchRequest);
            var dtos = PlaylistMapper.MapToDTO(searchResults).ToList();
            return dtos.Take(100);
        }

        public async Task<IEnumerable<VideoCommentDTO>> GetVideoComments(YTPSContext context, int videoID, string value)
        {
            var commentEntities = await _playlistRepository.GetVideoComments(context, videoID);
            var dtos = PlaylistMapper.MapToDTO(commentEntities);

            var userID = int.Parse(value);

            dtos = dtos.Select(x =>
            {
                if (x.UserId == userID)
                {
                    x.CanDelete = true;
                }
                return x;
            }).ToList();

            return dtos;
        }

        public async Task CreateComment(YTPSContext context, VideoCommentDTO newComment)
        {
            var entity = PlaylistMapper.MapToModel(newComment);
            entity.User = await context.Users.FirstOrDefaultAsync(x => x.Id == newComment.User.UserID) ?? throw new Exception("User Not Found!");
            await _playlistRepository.AddComment(context, entity);
            await context.SaveChangesAsync();
        }

        public async Task DeleteComment(YTPSContext context, VideoCommentDTO newComment, int userID)
        {
            var entity = await context.Videocomments.FirstOrDefaultAsync(x => x.Id == newComment.Id && x.UserId == userID);

            if (entity == null)
                throw new Exception("Comment not found!");

            context.Remove(entity);

            await context.SaveChangesAsync();
        }
    }

    public interface IPlaylistService
    {
        Task<PlaylistLoadResult> LoadPlaylist(YTPSContext context, string playlistId, PlaylistLoadMode mode, CancellationToken ct);
        Task<IEnumerable<PlaylistDTO>> GetPlaylists(YTPSContext _context);
        Task<IEnumerable<SharedPostDTO>> GetSharedPosts(YTPSContext _context, string username);
        Task<int> CreateSharedPost(YTPSContext context, CreateSharedPostModel sharedPostModel);
        Task<bool> DeletePost(YTPSContext context, int id, string username);
        Task<IEnumerable<VideoDTO>> SearchVideos(YTPSContext context, AdvancedSearchRequestDTO searchRequest);
        Task<IEnumerable<VideoCommentDTO>> GetVideoComments(YTPSContext context, int videoID, string value);
        Task CreateComment(YTPSContext context, VideoCommentDTO newComment);
        Task DeleteComment(YTPSContext context, VideoCommentDTO newComment, int userID);
    }

    public enum PlaylistLoadMode { Direct, Cached, Refresh }

    public sealed record PlaylistLoadResult(PlaylistDTO Playlist, PublicPlaylistResult Retrieval, bool CachePreserved = false);
}
