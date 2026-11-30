using System.Net;
using System.Text.Json;
using Microsoft.AspNetCore.WebUtilities;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Xunit;
using YTPlaylistSearcherWebApp.Data;
using YTPlaylistSearcherWebApp.Models;
using YTPlaylistSearcherWebApp.Repositories;
using YTPlaylistSearcherWebApp.Services;
using static YTPlaylistSearcherWebApp.Models.PlaylistRetrievalOutcome;

namespace YTPlaylistSearcherWebApp.Tests;

public sealed class PublicPlaylistTests
{
    private const string PlaylistId = "PL-test";
    private const string ExistingVideo = "abcdefghijk";
    private const string NewVideo = "lmnopqrstuv";
    private static readonly DateTime OldDate = new(2024, 1, 1);
    private static readonly CancellationToken NoCancellation = CancellationToken.None;

    [Fact]
    public async Task SinglePageUsesDocumentedPageSizeAndKeepsKeyOutOfUrl()
    {
        var (reader, http) = Reader(Metadata(), Page(null, ExistingVideo));
        var result = await reader.Read(PlaylistId, NoCancellation);
        Assert.Equal(Complete, result.Outcome);
        Assert.True(result.PaginationCompleted);
        Assert.Equal(ExistingVideo, Assert.Single(result.Items).contentDetails.videoId);
        Assert.Equal("50", QueryHelpers.ParseQuery(http.Urls[1].Query)["maxResults"].ToString());
        Assert.All(http.Urls, url => Assert.DoesNotContain("test-api-key", url.ToString()));
    }

    [Fact]
    public async Task FollowsTokensEvenWhenTotalResultsSuggestsCompletion()
    {
        var (reader, http) = Reader(Metadata(), Page("A+=", ExistingVideo), Page(null, NewVideo));
        var result = await reader.Read(PlaylistId, NoCancellation);
        Assert.Equal(Complete, result.Outcome);
        Assert.Equal(2, result.PagesRequested);
        Assert.Equal(2, result.Items.Count);
        Assert.Equal("A+=", QueryHelpers.ParseQuery(http.Urls[2].Query)["pageToken"].ToString());
    }

    [Fact]
    public async Task TerminalPageReportingMoreItemsThanRetrievedIsIncomplete()
    {
        var (reader, _) = Reader(Metadata(), Json("""{"items":[],"pageInfo":{"totalResults":4}}"""));
        var result = await reader.Read(PlaylistId, NoCancellation);
        Assert.Equal(Incomplete, result.Outcome);
        Assert.Equal("missingPageToken", result.Reason);
        Assert.False(result.PaginationCompleted);
    }

    [Fact]
    public async Task EmptyPlaylistRequiresValidMetadataAndTerminalPage()
    {
        var (reader, _) = Reader(Metadata(), Page(null));
        var result = await reader.Read(PlaylistId, NoCancellation);
        Assert.Equal(Empty, result.Outcome);
        Assert.True(result.IsComplete);
    }

    [Fact]
    public async Task MissingPlaylistIsNotAnEmptyPlaylist()
    {
        var (reader, http) = Reader(Json("""{"items":[]}"""));
        Assert.Equal(Inaccessible, (await reader.Read(PlaylistId, NoCancellation)).Outcome);
        Assert.Single(http.Urls);
    }

    [Fact]
    public async Task InvalidIdentifierMakesNoCalls()
    {
        var (reader, http) = Reader();
        Assert.Equal(InvalidIdentifier, (await reader.Read("bad&id", NoCancellation)).Outcome);
        Assert.Empty(http.Urls);
    }

    [Fact]
    public async Task FirstPageFailureIsReportedWithoutRetry()
    {
        var (reader, http) = Reader(Metadata(), Error(HttpStatusCode.NotFound, "playlistNotFound"));
        var result = await reader.Read(PlaylistId, NoCancellation);
        Assert.Equal(Inaccessible, result.Outcome);
        Assert.False(result.PaginationCompleted);
        Assert.Equal(2, http.Urls.Count);
    }

    [Theory]
    [InlineData(false, Inaccessible)]
    [InlineData(true, InvalidResponse)]
    public async Task FaultAfterFirstPagePreservesOnlyValidatedItems(bool malformed, PlaylistRetrievalOutcome cause)
    {
        var (reader, _) = Reader(Metadata(), Page("next", ExistingVideo),
            malformed ? Json("""{"items":[null]}""") : Error(HttpStatusCode.NotFound, "playlistNotFound"));
        var result = await reader.Read(PlaylistId, NoCancellation);
        Assert.Equal(Incomplete, result.Outcome);
        Assert.Equal(cause, result.FailureCause);
        Assert.False(result.PaginationCompleted);
        Assert.Single(result.Items);
    }

    [Fact]
    public async Task InvalidMetadataPreventsPlaylistPublication()
    {
        var (reader, http) = Reader(Json("""{"items":[{"id":"PL-test","snippet":{"title":"name"}}]}"""));
        Assert.Equal(InvalidResponse, (await reader.Read(PlaylistId, NoCancellation)).Outcome);
        Assert.Single(http.Urls);
    }

    [Fact]
    public async Task RepeatedTokenStopsRetrieval()
    {
        var (reader, http) = Reader(Metadata(), Page("next", ExistingVideo), Page("next", NewVideo));
        var result = await reader.Read(PlaylistId, NoCancellation);
        Assert.Equal(Incomplete, result.Outcome);
        Assert.Equal("repeatedPageToken", result.Reason);
        Assert.Equal(3, http.Urls.Count);
    }

    [Fact]
    public async Task PageLimitIsIncompleteOnlyIfAnotherPageExists()
    {
        var config = Configuration(1);
        var http = new Responses(Metadata(), Page("next", ExistingVideo), Metadata(), Page(null, ExistingVideo));
        var reader = new PublicPlaylistReader(config, http);
        var limited = await reader.Read(PlaylistId, NoCancellation);
        Assert.Equal(Incomplete, limited.Outcome);
        Assert.True(limited.LimitReached);
        Assert.Equal(Complete, (await reader.Read(PlaylistId, NoCancellation)).Outcome);
    }

    [Fact]
    public async Task CancellationDuringAnUpstreamRequestIsAnExplicitOutcome()
    {
        using var cancel = new CancellationTokenSource();
        var (reader, http) = Reader(Metadata());
        http.OnSend = ct =>
        {
            if (http.Urls.Count != 2) return;
            cancel.Cancel();
            ct.ThrowIfCancellationRequested();
        };
        var result = await reader.Read(PlaylistId, cancel.Token);
        Assert.Equal(Cancelled, result.Outcome);
        Assert.Equal(2, http.Urls.Count);
    }

    [Fact]
    public async Task QuotaExhaustionIsNeverRetried()
    {
        var (reader, http) = Reader(Metadata(), Error(HttpStatusCode.Forbidden, "quotaExceeded"));
        Assert.Equal(QuotaExceeded, (await reader.Read(PlaylistId, NoCancellation)).Outcome);
        Assert.Equal(2, http.Urls.Count);
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task TransientFailuresRetryUpToThreeAttempts(bool recovers)
    {
        var (reader, http) = Reader(Metadata(), Transient(), Transient(),
            recovers ? Page(null, ExistingVideo) : Transient());
        var result = await reader.Read(PlaylistId, NoCancellation);
        Assert.Equal(recovers ? Complete : TemporaryFailure, result.Outcome);
        Assert.Equal(4, http.Urls.Count);
        Assert.Equal(1, result.PagesRequested);
    }

    [Fact]
    public async Task LongRetryAfterDoesNotCauseAnEarlyRetry()
    {
        var response = Error(HttpStatusCode.TooManyRequests, "rateLimitExceeded");
        response.Headers.RetryAfter = new(TimeSpan.FromSeconds(60));
        var (reader, http) = Reader(Metadata(), response);
        Assert.Equal(RateLimited, (await reader.Read(PlaylistId, NoCancellation)).Outcome);
        Assert.Equal(2, http.Urls.Count);
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task CompleteRefreshUpdatesMetadataAndOnlyReconcilesMemberships(bool empty)
    {
        await using var db = await Database();
        await Seed(db);
        var (reader, _) = Reader(Metadata(), empty ? Page(null) : Page(null, NewVideo, NewVideo));
        var result = await Service(reader).LoadPlaylist(db, PlaylistId, PlaylistLoadMode.Refresh, NoCancellation);
        Assert.Equal(empty ? Empty : Complete, result.Retrieval.Outcome);
        db.ChangeTracker.Clear();
        var playlist = await new PlaylistRepository().GetPlaylist(db, PlaylistId, NoCancellation);
        Assert.Equal("New title", playlist.PlaylistTitle);
        Assert.True(playlist.UpdatedDate > OldDate);
        Assert.Equal(empty ? Array.Empty<string>() : [NewVideo], playlist.Playlistvideos.Select(link => link.Video.VideoId));
        var retained = Assert.Single(await db.Videos.Include(video => video.Playlistvideos).Include(video => video.Videocomments)
            .Where(video => video.VideoId == ExistingVideo).ToListAsync());
        Assert.Single(retained.Playlistvideos);
        Assert.Single(retained.Videocomments);
    }

    [Theory]
    [InlineData(false, PlaylistLoadMode.Refresh)]
    [InlineData(true, PlaylistLoadMode.Refresh)]
    [InlineData(true, PlaylistLoadMode.Cached)]
    public async Task FailedRefreshLeavesTimestampMetadataAndMembershipUntouched(bool incomplete, PlaylistLoadMode mode)
    {
        await using var db = await Database();
        await Seed(db);
        var error = Error(HttpStatusCode.NotFound, "playlistNotFound");
        var (reader, _) = incomplete ? Reader(Metadata(), Page("next", NewVideo), error) : Reader(Metadata(), error);
        var result = await Service(reader).LoadPlaylist(db, PlaylistId, mode, NoCancellation);
        Assert.Equal(incomplete ? Incomplete : Inaccessible, result.Retrieval.Outcome);
        Assert.True(result.CachePreserved);
        Assert.Equal(mode == PlaylistLoadMode.Cached, result.Playlist is not null);
        db.ChangeTracker.Clear();
        var playlist = await new PlaylistRepository().GetPlaylist(db, PlaylistId, NoCancellation);
        Assert.Equal(OldDate, playlist.UpdatedDate);
        Assert.Equal("Old title", playlist.PlaylistTitle);
        Assert.Equal(ExistingVideo, Assert.Single(playlist.Playlistvideos).Video.VideoId);
        Assert.Equal(1, await db.Videos.CountAsync());
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task FailedInitialImportLeavesNothingForDiscovery(bool incomplete)
    {
        await using var db = await Database();
        var error = Error(HttpStatusCode.NotFound, "playlistNotFound");
        var (reader, _) = incomplete ? Reader(Metadata(), Page("next", NewVideo), error) : Reader(Metadata(), error);
        var result = await Service(reader).LoadPlaylist(db, PlaylistId, PlaylistLoadMode.Cached, NoCancellation);
        Assert.Null(result.Playlist);
        Assert.Empty(await db.Playlists.ToListAsync());
        Assert.Empty(await db.Videos.ToListAsync());
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task CompleteInitialImportReturnsPersistedPlaylistIncludingEmpty(bool empty)
    {
        await using var db = await Database();
        var (reader, _) = Reader(Metadata(), empty ? Page(null) : Page(null, NewVideo));
        var response = await Service(reader).LoadPlaylist(db, PlaylistId, PlaylistLoadMode.Cached, NoCancellation);
        Assert.True(response.Playlist.ID > 0);
        Assert.Equal(empty ? 0 : 1, await db.Playlistvideos.CountAsync());
        Assert.Equal(empty ? Empty : Complete, response.Retrieval.Outcome);
    }

    internal static async Task<YTPSContext> Database()
    {
        var db = new YTPSContext(new DbContextOptionsBuilder<YTPSContext>().UseSqlite("Data Source=:memory:").Options);
        await db.Database.OpenConnectionAsync();
        var connection = (SqliteConnection)db.Database.GetDbConnection();
        connection.CreateCollation("utf8mb4_0900_ai_ci", StringComparer.OrdinalIgnoreCase.Compare);
        await db.Database.EnsureCreatedAsync();
        return db;
    }

    internal static async Task Seed(YTPSContext db)
    {
        var video = new Video { VideoId = ExistingVideo, Title = "Referenced video" };
        db.Playlists.AddRange(
            new Playlist { PlaylistId = PlaylistId, PlaylistTitle = "Old title", UpdatedDate = OldDate, Playlistvideos = [new() { Video = video }] },
            new Playlist { PlaylistId = "PL-other", UpdatedDate = OldDate, Playlistvideos = [new() { Video = video }] });
        var author = new User
        {
            UserName = "test-user",
            RoleNavigation = new Role { RoleName = "Standard" },
            AccountStatusNavigation = new Accountstatus { StatusName = "Active" },
            AuthenticationNavigation = new Userauthentication { Password = "unused", PasswordSalt = "unused" }
        };
        db.Videocomments.Add(new Videocomment { Video = video, User = author, Comment = "Preserve this comment" });
        await db.SaveChangesAsync();
    }

    private static PlaylistService Service(PublicPlaylistReader reader) => new(new PlaylistRepository(), Configuration(), reader);

    private static IConfiguration Configuration(int maxPages = 120) => new ConfigurationBuilder()
        .AddInMemoryCollection(new Dictionary<string, string>
        {
            ["YTKey"] = "test-api-key", ["PublicPlaylist:MaxPages"] = maxPages.ToString()
        }).Build();

    private static (PublicPlaylistReader Reader, Responses Http) Reader(params HttpResponseMessage[] responses)
    {
        var http = new Responses(responses);
        return (new PublicPlaylistReader(Configuration(), http), http);
    }

    private static HttpResponseMessage Metadata() =>
        Json("""{"items":[{"id":"PL-test","snippet":{"title":"New title","channelTitle":"Channel"}}]}""");

    private static HttpResponseMessage Page(string nextToken, params string[] ids)
    {
        var body = new Dictionary<string, object>
        {
            ["pageInfo"] = new { totalResults = 0 },
            ["items"] = ids.Select((id, index) => new
            {
                id = $"{id}-{nextToken}-{index}",
                snippet = new { title = id, publishedAt = "2025-04-01T00:00:00Z", playlistId = PlaylistId },
                contentDetails = new { videoId = id }
            })
        };
        if (nextToken is not null) body["nextPageToken"] = nextToken;
        return Json(JsonSerializer.Serialize(body));
    }

    private static HttpResponseMessage Transient()
    {
        var response = Error(HttpStatusCode.ServiceUnavailable, "backendError");
        response.Headers.RetryAfter = new(TimeSpan.Zero);
        return response;
    }

    private static HttpResponseMessage Error(HttpStatusCode status, string reason) =>
        Json(JsonSerializer.Serialize(new { error = new { errors = new[] { new { reason } } } }), status);

    private static HttpResponseMessage Json(string body, HttpStatusCode status = HttpStatusCode.OK) =>
        new(status) { Content = new StringContent(body) };

    private sealed class Responses(params HttpResponseMessage[] responses) : HttpMessageHandler, IHttpClientFactory
    {
        private readonly Queue<HttpResponseMessage> _responses = new(responses);
        public List<Uri> Urls { get; } = [];
        public Action<CancellationToken> OnSend { get; set; }

        public HttpClient CreateClient(string name) => new(this, disposeHandler: false);

        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            Urls.Add(request.RequestUri);
            Assert.Equal("test-api-key", Assert.Single(request.Headers.GetValues("X-Goog-Api-Key")));
            OnSend?.Invoke(cancellationToken);
            return Task.FromResult(_responses.Dequeue());
        }
    }
}
