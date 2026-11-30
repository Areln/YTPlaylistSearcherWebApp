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
                return ApiErrors.Result(HttpContext, status, FailureCode(result), message);
            }
            catch (OperationCanceledException) when (ct.IsCancellationRequested)
            {
                _logger.LogInformation("Public playlist {Operation} was cancelled. Reference {Reference}.", mode, reference);
                return StatusCode(499);
            }
        }

        private static string FailureCode(PublicPlaylistResult result) => result.Outcome switch
        {
            PlaylistRetrievalOutcome.Incomplete => "playlist_incomplete",
            PlaylistRetrievalOutcome.InvalidIdentifier => "validation_failed",
            PlaylistRetrievalOutcome.Inaccessible => "playlist_not_found",
            PlaylistRetrievalOutcome.QuotaExceeded => "youtube_quota_exceeded",
            PlaylistRetrievalOutcome.RateLimited => "rate_limited",
            PlaylistRetrievalOutcome.InvalidResponse => "upstream_invalid_response",
            _ => "upstream_unavailable"
        };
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
        private int UserId => int.Parse(User.FindFirstValue(ClaimTypes.Upn), System.Globalization.CultureInfo.InvariantCulture);
        private IActionResult Invalid(string message) => ApiErrors.Result(HttpContext, 400, "validation_failed", message);

        [HttpGet("GetPlaylists"), Authorize(Roles = "Admin, Trusted, Standard, Guest")]
        public async Task<IActionResult> GetPlaylists() => Ok(await _playlistService.GetPlaylists(_context));

        [HttpGet("GetSharedPosts"), Authorize(Roles = "Admin, Trusted, Standard, Guest")]
        public async Task<IActionResult> GetSharedPosts() => Ok(await _playlistService.GetSharedPosts(_context, UserId));

        [HttpPost("CreateSharedPost"), Authorize(Roles = "Admin, Trusted, Standard")]
        public async Task<IActionResult> CreateSharedPost(CreateSharedPostModel input, CancellationToken ct)
        {
            if (input.ContentID <= 0 || input.Type is not ("playlist" or "video"))
                return Invalid("Select a valid playlist or video to share.");
            return Ok(await _playlistService.CreateSharedPost(_context, input, UserId, ct));
        }

        [HttpPost("DeletePost"), Authorize(Roles = "Admin, Trusted, Standard")]
        public async Task<IActionResult> DeletePost([FromBody] int id, CancellationToken ct)
        {
            if (id <= 0) return Invalid("Select a valid post.");
            return await _playlistService.DeletePost(_context, id, UserId, ct)
                ? Ok(true) : ApiErrors.Result(HttpContext, 404);
        }

        [HttpPost("SearchVideos"), Authorize(Roles = "Admin, Trusted, Standard, Guest")]
        public async Task<IActionResult> SearchVideos(AdvancedSearchRequestDTO searchRequest) =>
            Ok(await _playlistService.SearchVideos(_context, searchRequest));

        [HttpGet("GetVideoComments/{videoID}"), Authorize(Roles = "Admin, Trusted, Standard, Guest")]
        public async Task<IActionResult> GetVideoDetails(int videoID)
        {
            if (videoID <= 0) return Invalid("Select a valid video.");
            return Ok(await _playlistService.GetVideoComments(_context, videoID, UserId));
        }

        [HttpPost("CreateComment"), Authorize(Roles = "Admin, Trusted, Standard, Guest")]
        public async Task<IActionResult> CreateComment(VideoCommentDTO input, CancellationToken ct)
        {
            var comment = input.Comment?.Trim();
            if (input.VideoId <= 0 || string.IsNullOrEmpty(comment) || comment.Length > 500)
                return Invalid("Select a valid video and enter a comment of 1–500 characters.");
            await _playlistService.CreateComment(_context, input.VideoId, comment, UserId, ct);
            return Ok();
        }

        [HttpPost("DeleteComment"), Authorize(Roles = "Admin, Trusted, Standard, Guest")]
        public async Task<IActionResult> DeleteComment(VideoCommentDTO input, CancellationToken ct)
        {
            if (input.Id <= 0) return Invalid("Select a valid comment.");
            return await _playlistService.DeleteComment(_context, input.Id, UserId, ct)
                ? Ok() : ApiErrors.Result(HttpContext, 404);
        }
    }
}
