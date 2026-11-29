using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using System.Security.Claims;
using YTPlaylistSearcherWebApp.Data;
using YTPlaylistSearcherWebApp.DTOs;
using YTPlaylistSearcherWebApp.Models;
using YTPlaylistSearcherWebApp.Services;

namespace YTPlaylistSearcherWebApp.Controllers
{

    [ApiController]
    [Route("[controller]")]
    public class PlaylistController : ControllerBase
    {
        private readonly ILogger<PlaylistController> _logger;
        private readonly YTPSContext _context;
        private readonly IPlaylistService _playlistService;

        public PlaylistController(ILogger<PlaylistController> logger, YTPSContext context, IPlaylistService playlistService)
        {
            _logger = logger;
            _playlistService = playlistService;
            _context = context;
        }

        [HttpGet("GetPlaylistFromYT"), Authorize(Roles = "Admin, Trusted, Standard, Guest")]
        public Task<IActionResult> GetPlaylistFromYT([FromQuery] string playlistID, CancellationToken ct) =>
            LoadPublicPlaylist(playlistID, PlaylistLoadMode.Direct, ct);

        [HttpGet("GetPlaylist"), Authorize(Roles = "Admin, Trusted, Standard, Guest")]
        public Task<IActionResult> GetPlaylist([FromQuery] string playlistID, CancellationToken ct) =>
            LoadPublicPlaylist(playlistID, PlaylistLoadMode.Cached, ct);

        [HttpPost("RefreshPlaylist"), Authorize(Roles = "Admin, Trusted, Standard, Guest")]
        public Task<IActionResult> RefreshPlaylist([FromQuery] string playlistID, CancellationToken ct) =>
            LoadPublicPlaylist(playlistID, PlaylistLoadMode.Refresh, ct);

        private async Task<IActionResult> LoadPublicPlaylist(string playlistId, PlaylistLoadMode mode, CancellationToken ct)
        {
            var reference = HttpContext.TraceIdentifier;
            try
            {
                var load = await _playlistService.LoadPlaylist(_context, playlistId, mode, ct);
                var result = load.Retrieval;
                if (result is null) return Ok(load.Playlist);

                _logger.Log(result.IsComplete || result.Outcome == PlaylistRetrievalOutcome.Cancelled
                        ? LogLevel.Information : LogLevel.Warning,
                    "Public playlist {Operation} outcome {Outcome}; cause {Cause}; pages {Pages}; items {Items}; pagination completed {Completed}; page limit {Limit}; upstream status {Status}; reason {Reason}; cache preserved {CachePreserved}; reference {Reference}",
                    mode, result.Outcome, result.FailureCause, result.PagesRequested, result.Items.Count,
                    result.PaginationCompleted, result.LimitReached, (int?)result.Status, result.Reason, load.CachePreserved, reference);

                if (result.IsComplete) return Ok(load.Playlist);
                if (result.Outcome == PlaylistRetrievalOutcome.Cancelled) return StatusCode(499);

                var (status, message) = DescribeFailure(result);
                if (load.Playlist is not null)
                {
                    load.Playlist.RefreshWarning = "Showing cached results. " + message;
                    return Ok(load.Playlist);
                }
                return StatusCode(status, new { message, reference });
            }
            catch (OperationCanceledException) when (ct.IsCancellationRequested)
            {
                _logger.LogInformation("Public playlist {Operation} was cancelled. Reference {Reference}.", mode, reference);
                return StatusCode(499);
            }
            catch (Exception error)
            {
                _logger.LogError("Public playlist {Operation} failed with {ErrorType}. Reference {Reference}.",
                    mode, error.GetType().Name, reference);
                return StatusCode(500, new { message = "The app could not load the playlist. Try again.", reference });
            }
        }

        private static (int Status, string Message) DescribeFailure(PublicPlaylistResult result)
        {
            var (status, message) = (result.FailureCause ?? result.Outcome) switch
            {
                PlaylistRetrievalOutcome.InvalidIdentifier => (400, "Enter a valid YouTube playlist URL or ID."),
                PlaylistRetrievalOutcome.Inaccessible => (404, "This playlist was not found or is not accessible to public search."),
                PlaylistRetrievalOutcome.QuotaExceeded => (503, "The app has reached its YouTube API quota. Try again later."),
                PlaylistRetrievalOutcome.RateLimited => (429, "YouTube is limiting requests. Try again later."),
                PlaylistRetrievalOutcome.TemporaryFailure => (503, "YouTube is temporarily unavailable. Try again later."),
                PlaylistRetrievalOutcome.InvalidResponse => (502, "YouTube returned an invalid response. Try again later."),
                _ => (502, "The app could not retrieve this playlist from YouTube.")
            };

            if (result.LimitReached) return (502, "The playlist exceeds the current retrieval limit.");
            return result.Outcome == PlaylistRetrievalOutcome.Incomplete
                ? (status, "The playlist retrieval was incomplete. " + message)
                : (status, message);
        }
        [HttpGet("GetPlaylists"), Authorize(Roles = "Admin, Trusted, Standard, Guest")]
        public async Task<IActionResult> GetPlaylists()
        {
            try
            {
                var playlistDto = await _playlistService.GetPlaylists(_context);
                return Ok(playlistDto);
            }
            catch (Exception e)
            {
                _logger.LogError(e, "GetPlaylists");
                return BadRequest(e.Message + " " + e.InnerException);
            }
        }

        [HttpGet("GetSharedPosts"), Authorize(Roles = "Admin, Trusted, Standard, Guest")]
        public async Task<IActionResult> GetSharedPosts()
        {
            try
            {
                var username = User.Identity.Name;
                var playlistDto = await _playlistService.GetSharedPosts(_context, username);
                return Ok(playlistDto);
            }
            catch (Exception e)
            {
                _logger.LogError(e, "GetSharedPosts");
                return BadRequest(e.Message + " " + e.InnerException);
            }
        }

        [HttpPost("CreateSharedPost"), Authorize(Roles = "Admin, Trusted, Standard")]
        public async Task<IActionResult> CreateSharedPost([FromBody] CreateSharedPostModel sharedPostModel)
        {
            try
            {
                sharedPostModel.UserName = User.FindFirst(ClaimTypes.Name).Value;
                var postID = await _playlistService.CreateSharedPost(_context, sharedPostModel);
                return Ok(postID);
            }
            catch (Exception e)
            {
                _logger.LogError(e, "GetSharedPosts");
                return BadRequest(e.Message + " " + e.InnerException);
            }
        }

        [HttpPost("DeletePost"), Authorize(Roles = "Admin, Trusted, Standard")]
        public async Task<IActionResult> DeletePost([FromBody] int id)
        {
            try
            {
                var username = User.Identity.Name;
                var wasDeleted = await _playlistService.DeletePost(_context, id, username);
                return Ok(wasDeleted);
            }
            catch (Exception e)
            {
                _logger.LogError(e, "GetSharedPosts");
                return BadRequest(e.Message + " " + e.InnerException);
            }
        }

        [HttpPost("SearchVideos"), Authorize(Roles = "Admin, Trusted, Standard, Guest")]
        public async Task<IActionResult> SearchVideos([FromBody] AdvancedSearchRequestDTO searchRequest)
        {
            try
            {
                var searchResults = await _playlistService.SearchVideos(_context, searchRequest);
                return Ok(searchResults);
            }
            catch (Exception e)
            {
                _logger.LogError(e, "SearchVideos");
                return BadRequest(e.Message + " " + e.InnerException);
            }
        }

        [HttpGet("GetVideoComments/{videoID}"), Authorize(Roles = "Admin, Trusted, Standard, Guest")]
        public async Task<IActionResult> GetVideoDetails(int videoID)
        {
            try
            {
                var videoComments = await _playlistService.GetVideoComments(_context, videoID, User.FindFirst(ClaimTypes.Upn).Value);
                return Ok(videoComments);
            }
            catch (Exception e)
            {
                _logger.LogError(e, "GetVideoComments");
                return BadRequest(e.Message + " " + e.InnerException);
            }
        }

        [HttpPost("CreateComment"), Authorize(Roles = "Admin, Trusted, Standard, Guest")]
        public async Task<IActionResult> CreateComment([FromBody] VideoCommentDTO newComment)
        {
            try
            {
                newComment.User = new UserDTO { UserID = int.Parse(User.FindFirst(ClaimTypes.Upn).Value) };
                await _playlistService.CreateComment(_context, newComment);
                return Ok();
            }
            catch (Exception e)
            {
                _logger.LogError(e, "GetVideoComments");
                return BadRequest(e.Message + " " + e.InnerException);
            }
        }

        [HttpPost("DeleteComment"), Authorize(Roles = "Admin, Trusted, Standard, Guest")]
        public async Task<IActionResult> DeleteComment([FromBody] VideoCommentDTO newComment)
        {
            try
            {
                await _playlistService.DeleteComment(_context, newComment, int.Parse(User.FindFirst(ClaimTypes.Upn).Value));
                return Ok();
            }
            catch (Exception e)
            {
                _logger.LogError(e, "GetVideoComments");
                return BadRequest(e.Message + " " + e.InnerException);
            }
        }
    }
}
