# YouTube Playlist Search

Search videos in a YouTube playlist by title or channel. The Angular client also handles discover, shared playlists and videos, comments, and account flows. ASP.NET Core serves the production client and API from one origin.

## Run locally

Install the [.NET 11 SDK](https://dotnet.microsoft.com/download/dotnet/11.0) and Node.js 22.22.3 or a compatible version listed in package.json. Visual Studio builds require Visual Studio 2026 version 18.12 or later. [SDK and Visual Studio compatibility](https://learn.microsoft.com/en-us/dotnet/core/porting/versioning-sdk-msbuild-vs)

Run these commands from the repository root. The first command should report an 11.0 SDK.

```powershell
dotnet --version
npm --prefix YTPlaylistSearcherWebApp/ClientApp ci
dotnet dev-certs https --trust
dotnet run --project YTPlaylistSearcherWebApp
```

Open the HTTPS URL in the launch profile. ASP.NET Core starts the Angular development server and redirects to it when ready. Use ASP.NET Core user secrets or environment variables to supply Secret, ConnectionStringYTPS, and YTKey. Secret must encode to at least 32 bytes for HS256 signing. The app also reads PlaylistRefreshTimeInMinutes from configuration.

## Publish to Azure App Service

```powershell
dotnet publish YTPlaylistSearcherWebApp -c Release
```

Publish installs locked frontend dependencies, builds Angular, and places the client files under wwwroot in the publish directory. Deploy this compiled folder with the existing Web Deploy workflow. For a framework-dependent deployment, check that the App Service worker has the .NET 11 ASP.NET Core runtime and that the Visual Studio publish profile targets net11.0. If your Windows worker does not have that runtime, publish self-contained with the runtime identifier that matches the worker, such as win-x64 for a 64-bit worker. See [Azure App Service runtime configuration](https://learn.microsoft.com/en-us/azure/app-service/configure-language-dotnetcore).

Use the existing playlist database settings and verify sign-in, loading a playlist, and discovery against the staging database before deploying to production. This version uses Oracle's MySQL provider with EF Core 10 and ships without database migrations.
