# YouTube Playlist Search — planning context

YouTube Playlist Search loads a YouTube playlist by URL or ID and lets signed-in users search its videos by title or channel. It also supports app-local discovery, shares and comments and provides a separate connected YouTube playlist editor. This summary includes the Milestone 1.1 implementation.

## Stack and architectural decisions

- Single Angular 22 application with Angular Material/CDK, RxJS and TypeScript 6. ASP.NET Core net11.0 serves the production SPA and API. Local Angular HTTPS proxies API calls to ASP.NET Core. The deployed app is on Windows Azure App Service according to the supplied context.
- MySQL and EF Core 10 store local users, session hashes, protected Google grants, cached public playlists/videos, comments and shares. Browser auth uses a secure opaque cookie. Google sign-in, Google account linking and YouTube permission are separate actions.
- Search and Discover use an API-key-backed shared MySQL cache. Search filters a loaded playlist in the browser. Discover performs SQL title/channel matching over imported videos. The recent playlist cards reflect global cache updates.
- **My Playlists** uses Google OAuth to directly list owned YouTube playlists and edit title, description and privacy. It creates playlists and adds or removes individual videos. It does not synchronize writes into the search cache. Streaming warning diagnostics can go to Azure Application Insights.

## What matters for planning

- Current authenticated screens are Search, Discover, Shared and My Playlists. There are reusable thumbnails, dialogs and comments, and responsive CSS. Profile is a placeholder.
- Guest-curated anonymous content, verification and audience policies, admin moderation and account settings are not implemented. Shares/comments are local, and deletion is owner-only. An authenticated Guest role is currently permitted to comment by the API.
- No whole-playlist deletion, reordering, bulk mutation, clone, merge, import/export workflow or dark mode. Discover is already a form of global search over the shared cache. Searching all owned YouTube playlists would be a distinct feature.
- The public cache stores video ID and date added, with no playlist item ID, position or duplicate occurrences. It does not populate video duration or publication date. OAuth item payloads have item identity and position, but the editor displays title-only rows. These distinctions matter for bulk actions and handling duplicates or unavailable items.
- Public reads validate 50-item pages and follow continuation tokens. Failed or incomplete refresh preserves cached metadata, memberships and timestamp. The default cap is 120 pages, configurable with `PublicPlaylist:MaxPages`. Full-feed polling, unpaged Discover queries and repeated OAuth checks deserve attention before scaling.
- The prior diagnostic screenshot confirms Application Insights warnings and an owned-list `channelNotFound` response. Connection status represents a stored grant. Successful live Google/YouTube flows were not verified in this audit.

## Key source locations

Under `YTPlaylistSearcherWebApp/`, start with `Program.cs`, `Controllers/{Login,Google,Playlist,YouTube}Controller.cs`, `Services/{BrowserSession,GoogleOAuth,PlaylistService}.cs`, `Repositories/PublicPlaylistReader.cs`, `Repositories/PlaylistRepository.cs`, `Data/YTPSContext.cs`, `Data/add-google-connections.sql` and `Mappers/PlaylistMapper.cs`. Client routes are in `ClientApp/src/app/app.module.ts`. Page component folders match their feature names, with API clients under `src/app/services/` and global tokens in `src/styles.css`. Local setup and deployment notes are in `ClientApp/README.md`.

Both local builds passed with warnings. Angular’s initial bundle is 920 kB against a 500 kB warning threshold. All 26 backend retrieval and reconciliation cases passed with simulated HTTP and SQLite in memory. At discovery, Karma compiled but ChromeHeadless failed to launch. Production configuration, live database behavior, write operations, and device layouts were not verified.

See [PROJECT_CONTEXT.md](PROJECT_CONTEXT.md) for the full audit and [FEATURE_INVENTORY.md](FEATURE_INVENTORY.md) for implementation status and future feature feasibility.
