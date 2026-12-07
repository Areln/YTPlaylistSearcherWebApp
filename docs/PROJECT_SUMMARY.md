# YouTube Playlist Search — planning context

YouTube Playlist Search loads a YouTube playlist by URL or ID and lets signed-in users search its videos by title or channel. It also supports app-local discovery, shares and comments and provides a separate connected YouTube playlist editor. This summary includes the Milestone 4.5.3 implementation.

## Stack and architectural decisions

- Single Angular 22 application with Angular Material/CDK, RxJS and TypeScript 6. ASP.NET Core net11.0 serves the production SPA and API. Local Angular HTTPS proxies API calls to ASP.NET Core. The deployed app is on Windows Azure App Service according to the supplied context.
- MySQL and EF Core 10 store local users, session hashes, protected Google grants, cached public playlists/videos, comments and shares. Browser auth uses a secure opaque cookie. Google sign-in, Google account linking and YouTube permission are separate actions.
- Search and Discover use an API-key-backed shared MySQL cache. Search filters a loaded playlist in the browser. Discover performs SQL title/channel matching over imported videos. The recent playlist cards reflect global cache updates.
- **My Playlists** uses Google OAuth to directly list owned YouTube playlists and edit title, description and privacy. It creates and deletes owned playlists and adds or removes individual videos. It does not synchronize writes into the search cache. Streaming warning diagnostics can go to Azure Application Insights.

## What matters for planning

- Current authenticated screens are Search, Discover, Shared and My Playlists. There are reusable thumbnails, dialogs and comments, and responsive CSS. Profile is a placeholder.
- Guest-curated anonymous content, verification and audience policies, admin moderation and account settings are not implemented. Shares/comments are local, and deletion is owner-only. An authenticated Guest role is currently permitted to comment by the API.
- Whole-playlist deletion, reordering, bulk mutation, clone, merge and import/export remain future work. Discover is already a form of global search over the shared cache. Searching all owned YouTube playlists would be a distinct feature.
- The public cache stores video ID and date added, with no playlist item ID, position or duplicate occurrences. It does not populate video duration or publication date. Managed DTOs distinguish playlist item ID from video ID, include position and metadata when available, and track paginated completeness. The editor uses item IDs for rendering and removal. These distinctions matter for bulk actions and handling duplicates or unavailable items.
- Public reads validate 50-item pages and follow continuation tokens. Failed or incomplete refresh preserves cached metadata, memberships and timestamp. The default cap is 120 pages, configurable with `PublicPlaylist:MaxPages`. Full-feed polling, unpaged Discover queries and repeated OAuth checks deserve attention before scaling.
- The prior diagnostic screenshot confirms Application Insights warnings and an owned-list `channelNotFound` response. Connection status represents a stored grant. Successful live Google/YouTube flows were not verified in this audit.

- API failures use ProblemDetails with a stable code, safe title and reference. Password registration, Google connections and public cache updates use local transactions. Community deletes are scoped to the author ID.
- Managed writes are sent once. After an uncertain outcome or failed read following success, the UI asks the user to refresh and preserves the last known results.

- The [design system](DESIGN_SYSTEM.md) defines indigo, neutral surfaces and DM Sans. The existing header offers keyboard-accessible Light, Dark and System preferences with local persistence. The authenticated shell has a 240/64px sticky desktop sidebar, a compact header and a CDK mobile drawer below 768 CSS px. Pages scroll the document and size internal layouts to the workspace.

- The compact account menu opens guarded Account Settings and Connections. Google sign-in linking, YouTube authorization, and appearance are independent. Connection state is session-scoped and “Authorization saved” describes the stored grant. Disconnect removes the local grant while keeping YouTube content and app sign-in.

## Key source locations

Under `YTPlaylistSearcherWebApp/`, start with `Program.cs`, `Controllers/{Login,Google,Playlist,YouTube}Controller.cs`, `Services/{BrowserSession,GoogleOAuth,PlaylistService}.cs`, `Repositories/PublicPlaylistReader.cs`, `Repositories/PlaylistRepository.cs`, `Data/YTPSContext.cs`, `Data/add-google-connections.sql` and `Mappers/PlaylistMapper.cs`. Client routes are in `ClientApp/src/app/app.module.ts`. Managed DTOs, upstream models and mapper are in DTOs/ManagedPlaylistDTO.cs, Models/YouTubeManagementResponse.cs and Mappers/ManagedPlaylistMapper.cs. Page component folders match their feature names, with API clients under `src/app/services/` and global tokens in `src/design-tokens.css` and Material integration in `src/material-theme.scss`. Local setup and deployment notes are in `ClientApp/README.md`.

Both local builds passed. Angular has a 1.20 MB initial bundle against a 500 kB warning threshold. All 85 backend tests passed with simulated HTTP and SQLite in memory, and all 87 Angular specs passed in ChromeHeadless. Live Google, YouTube, MySQL and deployment remain outside verification.

See [PROJECT_CONTEXT.md](PROJECT_CONTEXT.md) for the full audit and [FEATURE_INVENTORY.md](FEATURE_INVENTORY.md) for implementation status and future feature feasibility.

## Playlist management workspace

My Playlists uses a dedicated navigation panel beside the app sidebar and selected-playlist workspace. The panel supports local name filtering, manual paging, independent collapse and persisted 240–400px resizing with a 300px default. Narrow views use list-to-detail navigation. Playlist and video data remain session-local and selected playlists reopen by URL after server-side ownership validation. Focused forms preserve create, edit and single-video addition. Removal still confirms the individual occurrence. Production, live Google/YouTube and physical-device verification remain pending.

## Playlist lifecycle dialogs

My Playlists uses one creation/edit dialog, a separate playlist deletion confirmation and compact header actions. Owned deletion uses the existing YouTube grant and checks the owning channel before one upstream write. Ambiguous deletion outcomes require verification before retry. App-managed deletion and changes to Private evict the affected public snapshot and hide dependent playlist posts from the feed while retaining community records. The cache has no durable invalidation marker for simultaneous imports or changes made outside the app.

## Managed video presentation (Milestone 3.3)

Responsive managed video rows and private details are implemented, with per-video actions and focused add and remove dialogs.

## Within-playlist search (Milestone 4.1)

My Playlists supports title/channel search, local sorting, and combined filters on the selected playlist. On demand it reuses loaded pages and progressively retrieves remaining occurrences without using the shared cache.

## Personal library (Milestone 4.2)

All Videos supports explicit, bounded loading of owned playlists across pages. Unique Videos groups by valid video ID and exposes known memberships. All Occurrences preserves playlist item identities. Search and display use private in-memory data, and changing views makes no provider requests.

## Persistent playback (Milestone 4.5.1)

My Playlists starts a visible, persistent YouTube player across app navigation. Playback requires explicit provider status eligibility and a user Play action. [Playback architecture](PLAYBACK_ARCHITECTURE.md)

## Playlist playback queues (Milestone 4.5.2)

Owned playlists support sequential playback, Shuffle play, Play from here, Previous and Next, repeat and an inspectable queue. The queue is independent of saved playlist mutations.

## Application-wide playback (Milestone 4.5.3)

A single persistent session queue now serves managed playlists, All Videos, public playlist Search, Discover, Shared video recommendations and details dialogs. Users can play now, prioritize a video, append a video, play or shuffle loaded results, and edit upcoming occurrences while the current video continues. Search handles playback of shared public playlists. Real YouTube behavior and production remain pending verification.

## Playback stability and queue export (Milestone 4.5.4)

Desktop metadata dialogs leave the docked player visually unobstructed. Queues can be saved as private-by-default YouTube playlists using a captured effective order and explicit scope. Ordered inserts preserve duplicates and stop on failure, uncertainty, cancellation or account loss. Progress continues in the shell during internal navigation. Live playback and mutations remain pending verification.
