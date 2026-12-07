using System.Net;
using System.Security.Claims;
using System.Text.Json;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Infrastructure;
using Microsoft.AspNetCore.Mvc.ModelBinding;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;
using Xunit;
using YTPlaylistSearcherWebApp.Controllers;
using YTPlaylistSearcherWebApp.DTOs;
using YTPlaylistSearcherWebApp.Models;
using YTPlaylistSearcherWebApp.Repositories;
using YTPlaylistSearcherWebApp.Services;

namespace YTPlaylistSearcherWebApp.Tests;

public sealed class OperationIntegrityTests
{
    [Theory]
    [InlineData(401, "authentication_required")]
    [InlineData(403, "permission_denied")]
    [InlineData(429, "rate_limited")]
    public async Task EmptyFrameworkErrorsUseProblemDetails(int status, string code)
    {
        var context = Context();
        await ApiErrors.Handle(context, () =>
        {
            context.Response.StatusCode = status;
            return Task.CompletedTask;
        }, NullLogger.Instance);
        Assert.Equal("application/problem+json", context.Response.ContentType);
        using var problem = await ReadBody(context);
        Assert.Equal(code, problem.RootElement.GetProperty("code").GetString());
        Assert.Equal("test-reference", problem.RootElement.GetProperty("reference").GetString());
        Assert.Equal(status, problem.RootElement.GetProperty("status").GetInt32());
    }

    [Fact]
    public async Task UnexpectedExceptionReturnsSafeReferenceAndNoExceptionMessage()
    {
        var context = Context();
        await ApiErrors.Handle(context, () => throw new InvalidOperationException("server-only-credential"), NullLogger.Instance);
        using var problem = await ReadBody(context);
        Assert.Equal(500, context.Response.StatusCode);
        Assert.Equal("internal_error", problem.RootElement.GetProperty("code").GetString());
        Assert.DoesNotContain("server-only-credential", problem.RootElement.GetRawText());
    }

    [Fact]
    public async Task ConcurrencyExceptionsAreConflicts()
    {
        var context = Context();
        await ApiErrors.Handle(context, () => throw new DbUpdateConcurrencyException("private SQL"), NullLogger.Instance);
        using var problem = await ReadBody(context);
        Assert.Equal(409, context.Response.StatusCode);
        Assert.Equal("conflict", problem.RootElement.GetProperty("code").GetString());
        Assert.DoesNotContain("private SQL", problem.RootElement.GetRawText());
    }

    [Fact]
    public void ModelBindingErrorsRetainFieldsButDoNotExposePayloadValues()
    {
        var modelState = new ModelStateDictionary();
        modelState.AddModelError("videoId", "raw value or internal error");
        var action = new ActionContext(Context(), new(), new(), modelState);
        var result = Assert.IsType<ObjectResult>(ApiErrors.Validation(action));
        var problem = Assert.IsType<ProblemDetails>(result.Value);
        Assert.Equal("validation_failed", problem.Extensions["code"]);
        var fields = Assert.IsType<Dictionary<string, string[]>>(problem.Extensions["errors"]);
        Assert.Equal("A required value is missing or invalid.", Assert.Single(fields["videoId"]));
    }

    [Fact]
    public async Task CommunityMutationsValidateReferencesAndPreserveOtherUsersData()
    {
        await using var db = await PublicPlaylistTests.Database();
        await PublicPlaylistTests.Seed(db);
        var author = await db.Users.SingleAsync();
        var comment = await db.Videocomments.SingleAsync();
        var playlist = await db.Playlists.FirstAsync();
        var service = new PlaylistService(new PlaylistRepository(), new ConfigurationBuilder().Build(), null);
        var postId = await service.CreateSharedPost(db, new CreateSharedPostModel { Type = "playlist", ContentID = playlist.Id }, author.Id, default);
        var controller = new PlaylistController(NullLogger<PlaylistController>.Instance, db, service)
            { ControllerContext = new() { HttpContext = Context(author.Id + 1) } };

        Assert.Equal(404, Assert.IsType<ObjectResult>(await controller.DeletePost(postId, default)).StatusCode);
        Assert.Equal(404, Assert.IsType<ObjectResult>(await controller.DeleteComment(new() { Id = comment.Id }, default)).StatusCode);
        Assert.Equal(400, Assert.IsType<ObjectResult>(await controller.CreateComment(new() { VideoId = comment.VideoId, Comment = " " }, default)).StatusCode);
        Assert.Equal(400, Assert.IsType<ObjectResult>(await controller.CreateSharedPost(new() { Type = "unknown", ContentID = playlist.Id }, default)).StatusCode);
        Assert.Equal(404, (await Assert.ThrowsAsync<ApiOperationException>(() =>
            service.CreateComment(db, int.MaxValue, "Missing video", author.Id, default))).Status);
        Assert.Equal(1, await db.Sharedposts.CountAsync());
        Assert.Equal(1, await db.Videocomments.CountAsync());
        Assert.True(await service.DeletePost(db, postId, author.Id, default));
        Assert.True(await service.DeleteComment(db, comment.Id, author.Id, default));
        Assert.Equal(1, await db.Videos.CountAsync());
    }

    [Fact]
    public async Task RegistrationChecksExistingEmailBeforeCreatingAccount()
    {
        await using var db = await PublicPlaylistTests.Database();
        await PublicPlaylistTests.Seed(db);
        var existing = await db.Users.SingleAsync();
        existing.Email = "existing@example.test";
        await db.SaveChangesAsync();
        var service = new LoginService(new LoginRepository(), new PasswordHasher<User>());
        var context = Context();
        var controller = new LoginController(db, service, new BrowserSessionIssuer(db, service))
            { ControllerContext = new() { HttpContext = context } };

        var result = Assert.IsType<ObjectResult>(await controller.Register(
            new() { UserName = "another-user", Email = existing.Email, Password = "example password" }, default));
        Assert.Equal(409, result.StatusCode);
        Assert.Equal("account_conflict", Assert.IsType<ProblemDetails>(result.Value).Extensions["code"]);
        Assert.Equal(1, await db.Users.CountAsync());
        Assert.Equal(0, context.Response.Headers.SetCookie.Count);
    }

    [Fact]
    public async Task FailedSessionWriteRollsBackNewAccount()
    {
        await using var db = await PublicPlaylistTests.Database();
        await PublicPlaylistTests.Seed(db);
        var service = new FailedSessionService(new LoginService(new LoginRepository(), new PasswordHasher<User>()));
        var context = Context();
        var controller = new LoginController(db, service, new BrowserSessionIssuer(db, service))
            { ControllerContext = new() { HttpContext = context } };

        await Assert.ThrowsAsync<DbUpdateException>(() => controller.Register(
            new() { UserName = "new-user", Email = "new@example.test", Password = "example password" }, default));
        Assert.Equal(1, await db.Users.CountAsync());
        Assert.Equal(1, await db.Userauthentications.CountAsync());
        Assert.Equal(0, context.Response.Headers.SetCookie.Count);
    }

    [Fact]
    public async Task ConcurrentCacheChangeConflictsWithoutOverwritingTheNewerSnapshot()
    {
        await using var db = await PublicPlaylistTests.Database();
        await PublicPlaylistTests.Seed(db);
        db.ChangeTracker.Clear();
        var config = new ConfigurationBuilder().AddInMemoryCollection(
            new Dictionary<string, string> { ["YTKey"] = "test-key" }).Build();
        var upstream = new ScriptedHttp(request =>
        {
            if (request.RequestUri!.AbsolutePath.EndsWith("/playlists"))
                return Json("""{"items":[{"id":"PL-test","snippet":{"title":"Older upstream","channelTitle":"Owner"}}]}""");
            db.Database.ExecuteSqlRaw("UPDATE playlists SET playlistTitle = 'Newer cached' WHERE playlistID = 'PL-test'");
            return Json("""{"items":[]}""");
        });
        var service = new PlaylistService(new PlaylistRepository(), config, new PublicPlaylistReader(config, upstream));
        var error = await Assert.ThrowsAsync<ApiOperationException>(() =>
            service.LoadPlaylist(db, "PL-test", PlaylistLoadMode.Refresh, default));

        Assert.Equal("cache_refresh_conflict", error.Code);
        db.ChangeTracker.Clear();
        var persisted = await new PlaylistRepository().GetPlaylist(db, "PL-test", default);
        Assert.Equal("Newer cached", persisted.PlaylistTitle);
        Assert.Single(persisted.Playlistvideos);
    }

    [Theory]
    [InlineData(false, "youtube_connection_required")]
    [InlineData(true, "youtube_grant_invalid")]
    public async Task MissingOrInvalidYouTubeGrantIsNotAnAppSessionFailure(bool connected, string code)
    {
        await using var db = await PublicPlaylistTests.Database();
        var upstream = new ScriptedHttp(_ => throw new InvalidOperationException("Unexpected YouTube call"));
        var controller = await YouTube(db, upstream, connected, invalidGrant: connected);
        var result = Assert.IsType<ObjectResult>(await controller.Playlists(null, default));
        Assert.Equal(409, result.StatusCode);
        Assert.Equal(code, Assert.IsType<ProblemDetails>(result.Value).Extensions["code"]);
        Assert.Empty(upstream.Methods);
    }

    [Fact]
    public async Task WrongChannelCannotModifyThePlaylist()
    {
        await using var db = await PublicPlaylistTests.Database();
        var upstream = new ScriptedHttp(request => request.RequestUri!.AbsolutePath.EndsWith("/channels")
            ? Json("""{"items":[{"id":"different-channel"}]}""")
            : Json("""{"items":[{"id":"PL-test","snippet":{"channelId":"owner"}}]}"""));
        var controller = await YouTube(db, upstream);

        Assert.IsType<ForbidResult>(await controller.AddItem("PL-test", new("https://youtu.be/abcdefghijk"), default));
        Assert.Equal([HttpMethod.Get, HttpMethod.Get], upstream.Methods);
    }

    [Theory]
    [InlineData(0, true, true, 204, 3)]
    [InlineData(29, true, true, 204, 3)]
    [InlineData(30, true, true, 400, 0)]
    [InlineData(0, false, true, 409, 0)]
    [InlineData(0, true, false, 403, 2)]
    public async Task QueueExportValidatesPositionAndLiveOwnership(int position, bool connected, bool owned, int status, int calls)
    {
        await using var db = await PublicPlaylistTests.Database();
        var upstream = new ScriptedHttp(request =>
        {
            if (request.Method == HttpMethod.Post)
            {
                using var body = System.Text.Json.JsonDocument.Parse(request.Content!.ReadAsStringAsync().GetAwaiter().GetResult());
                var snippet = body.RootElement.GetProperty("snippet");
                Assert.Equal(position, snippet.GetProperty("position").GetInt32());
                Assert.Equal("abcdefghijk", snippet.GetProperty("resourceId").GetProperty("videoId").GetString());
                return Json("{}");
            }
            return request.RequestUri!.AbsolutePath.EndsWith("/channels")
                ? Json(owned ? """{"items":[{"id":"owner"}]}""" : """{"items":[{"id":"other"}]}""")
                : Json("""{"items":[{"id":"PL-test","snippet":{"channelId":"owner"}}]}""");
        });
        var controller = await YouTube(db, upstream, connected);
        var result = await controller.InsertQueueExportItem("PL-test", position, new("abcdefghijk"), default);
        var actual = result is ForbidResult ? 403 : ((IStatusCodeActionResult)result).StatusCode;
        Assert.Equal(status, actual);
        Assert.Equal(calls, upstream.Methods.Count);
    }

    [Fact]
    public async Task ItemFromAnotherPlaylistCannotBeDeleted()
    {
        await using var db = await PublicPlaylistTests.Database();
        var upstream = new ScriptedHttp(request => request.RequestUri!.AbsolutePath.Split('/')[^1] switch
        {
            "channels" => Json("""{"items":[{"id":"owner"}]}"""),
            "playlistItems" => Json("""{"items":[{"id":"item-id","snippet":{"playlistId":"other-playlist"}}]}"""),
            _ => Json("""{"items":[{"id":"PL-test","snippet":{"channelId":"owner"}}]}""")
        });
        var controller = await YouTube(db, upstream);
        Assert.IsType<NotFoundResult>(await controller.RemoveItem("PL-test", "item-id", default));
        Assert.Equal([HttpMethod.Get, HttpMethod.Get, HttpMethod.Get], upstream.Methods);
    }

    [Theory]
    [InlineData("youtube_write_uncertain", 503, false)]
    [InlineData("youtube_write_uncertain", 0, false)]
    [InlineData("youtube_write_confirmed", 200, true)]
    public async Task YouTubeWriteOutcomesAreDistinguishedAndNeverRetried(string code, int status, bool responseMalformed)
    {
        await using var db = await PublicPlaylistTests.Database();
        var upstream = new ScriptedHttp(_ => status == 0
            ? throw new HttpRequestException("private transport details")
            : Json(responseMalformed ? "broken response" : "{}", (HttpStatusCode)status));
        var controller = await YouTube(db, upstream);
        var result = Assert.IsType<ObjectResult>(await controller.Create(new("title", "", "private"), default));
        Assert.Equal(code, Assert.IsType<ProblemDetails>(result.Value).Extensions["code"]);
        Assert.Equal(HttpMethod.Post, Assert.Single(upstream.Methods));
    }

    [Theory]
    [InlineData("PL-test", "owner", true, 200, 2)]
    [InlineData("PL-test", "different-channel", true, 404, 2)]
    [InlineData("PL-test", "owner", false, 404, 1)]
    [InlineData("bad/id", "owner", true, 400, 0)]
    public async Task DirectManagedPlaylistReadValidatesIdAndOwnership(
        string id, string channel, bool exists, int status, int expectedCalls)
    {
        await using var db = await PublicPlaylistTests.Database();
        var upstream = new ScriptedHttp(request => request.RequestUri!.AbsolutePath.EndsWith("/channels")
            ? Json($$"""{"items":[{"id":"{{channel}}"}]}""")
            : Json(exists
                ? """{"items":[{"id":"PL-test","snippet":{"title":"Owned playlist","channelId":"owner"},"contentDetails":{"itemCount":17}}]}"""
                : """{"items":[]}"""));
        var controller = await YouTube(db, upstream);
        var result = Assert.IsAssignableFrom<ObjectResult>(await controller.Playlist(id, default));

        Assert.Equal(status, result.StatusCode);
        Assert.Equal(expectedCalls, upstream.Methods.Count);
        Assert.All(upstream.Methods, method => Assert.Equal(HttpMethod.Get, method));
        if (status == 200)
        {
            var playlist = Assert.IsType<ManagedPlaylistDTO>(result.Value);
            Assert.Equal("PL-test", playlist.PlaylistId);
            Assert.Equal(17, playlist.VideoCount);
        }
        else
        {
            Assert.IsType<ProblemDetails>(result.Value);
        }
    }

    [Fact]
    public async Task OwnedDeletionEvictsOnlyItsPublicCacheAndPreservesCommunityRows()
    {
        await using var db = await PublicPlaylistTests.Database();
        var upstream = new ScriptedHttp(request =>
        {
            if (request.Method == HttpMethod.Delete)
            {
                Assert.EndsWith("/playlists", request.RequestUri!.AbsolutePath);
                Assert.Equal("?id=PL-test", request.RequestUri.Query);
                Assert.Null(request.Content);
                return Json("", HttpStatusCode.NoContent);
            }
            return OwnedPlaylistReply(request);
        });
        var controller = await YouTube(db, upstream);
        var userId = await db.Users.Select(user => user.Id).SingleAsync();
        db.Sharedposts.Add(new Sharedpost { UserId = userId, Type = "playlist", Link = "PL-test", Content = "Preserve" });
        await db.SaveChangesAsync();

        Assert.IsType<NoContentResult>(await controller.Delete("PL-test", default));
        Assert.Equal([HttpMethod.Get, HttpMethod.Get, HttpMethod.Delete], upstream.Methods);
        Assert.Equal("PL-other", await db.Playlists.Select(row => row.PlaylistId).SingleAsync());
        Assert.Equal(1, await db.Playlistvideos.CountAsync());
        Assert.Equal(1, await db.Videos.CountAsync());
        Assert.Equal(1, await db.Videocomments.CountAsync());
        Assert.Equal(1, await db.Sharedposts.CountAsync());
        Assert.Empty(await new PlaylistRepository().GetSharedPosts(db));
    }

    [Theory]
    [InlineData(400, "playlistOperationUnsupported", "youtube_playlist_operation_unsupported")]
    [InlineData(404, "playlistNotFound", "not_found")]
    [InlineData(403, "quotaExceeded", "youtube_quota_exceeded")]
    [InlineData(503, "backendError", "youtube_write_uncertain")]
    [InlineData(0, "", "youtube_write_uncertain")]
    public async Task PlaylistDeletionClassifiesProviderFailureWithoutReplaying(int status, string reason, string expected)
    {
        await using var db = await PublicPlaylistTests.Database();
        var upstream = new ScriptedHttp(request => request.Method != HttpMethod.Delete ? OwnedPlaylistReply(request)
            : status == 0 ? throw new HttpRequestException("Private transport error")
            : Json($$$"""{"error":{"errors":[{"reason":"{{{reason}}}"}]}}""", (HttpStatusCode)status));
        var controller = await YouTube(db, upstream);
        var result = Assert.IsType<ObjectResult>(await controller.Delete("PL-test", default));
        Assert.Equal(expected, Assert.IsType<ProblemDetails>(result.Value).Extensions["code"]);
        Assert.Equal([HttpMethod.Get, HttpMethod.Get, HttpMethod.Delete], upstream.Methods);
    }

    [Theory]
    [InlineData("bad/id", true, false, "owner", 0)]
    [InlineData("PL-test", false, false, "owner", 0)]
    [InlineData("PL-test", true, true, "owner", 0)]
    [InlineData("PL-test", true, false, "someone-else", 2)]
    public async Task PlaylistDeletionRequiresValidGrantAndOwnership(string id, bool connected, bool invalidGrant, string channel, int reads)
    {
        await using var db = await PublicPlaylistTests.Database();
        var upstream = new ScriptedHttp(request => request.RequestUri!.AbsolutePath.EndsWith("/channels")
            ? Json($$"""{"items":[{"id":"{{channel}}"}]}""")
            : OwnedPlaylistReply(request));
        var controller = await YouTube(db, upstream, connected, invalidGrant);
        Assert.IsNotType<NoContentResult>(await controller.Delete(id, default));
        Assert.Equal(reads, upstream.Methods.Count);
        Assert.All(upstream.Methods, method => Assert.Equal(HttpMethod.Get, method));
        Assert.Equal(2, await db.Playlists.CountAsync());
    }

    [Fact]
    public async Task ChangingAnOwnedPlaylistToPrivateEvictsOnlyItsPublicSnapshot()
    {
        await using var db = await PublicPlaylistTests.Database();
        var upstream = new ScriptedHttp(request => request.Method == HttpMethod.Put
            ? Json("""{"id":"PL-test","snippet":{"title":"Private title"},"status":{"privacyStatus":"private"}}""")
            : OwnedPlaylistReply(request));
        var controller = await YouTube(db, upstream);
        Assert.IsType<OkObjectResult>(await controller.Update("PL-test", new("Private title", "", "private"), default));
        Assert.Equal("PL-other", await db.Playlists.Select(row => row.PlaylistId).SingleAsync());
        Assert.Equal(1, await db.Videocomments.CountAsync());
    }

    private static HttpResponseMessage OwnedPlaylistReply(HttpRequestMessage request) =>
        request.RequestUri!.AbsolutePath.EndsWith("/channels") ? Json("""{"items":[{"id":"owner"}]}""")
            : Json("""{"items":[{"id":"PL-test","snippet":{"title":"Old title","channelId":"owner"}}]}""");

    private static Task<JsonDocument> ReadBody(HttpContext context)
    {
        context.Response.Body.Position = 0;
        return JsonDocument.ParseAsync(context.Response.Body);
    }

    private static DefaultHttpContext Context(int userId = 0) => new()
    {
        TraceIdentifier = "test-reference",
        RequestServices = new Microsoft.Extensions.DependencyInjection.ServiceCollection().BuildServiceProvider(),
        Response = { Body = new MemoryStream() },
        User = new ClaimsPrincipal(new ClaimsIdentity([new Claim(ClaimTypes.Upn, userId.ToString())], "test"))
    };

    internal static async Task<YouTubeController> YouTube(YTPlaylistSearcherWebApp.Data.YTPSContext db,
        ScriptedHttp upstream, bool connected = true, bool invalidGrant = false)
    {
        await PublicPlaylistTests.Seed(db);
        var userId = await db.Users.Select(user => user.Id).SingleAsync();
        var configuration = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string>
        {
            ["Google:ClientId"] = "test-client", ["Google:ClientSecret"] = "test-key", ["Google:AppOrigin"] = "https://app.test"
        }).Build();
        var token = new ScriptedHttp(_ => invalidGrant
            ? Json("""{"error":"invalid_grant"}""", HttpStatusCode.BadRequest)
            : Json("""{"access_token":"test-access"}"""));
        var google = new GoogleOAuth(token.CreateClient("token"), configuration, new EphemeralDataProtectionProvider());
        if (connected)
        {
            db.GoogleConnections.Add(new GoogleConnection { UserId = userId, YouTubeRefreshToken = google.ProtectRefreshToken("test-refresh") });
            await db.SaveChangesAsync();
        }
        return new(google, upstream, db, NullLogger<YouTubeController>.Instance)
            { ControllerContext = new() { HttpContext = Context(userId) } };
    }

    internal static HttpResponseMessage Json(string payload, HttpStatusCode status = HttpStatusCode.OK) =>
        new(status) { Content = new StringContent(payload) };

    private sealed class FailedSessionService(ILoginService inner) : ILoginService
    {
        public Task<UserDTO> AttemptLogin(YTPlaylistSearcherWebApp.Data.YTPSContext db, LoginModel login) =>
            inner.AttemptLogin(db, login);
        public Task<UserDTO> SubmitRegistration(YTPlaylistSearcherWebApp.Data.YTPSContext db, LoginModel login) =>
            inner.SubmitRegistration(db, login);
        public Task SaveSession(YTPlaylistSearcherWebApp.Data.YTPSContext db, int userId, string hash, DateTime expires) =>
            throw new DbUpdateException("simulated session write failure");
    }

    internal sealed class ScriptedHttp(Func<HttpRequestMessage, HttpResponseMessage> respond) : HttpMessageHandler, IHttpClientFactory
    {
        public List<HttpMethod> Methods { get; } = [];
        public HttpClient CreateClient(string name) => new(this, false);

        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            Methods.Add(request.Method);
            return Task.FromResult(respond(request));
        }
    }
}
