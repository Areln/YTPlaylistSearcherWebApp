using System.Text.Json;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.WebUtilities;
using Xunit;
using YTPlaylistSearcherWebApp.DTOs;
using static YTPlaylistSearcherWebApp.Tests.OperationIntegrityTests;

namespace YTPlaylistSearcherWebApp.Tests;

public sealed class ManagedPlaylistContractTests
{
    private const string Owned = """{"items":[{"id":"PL-test","snippet":{"channelId":"owner","defaultLanguage":"en"},"status":{"podcastStatus":"enabled"}}]}""";
    private const string Channels = """{"items":[{"id":"owner"}]}""";

    [Fact]
    public async Task OwnedListMapsMetadataAndExposesAContinuationWithoutExtraRequests()
    {
        await using var db = await PublicPlaylistTests.Database();
        var http = new ScriptedHttp(request =>
        {
            Assert.Equal("snippet,status,contentDetails", QueryHelpers.ParseQuery(request.RequestUri!.Query)["part"].ToString());
            return Json("""
                {"nextPageToken":"next","pageInfo":{"totalResults":8},"items":[
                  {"id":"PL-test","snippet":{"title":"My list","description":"Description","channelId":"owner","channelTitle":"Owner channel",
                    "publishedAt":"2020-01-02T01:02:03Z","defaultLanguage":"en","thumbnails":{"medium":{"url":"https://example.com/image.jpg","width":320,"height":180}}},
                   "status":{"privacyStatus":"unlisted","podcastStatus":"enabled"},"contentDetails":{"itemCount":5}}]}
                """);
        });
        var controller = await YouTube(db, http);
        var page = Payload<ManagedPlaylistPage<ManagedPlaylistDTO>>(await controller.Playlists(null, default));
        var playlist = Assert.Single(page.Items);
        Assert.Equal("PL-test", playlist.PlaylistId);
        Assert.Equal("My list", playlist.Title);
        Assert.Equal("Description", playlist.Description);
        Assert.Equal(ManagedVisibility.Unlisted, playlist.Visibility);
        Assert.Equal("owner", playlist.OwnerChannelId);
        Assert.Equal("Owner channel", playlist.OwnerChannelTitle);
        Assert.Equal(5, playlist.VideoCount);
        Assert.Equal(new DateTimeOffset(2020, 1, 2, 1, 2, 3, TimeSpan.Zero), playlist.PublishedAt);
        Assert.Equal("en", playlist.DefaultLanguage);
        Assert.Equal("enabled", playlist.PodcastStatus);
        Assert.Equal(new ManagedThumbnail("https://example.com/image.jpg", 320, 180), playlist.Thumbnails["medium"]);
        Assert.Equal(8, page.TotalCount);
        Assert.Equal("next", page.NextPageToken);
        Assert.True(page.HasMore);
        Assert.False(page.IsComplete);
        Assert.Single(http.Methods);
        using var json = JsonDocument.Parse(JsonSerializer.Serialize(page, JsonSerializerOptions.Web));
        Assert.Equal("unlisted", json.RootElement.GetProperty("items")[0].GetProperty("visibility").GetString());
        Assert.False(json.RootElement.GetProperty("items")[0].TryGetProperty("snippet", out _));
    }

    [Fact]
    public async Task ManagedItemsRetainDistinctOccurrencesAndSeparateOwnerAndDateFields()
    {
        await using var db = await PublicPlaylistTests.Database();
        var http = Reads("""
            {"items":[
              {"id":"occurrence-one","snippet":{"playlistId":"PL-test","position":0,"title":"Video","description":"Details",
                "channelId":"added-by","videoOwnerChannelId":"video-owner","videoOwnerChannelTitle":"Uploader",
                "publishedAt":"2024-02-03T04:05:06Z","thumbnails":{"default":{"url":"https://example.com/video.jpg"}}},
               "contentDetails":{"videoId":"abcdefghijk","videoPublishedAt":"2019-03-04T05:06:07Z"}},
              {"id":"occurrence-two","snippet":{"playlistId":"PL-test","position":9,"resourceId":{"kind":"youtube#video","videoId":"abcdefghijk"}}}
            ]}
            """);
        var controller = await YouTube(db, http);
        var page = Payload<ManagedPlaylistPage<ManagedPlaylistItemDTO>>(await controller.Items("PL-test", null, default));
        Assert.True(page.IsComplete);
        Assert.Null(page.TotalCount);
        Assert.Equal(["occurrence-one", "occurrence-two"], page.Items.Select(item => item.PlaylistItemId));
        Assert.All(page.Items, item =>
        {
            Assert.Equal("abcdefghijk", item.VideoId);
            Assert.Equal("PL-test", item.PlaylistId);
            Assert.True(item.HasRemovalIdentity);
            Assert.Null(item.Duration);
        });
        var video = page.Items[0];
        Assert.Equal("video-owner", video.VideoOwnerChannelId);
        Assert.Equal("Uploader", video.VideoOwnerChannelTitle);
        Assert.Equal("added-by", video.AddedByChannelId);
        Assert.Equal(0, video.Position);
        Assert.Equal(9, page.Items[1].Position);
        Assert.Equal(new DateTimeOffset(2024, 2, 3, 4, 5, 6, TimeSpan.Zero), video.AddedAt);
        Assert.Equal(new DateTimeOffset(2019, 3, 4, 5, 6, 7, TimeSpan.Zero), video.VideoPublishedAt);
        Assert.Equal(new ManagedThumbnail("https://example.com/video.jpg", null, null), video.Thumbnails["default"]);
        Assert.Equal(3, http.Methods.Count);
    }

    [Fact]
    public async Task MissingOptionalMetadataAndUnavailableRowsRemainVisible()
    {
        await using var db = await PublicPlaylistTests.Database();
        var controller = await YouTube(db, Reads("""
            {"items":[{"id":"minimal"},
                       {"id":"placeholder","snippet":{"playlistId":"PL-test","title":"Private video","position":-1,"publishedAt":"bad"}},
                       {"id":"unknown","snippet":{"playlistId":"PL-test","position":"not a position","publishedAt":"12:30:00Z"}}]}
            """));
        var page = Payload<ManagedPlaylistPage<ManagedPlaylistItemDTO>>(await controller.Items("PL-test", null, default));
        var minimal = page.Items[0];
        Assert.Null(minimal.Title);
        Assert.Null(minimal.PlaylistId);
        Assert.Empty(minimal.Thumbnails);
        Assert.False(minimal.HasRemovalIdentity);
        Assert.Equal(ManagedAvailability.Unknown, minimal.Availability);
        var placeholder = page.Items[1];
        Assert.Equal(ManagedAvailability.Unavailable, placeholder.Availability);
        Assert.Null(placeholder.VideoId);
        Assert.Null(placeholder.Position);
        Assert.Null(placeholder.AddedAt);
        Assert.True(placeholder.HasRemovalIdentity);
        Assert.Equal(ManagedAvailability.Unknown, page.Items[2].Availability);
        Assert.Null(page.Items[2].Position);
        Assert.Null(page.Items[2].AddedAt);
    }

    [Theory]
    [InlineData("""{"items":[{}]}""")]
    [InlineData("""{"items":[{"id":"occurrence","snippet":{"playlistId":"PL-different"}}]}""")]
    [InlineData("""{"items":{"not":"an array"}}""")]
    [InlineData("""{"items":[],"nextPageToken":"  "}""")]
    [InlineData("not json")]
    public async Task MalformedRequiredDataUsesTheSafeErrorContract(string body)
    {
        await using var db = await PublicPlaylistTests.Database();
        var controller = await YouTube(db, Reads(body));
        var result = Assert.IsType<ObjectResult>(await controller.Items("PL-test", null, default));
        Assert.Equal(502, result.StatusCode);
        Assert.Equal("upstream_invalid_response", Assert.IsType<ProblemDetails>(result.Value).Extensions["code"]);
    }

    [Fact]
    public async Task MissingPlaylistIdentityIsRejectedButMissingSnippetIsOptionalOnList()
    {
        await using var db = await PublicPlaylistTests.Database();
        var replies = new Queue<string>(["""{"items":[{"id":"PL-minimal"}]}""", """{"items":[{"snippet":{"title":"No id"}}]}"""]);
        var controller = await YouTube(db, new ScriptedHttp(_ => Json(replies.Dequeue())));
        var playlist = Assert.Single(Payload<ManagedPlaylistPage<ManagedPlaylistDTO>>(await controller.Playlists(null, default)).Items);
        Assert.Null(playlist.Title);
        Assert.Null(playlist.Visibility);
        Assert.Null(playlist.VideoCount);
        Assert.Empty(playlist.Thumbnails);
        var result = Assert.IsType<ObjectResult>(await controller.Playlists(null, default));
        Assert.Equal("upstream_invalid_response", Assert.IsType<ProblemDetails>(result.Value).Extensions["code"]);
    }

    [Theory]
    [InlineData(null, 0, true)]
    [InlineData(null, 5, false)]
    [InlineData("later", 0, false)]
    public async Task AnEmptyTerminalPageAloneDoesNotAlwaysMeanTheCollectionIsComplete(string token, int total, bool complete)
    {
        await using var db = await PublicPlaylistTests.Database();
        var controller = await YouTube(db, Reads(JsonSerializer.Serialize(new { items = Array.Empty<object>(), pageInfo = new { totalResults = total } })));
        var page = Payload<ManagedPlaylistPage<ManagedPlaylistItemDTO>>(await controller.Items("PL-test", token, default));
        Assert.Empty(page.Items);
        Assert.False(page.HasMore);
        Assert.Equal(complete, page.IsComplete);
        Assert.Equal(total, page.TotalCount);
    }

    [Fact]
    public async Task RemovingADuplicateVideoTargetsItsExactPlaylistOccurrence()
    {
        await using var db = await PublicPlaylistTests.Database();
        var http = new ScriptedHttp(request =>
        {
            var resource = request.RequestUri!.AbsolutePath.Split('/')[^1];
            if (resource == "playlists") return Json(Owned);
            if (resource == "channels") return Json(Channels);
            Assert.Equal("second-occurrence", QueryHelpers.ParseQuery(request.RequestUri.Query)["id"].ToString());
            return request.Method == HttpMethod.Delete
                ? new(System.Net.HttpStatusCode.NoContent)
                : Json("""{"items":[{"id":"second-occurrence","snippet":{"playlistId":"PL-test","resourceId":{"videoId":"abcdefghijk"}}}]}""");
        });
        var controller = await YouTube(db, http);
        Assert.IsType<NoContentResult>(await controller.RemoveItem("PL-test", "second-occurrence", default));
        Assert.Equal([HttpMethod.Get, HttpMethod.Get, HttpMethod.Get, HttpMethod.Delete], http.Methods);
    }

    [Fact]
    public async Task CreateAndUpdateReturnMappedMetadataAndPreserveSupportedSettings()
    {
        await using var db = await PublicPlaylistTests.Database();
        var http = new ScriptedHttp(request =>
        {
            if (request.Method == HttpMethod.Get)
                return Json(request.RequestUri!.AbsolutePath.EndsWith("/channels") ? Channels : Owned);
            using var body = JsonDocument.Parse(request.Content!.ReadAsStringAsync().GetAwaiter().GetResult());
            if (request.Method == HttpMethod.Put)
            {
                Assert.Equal("en", body.RootElement.GetProperty("snippet").GetProperty("defaultLanguage").GetString());
                Assert.Equal("enabled", body.RootElement.GetProperty("status").GetProperty("podcastStatus").GetString());
            }
            return Json("""{"id":"PL-test","snippet":{"title":"Saved","description":"Draft"},"status":{"privacyStatus":"private"}}""");
        });
        var controller = await YouTube(db, http);
        var input = new Controllers.PlaylistEdit("Saved", "Draft", "private");
        Assert.Equal("Saved", Payload<ManagedPlaylistDTO>(await controller.Create(input, default)).Title);
        Assert.Equal(ManagedVisibility.Private, Payload<ManagedPlaylistDTO>(await controller.Update("PL-test", input, default)).Visibility);
        Assert.Equal([HttpMethod.Post, HttpMethod.Get, HttpMethod.Get, HttpMethod.Put], http.Methods);
    }

    private static ScriptedHttp Reads(string itemPage) => new(request => request.RequestUri!.AbsolutePath.Split('/')[^1] switch
    {
        "playlists" => Json(Owned),
        "channels" => Json(Channels),
        _ => Json(itemPage)
    });

    private static T Payload<T>(IActionResult result) => Assert.IsType<T>(Assert.IsType<OkObjectResult>(result).Value);
}
