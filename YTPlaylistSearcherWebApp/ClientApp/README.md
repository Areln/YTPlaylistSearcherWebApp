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

Open the HTTPS URL in the launch profile. ASP.NET Core starts the Angular development server and redirects to it when ready. Use ASP.NET Core user secrets or environment variables to supply ConnectionStringYTPS and YTKey. The app also reads PlaylistRefreshTimeInMinutes from configuration.

Browser sessions use a secure cookie, so the frontend and API must share an HTTPS origin. Existing users sign in again after the upgrade. A successful password sign-in upgrades a legacy hash automatically. The shared feed fetches updates every 15 seconds while open and refreshes after you share from that page.

## Google sign-in and YouTube management

1. Apply [add-google-connections.sql](../Data/add-google-connections.sql) to the app's MySQL database.
2. In Google Cloud, enable YouTube Data API v3, configure the OAuth consent screen, and create a **Web application** OAuth client. Add yourself as a test user while the app is in testing.
3. Add the exact callback URI for each environment to the OAuth client. The local callback through Angular is `https://localhost:44422/google/callback`. The production callback is `https://ytplaylistsearcherwebapp.azurewebsites.net/google/callback`.
4. Configure `Google:ClientId`, `Google:ClientSecret`, and `Google:AppOrigin` in user secrets locally. In Azure App Service, use `Google__ClientId`, `Google__ClientSecret`, and `Google__AppOrigin`. Set the origin to the callback's HTTPS scheme and host, including the port for local development. Keep the client secret in server settings.

Google sign-in uses the Google account's stable ID. To use Google with an existing app account, sign in as usual and choose **My Playlists → Link Google sign-in**. **Connect YouTube** separately requests permission to manage playlists for the selected YouTube account. Disconnecting removes this app's stored YouTube credential. You can also revoke access in [Google Account connections](https://myaccount.google.com/connections).

The server encrypts the YouTube refresh token with ASP.NET Core Data Protection. The app needs a persistent key ring across restarts and deployments. Confirm the key ring arrangement before using multiple deployment slots. Google may require OAuth verification for public use of the YouTube scope. [Google OAuth setup](https://developers.google.com/identity/protocols/oauth2/web-server) · [Google app verification](https://developers.google.com/identity/protocols/oauth2/production-readiness/sensitive-scope-verification)

### Google and YouTube diagnostics

Google and YouTube warnings appear in the local ASP.NET Core log. To export them to Application Insights locally, set `APPLICATIONINSIGHTS_CONNECTION_STRING` and `Telemetry:ExportGoogleDiagnostics` in user secrets, then restart with the Development launch profile. In Azure App Service, use `APPLICATIONINSIGHTS_CONNECTION_STRING` and `Telemetry__ExportGoogleDiagnostics=true`. The startup log confirms when the exporter is configured. Use this exporter with App Service Application Insights autoinstrumentation disabled to avoid duplicate telemetry. The exporter sends warning-level and higher logs from the Google and YouTube controllers and centralized API error handler.

In the Application Insights resource's **Logs** view, filter by the reference shown in My Playlists.

```kusto
traces
| where timestamp > ago(1h)
| extend Reference = tostring(customDimensions["Reference"])
| where Reference == "<reference from My Playlists>" or message contains "<reference from My Playlists>"
| project timestamp, message, customDimensions
```

When querying the linked Log Analytics workspace directly, use the workspace table and column names.

```kusto
AppTraces
| where TimeGenerated > ago(1h)
| extend Reference = tostring(Properties["Reference"])
| where Reference == "<reference from My Playlists>" or Message contains "<reference from My Playlists>"
| project TimeGenerated, Message, Properties
```

## Publish to Azure App Service

```powershell
dotnet publish YTPlaylistSearcherWebApp -c Release
```

Publish installs locked frontend dependencies, builds Angular, and places the client files under wwwroot in the publish directory. Deploy this compiled folder with the existing Web Deploy workflow. For a framework-dependent deployment, check that the App Service worker has the .NET 11 ASP.NET Core runtime and that the Visual Studio publish profile targets net11.0. If your Windows worker does not have that runtime, publish self-contained with the runtime identifier that matches the worker, such as win-x64 for a 64-bit worker. See [Azure App Service runtime configuration](https://learn.microsoft.com/en-us/azure/app-service/configure-language-dotnetcore).

Use the existing playlist database settings and verify sign-in, loading a playlist, and discovery against the staging database before deploying to production. This version uses Oracle's MySQL provider with EF Core 10 and ships without database migrations.
