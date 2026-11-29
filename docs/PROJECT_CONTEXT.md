# Milestone 0 — Project discovery and application audit

## 1. Overview and evidence

**YouTube Playlist Search** is a web app for loading accessible YouTube playlists and searching their videos by title or channel. It also has discovery over previously imported videos, app-local sharing and comments, and a separate editor for playlists owned by an OAuth-connected YouTube identity.

This report describes checkout `78f2e9b` as inspected on November 28, 2026, with the November 29 Milestone 1.1 updates. “Implemented” means there is an accessible source path through the UI and server. Build and test results are recorded separately. The earlier Application Insights screenshot provides runtime evidence of warning delivery and a YouTube `404 channelNotFound` on playlist listing. Successful live OAuth playlist reads and writes were outside this audit. No production settings, database rows, or credentials were inspected.

| Layer | Technology in this checkout | Responsibility |
| --- | --- | --- |
| Client | Angular and CLI ^22.3.0, Material/CDK ^22.0.0, TypeScript ~6.0.0, RxJS ~7.8, Zone.js ~0.16 | Routing, forms, search filtering, dialogs, media cards, session and editor state |
| Server | ASP.NET Core on net11.0, SDK 11.0.100 with latest-feature roll-forward and prereleases disabled | Hosts SPA, controllers, authentication, caching and outbound API requests |
| Persistence | MySQL through Oracle MySql.EntityFrameworkCore 10.0.12 and EF Core 10 | App users/sessions, Google connections, public search cache and community data |
| Dependencies | SpaProxy 11.0.0, Newtonsoft.Json 13.0.4, Azure.Monitor.OpenTelemetry.Exporter 1.10.0 | Local Angular orchestration, legacy JSON mapping, optional warning export |
| Integrations | YouTube Data API v3, Google OAuth and OpenID UserInfo, YouTube embedded playback, optional Azure Application Insights | Public reads, account and playlist authorization, player, diagnostics |

The solution and SDK pin are at the repository root. The single web project, `YTPlaylistSearcherWebApp/`, contains `Program.cs`, `Controllers/`, `Services/`, `Repositories/`, `Data/`, `Models/`, `DTOs/` and `Mappers/`. `ClientApp/` holds the Angular workspace, lockfile, development proxy and source. Project publishing builds Angular into the server’s `wwwroot` output. The web app runs on Windows Azure App Service according to the supplied deployment context. The checked-in project supports Web Deploy. The earlier GitHub Actions workflow file is absent from this checkout, so the active remote CI workflow and Azure runtime settings could not be verified.

References in this report are relative to `YTPlaylistSearcherWebApp/` unless otherwise noted. The feature-by-feature status and feasibility matrix are in [FEATURE_INVENTORY.md](FEATURE_INVENTORY.md).

## 2. Routes and current experience

| Route or surface | Layout, controls and navigation | Loading, empty and failure behavior | Responsive behavior from source |
| --- | --- | --- | --- |
| Shell | Brand links to root. Signed-in navigation exposes Search, Discover, Shared and My Playlists, plus Log out. A floating button scrolls to top. | Logout failure is announced inline. Guard sends an unauthenticated visit to the login route. | Nav wraps at narrow widths. Main uses fluid gutters and a bounded content width. |
| `/loggedout` | App intro and sign-in and registration forms. Google button appears after an availability check. Credentials sign in or create an app account, then navigate to search. | Progress and inline errors, password confirmation feedback and OAuth callback messages. | Form layout uses component CSS, with narrow-width styling. |
| `/`, `/search` | Hero with playlist URL/ID input, previously searched playlist cards and a Recently shared preview. Choosing a card loads it. Sidebar links to full feed when there are more than five posts. | Progress and load error on search. Cards and feed have independent loading, error and empty states. | Search/sidebar stack around 880px. Cards and controls adapt at smaller breakpoints. |
| `/search/:id`, or selected playlist on Search | Auto-loads the route ID on initialization. Shows playlist title and owner, refresh, deselect and share actions, title/channel search, clear, video cards and paginator. Cards open details, watch on YouTube or share a video. | Progress, safe errors, stale-data warning and distinct empty/filter states. Failed manual refresh keeps the current results. Sharing from Search has no explicit success or failure presentation. | Video cards and form controls reflow at 540px and 360px. |
| `/discover` | Title/channel form, Search and Clear, result count and thumbnail grid. Blank query browses a sample. Selecting a video opens the details dialog. | Progress bar, inline error with Retry and explicit empty results. | Grid and form adapt to viewport width. |
| `/shared` | Full shared feed with thumbnails, author/date, playlist navigation or external YouTube link, and Delete on owned posts. Reuses the Search preview component. | Initial load, empty and request errors. Polls every 15 seconds and reacts to local share events. | Compact responsive feed layout. No server paging. |
| `/my-playlists` | Connection status and management toolbar. Left list has thumbnails, titles, privacy and Load more. Right editor creates or edits title, description and visibility and lists/removes items. New playlists default to private. | Busy bar and disabled controls, announcements, inline Google/YouTube errors and optional reference ID, retry on failed initial playlist fetch, empty list/item messages. Remove uses native confirmation. | Editor and list stack at 800px. Items are text rows. |
| `/profile/:username` | Guarded route renders placeholder text only. | No profile data, fetching or editing. | No substantive layout. |
| Details dialog | Angular Material dialog with video title/channel, responsive YouTube iframe, external Watch link, optional description and cached playlist links, expandable comments. | Optional content omitted when absent. Comments load on expansion, with progress, empty, retry and action errors. Own comments have Delete. Player has external link fallback. | Viewport-constrained dialog, responsive player and narrow comment layout. |

No routed Home, My Profile, My Posts, account settings, administration, or unmatched-route screen is registered. See `ClientApp/src/app/app.module.ts` and the route-specific component folders. Width behavior is a CSS review. Touch interaction, modal keyboard and screen-reader behavior, and small-device rendering were not exercised.

### Workflows

- **Sign in or register.** Visit the login page, submit app credentials, or follow Google consent. The browser receives an app session, and search becomes accessible. Google sign-in creates or finds an app account by Google subject. An existing password account with a matching email must be linked from within that account.
- **Connect YouTube.** Sign in, choose **My Playlists → Connect YouTube**, complete Google’s consent, and return to the editor. Link Google sign-in is a separate action on this page. Reconnect repeats YouTube authorization. Disconnect clears the app’s stored grant and editor state. There is no in-app Google sign-in unlink, account deletion, password recovery, or session/device dashboard.
- **Search.** Paste a YouTube playlist URL containing `list`, enter an ID, choose a recent card, or follow a search link. After the playlist loads, search by substring of title or channel. The browser filters the loaded dataset and slices it for pagination. Discovery searches the available shared cache from the server.
- **Create/edit.** Open My Playlists, choose New playlist or select an owned playlist, enter metadata and select visibility, then Save. The saved result updates the list and becomes the current selection. Subsequent item operations act on that playlist.
- **Add/remove.** Enter an 11-character video ID or supported YouTube URL, or select Remove and confirm. The editor reloads the first item page after mutation. Previously loaded later pages are discarded. There is no video picker, clipboard-based batch workflow, playlist deletion or reordering.
- **Share/comment.** Use Share on a cached playlist/video through Search or open a video’s details and expand Comments. Shares and comments live in MySQL. They are app records. Deleting one leaves the underlying YouTube content intact.

## 3. Frontend architecture

`ClientApp/src/app/app.module.ts` bootstraps an NgModule app with eagerly imported routes, the shared module, browser animations and HTTP interceptor. `AppComponent` hosts the nav, outlet and scroll-to-top. `AuthGuard.ts` owns a readonly Angular session signal, restores the session from `GET /login/session`, and redirects to `/loggedout` when required. It cleans obsolete JWT keys from local storage. `SessionRequestInterceptor.ts` attaches the application mutation header to same-origin API requests and handles session expiry. Browser cookies carry the session. Google access and refresh tokens stay on the server.

`services/PlaylistService.ts` uses HttpClient/RxJS for cached playlists, discover, sharing, and comments, including a local share-change observable. `services/youtube.service.ts` wraps the editor endpoints with firstValueFrom and typed promise methods. Base URLs are derived from the app origin. Most state is local to components, with no general store or normalized client cache. Search and credential/discovery forms use reactive forms. My Playlists binds a draft and video input with template-driven bindings and validates again on the server.

Styling is global CSS plus component CSS/SCSS. `src/styles.css` defines light theme variables for canvas, surface, ink, muted text, border, purple accent, tint, danger, shadow, gutter and DM Sans/Segoe UI typography. It maps some Material system variables. SharedModule exports Material buttons, form fields, inputs, cards, dialog, expansion, progress, divider and paginator, with Angular forms. Icons are implemented in UI markup where used, with no dedicated icon package in package.json. Feedback uses inline alerts/status and Material progress bars. Material dialogs handle video details. There is no common toast/confirmation service.

Reusable parts include `ThumbnailPreviewComponent` (deduplicated thumbnail mosaics and missing-image handling), `SharedPostsFeedComponent` (full and preview variants), `DiscoverSearchDetailsComponent` and `CommentSectionComponent`, the shell, and global tokens. Search cards and My Playlists item rows use separate data contracts and presentation. The details dialog uses `SafePipe` for an iframe URL constructed from the YouTube video ID.

## 4. Backend and data model

`Program.cs` configures DI, EF Core, HttpClient, Data Protection, auth, rate limiting, static files and explicit SPA route fallbacks. Mutations to matched endpoints require the app request header and check Origin when present, with a Development Angular-origin exception. Authenticated responses use no-store. Login/register/Google sign-in starts share a credential rate-limit policy partitioned by client IP. `/debug/routes` exists in Development only. There is no separate worker, scheduler, cache server, or service project.

| API | Responsibilities | Access |
| --- | --- | --- |
| `POST /login/Submit`, `POST /login/Register`, `GET /login/session`, `POST /login/logout` | Credential validation, account creation, session status and clearing | Login/register public with throttling. Session requires auth. Logout can clear the browser cookie. |
| `GET /google/available`, `POST /google/signin`, `POST /google/link`, `POST /google/youtube`, `GET /google/callback` | Availability, OAuth start by purpose, code exchange, app session or connection update | Availability/sign-in/callback public with flow checks. Link/connect require Admin, Trusted or Standard. |
| `GET /playlist/GetPlaylist?playlistID=…`, `GET /playlist/GetPlaylistFromYT?playlistID=…`, `POST /playlist/RefreshPlaylist?playlistID=…`, `GET /playlist/GetPlaylists` | Cache-aware load, direct YouTube read, refresh stored set, cached history cards | Authenticated Admin, Trusted, Standard or Guest. |
| `POST /playlist/SearchVideos`, `GET /playlist/GetSharedPosts`, `GET /playlist/GetVideoComments/{videoID}` | Cached search and app-local shares/comments | Same authenticated roles. Comment ID parameter identifies a local Video row. |
| `POST /playlist/CreateSharedPost`, `POST /playlist/DeletePost` | Share cached entity, delete own share | Admin, Trusted or Standard, with owner check for delete. |
| `POST /playlist/CreateComment`, `POST /playlist/DeleteComment` | Create under current identity, delete own comment | Includes authenticated Guest role. |
| `GET /youtube/status`, `POST /youtube/disconnect`, `GET/POST /youtube/playlists`, `PUT /youtube/playlists/{id}`, `GET/POST /youtube/playlists/{id}/items`, `DELETE /youtube/playlists/{id}/items/{itemId}` | Grant status/removal, owned playlist list and metadata writes, list/insert/delete item | Admin, Trusted or Standard. Protected owner and membership checks where applicable. |

`LoginController → LoginService → LoginRepository` handles username/email login and registration. ASP.NET Core Identity password hashing upgrades legacy hashes on successful password login. The custom `BrowserSession` handler uses an HTTPS-only HttpOnly Strict cookie and validates its opaque random secret against a hash and expiry held in the existing authentication row. `BrowserSessionIssuer` issues a seven-day session. Active user state and role are read from MySQL on authentication. One stored hash per account means a new login replaces the previous session. The server-side stored field is named RefreshToken for historical reasons. It stores the app session hash, whereas Google refresh credentials live separately.

`GoogleController` and `GoogleOAuth` implement authorization-code flow with PKCE, state and a protected ten-minute Lax flow cookie. The link and YouTube callbacks also validate the originating user and session hash. The OAuth client exchanges the code and fetches UserInfo. Google email must be verified for new accounts. Existing sign-in mapping uses the Google subject. Link does not overwrite an existing different subject. Connect YouTube checks the granted scope and stores an encrypted refresh token in the user’s GoogleConnection. Sign-in/link scopes are `openid email`. YouTube connection requests `openid https://www.googleapis.com/auth/youtube`, with offline access and consent/account selection. The UI’s connected label means a credential is stored. Channel availability is only tested on a later request.

`YTPSContext` maps Users to AccountStatus, Role and UserAuthentication, with GoogleConnection keyed by user and a unique nullable Google subject. Playlist and Video link through Playlistvideo with a composite key of playlist and video plus date added. This model cannot represent two occurrences of the same video in a playlist. Videos have app-local comments with an author. Shares store author and snapshot fields for title, type, link and thumbnails. Follower, Playlistsearchhistory, Policy and RolePolicy mappings are present. The current UI and controller flows do not implement following, personal search history, policy editing or account verification. Account and role seed data in production were outside the audit.

Public load and refresh actions use sanitized messages. Other legacy playlist actions often return exception text. The YouTube path returns narrower messages and per-request diagnostic references for recognized Google/YouTube failures. Optional Azure exporter sends warning and above from GoogleController and YouTubeController only when configured. There is no application logging table. The README documents the Application Insights and workspace query variants.

## 5. YouTube integration, cache and metadata

### Public search and discover

The API-key path now uses `PublicPlaylistReader` for metadata and item reads. The key travels in a redacted header. Every item page uses a page size of 50, validates its JSON and item identities, and follows the continuation token. The reported total does not end pagination. If the terminal page reports more items than were retrieved, the read is incomplete. The reader detects token cycles and repeated playlist item IDs. [Google playlistItems.list reference](https://developers.google.com/youtube/data/reference/rest/v3/playlistItems/list)

`PublicPlaylistResult` records the outcome, failure cause, validated items, pages requested, pagination and limit flags, upstream status, and a sanitized reason. Only Complete and Empty permit a write. Its failure outcomes include incomplete retrieval, inaccessible playlist, invalid identifier, quota exhaustion, rate limiting, temporary failure, invalid response, cancellation and other upstream rejection. Success with zero items requires valid matching metadata and a valid terminal page. On a later failure the controller reports incomplete retrieval with its cause.

The defensive page cap defaults to 120 and is configurable through `PublicPlaylist:MaxPages` (Azure `PublicPlaylist__MaxPages`), bounded to 1–500. A remaining continuation token at the cap marks retrieval incomplete. The reader uses a two-minute overall deadline and a 15-second timeout per attempt. Transient reads and rate limits get up to three attempts per request. Fallback delays are 250 ms and 500 ms. Retry-After is honored up to five seconds. A longer wait ends the request without retrying early. Permanent failures and quota exhaustion receive no retries. Each upstream retry or page can consume additional quota.

`PlaylistService` reads the shared cache first, imports absent playlists, and refreshes on demand or once `UpdatedDate` exceeds `PlaylistRefreshTimeInMinutes`. Complete refreshes reconcile membership, metadata and timestamp in a single relational EF save. Removal affects only join rows. Shared Video rows, comments and other playlist memberships stay intact. Failed imports write nothing. Failed refreshes preserve membership, metadata and the prior timestamp. Automatic refresh can return stale cached results with a warning. Manual refresh returns a safe error and the browser retains its current results. Structured logs record the outcome and reference without logging keys or raw upstream responses. Existing Application Insights warning categories are preserved.

Recent cards show globally cached playlists ordered by UpdatedDate, with up to four thumbnails. Discovery still queries cached Video rows, including historically imported videos. The cache still collapses duplicate video occurrences, retains existing Video metadata, and has no background refresh or OAuth invalidation bridge. YouTube can change during a multi-page read. Complete concurrent refreshes are not serialized across app instances.

Search within a loaded playlist is an Angular title/channel substring operation. Discover performs a case-insensitive SQL substring search by title/channel and materializes matches before the service takes up to 100. A blank query samples up to four ordered windows of 25 videos, deduplicates and shuffles. Text search includes cached playlist memberships. Neither path uses YouTube `search.list` or `videos.list`.

The import drops rows by case-insensitive placeholder titles “private video” and “deleted video.” This heuristic loses actionable item identity and does not detect every kind of unavailability. Failure cases may appear as generic load errors. Managed listing returns YouTube’s item payload, with no explicit availability classification or cleanup action.

### Connected management

`YouTubeController` refreshes the protected grant for each API action. Access tokens are transient and sent as Bearer tokens to YouTube only on the server. Invalid grants, decryption failure, missing scopes, channel errors, quota errors and HTTP failures have targeted handling. Reconnect is the recovery path for invalid authorization. No in-memory token cache or automatic replay is implemented. The status endpoint checks presence, and disconnect clears the stored token locally without upstream revocation.

| App operation | YouTube calls |
| --- | --- |
| List playlists | `GET playlists?part=snippet,status&mine=true` |
| Create playlist | `POST playlists?part=snippet,status`, title/description/privacy |
| Edit metadata | `GET playlists` by ID and `GET channels?mine=true` for owner check, then `PUT playlists` with preserved default language and podcast status where returned |
| Read items | Owner check, then `GET playlistItems?part=snippet,contentDetails&playlistId=…` |
| Add video | Owner check, then `POST playlistItems?part=snippet` with video resource ID |
| Remove video | Owner check, `GET playlistItems` by item ID to confirm membership, then `DELETE playlistItems` |

OAuth list actions use 50-row pages and pass next-page tokens for a user-driven Load more. Responses are upstream JSON forwarded to the browser. List/read calls generally cost one unit and the playlist/item mutations used here cost 50 each. An item removal additionally spends three reads for authorization and membership. Each page costs separately. Actual quota allocation and remaining quota were not inspected. [Google quota calculator](https://developers.google.com/youtube/data/determine_quota_cost)

### Metadata available for future UI

| Field | Cached DTOs for Search/Discover | Raw OAuth item response and current editor |
| --- | --- | --- |
| YouTube video ID | Yes, plus local numeric Video ID on mapped DB rows | Available from contentDetails/resourceId. Editor types and displays item title, using item ID for removal. |
| Playlist item ID | Absent | Yes, top-level id and used for deletion |
| Title | Yes | Yes, displayed |
| Description | DTO and DB support it, but new imports skip setting it. Details displays it when populated. | Playlist item snippet may supply one. Editor only uses playlist description in metadata form. |
| Thumbnails | One high thumbnail URL per imported video when present. Recent/feed presentations compose previews. | Item snippet thumbnails may be returned. Playlist rows use medium/default thumbnails. Item rows do not use images. |
| Channel | Video owner channel title when provided at import | Item snippet can supply owner fields. Editor does not display them. |
| Duration | Absent | Requires `videos.list` contentDetails or another source. |
| Video publication date | DTO field exists but current mapping leaves it unset | `contentDetails.videoPublishedAt` when returned. Editor does not use it. Distinct from playlist-added date. |
| Date added | Stored on Playlistvideo and shown in Search | `snippet.publishedAt` when returned. Editor does not use it. |
| Playlist position | Absent from stored DTO/join | `snippet.position` is returned by the item snippet. Editor does not expose it. |
| Availability | Private/deleted placeholder rows dropped during import, no availability field | No typed availability policy. Status is not requested for playlist items. Reliable cleanup requires more complete provider checks and careful treatment of missing metadata. |

Google documents item positioning through `playlistItems.update`, with manual ordering and support limits for special playlists. Confirm current per-playlist eligibility and actual OAuth behavior before promising bulk operations. [Google playlist item update reference](https://developers.google.com/youtube/data/reference/rest/v3/playlistItems/update)

## 6. Data flows

```mermaid
flowchart LR
    Login["LoginComponent"] --> Submit["LoginController → LoginService"]
    Submit --> Users["MySQL user, role, account status, session hash"]
    Submit --> Cookie["Secure browser session"]
    Login --> Google["GoogleController → Google OAuth"]
    Editor["MyPlaylistsComponent"] --> Google
    Google --> Callback["Callback validates state and exchanges code"]
    Callback --> Users
    Callback --> Cookie
    Callback --> Grant["MySQL GoogleConnection stores protected grant"]
    Editor --> Manage["YouTubeService → YouTubeController"]
    Grant --> Manage
    Manage --> Refresh["Google token refresh"]
    Refresh --> API["YouTube Data API, OAuth"]
```

```mermaid
flowchart LR
    Search["Search page, URL or recent card"] --> Cached["PlaylistController → PlaylistService"]
    Cached --> DB["MySQL playlist, video and join"]
    Cached --> Import["API-key item pages and playlist metadata on import or refresh"]
    Import --> DB
    Cached --> Browser["DTO → client-side filter and paginator"]
    Discover["Discover form"] --> Query["SearchVideos → SQL title/channel matches"]
    Query --> DB
    Browser --> Details["Shared video details dialog"]
    Query --> Details
    Details --> Social["Comment endpoints → MySQL"]
```

For managed list and item retrieval, `YouTubeService` uses the session-protected controller. The controller loads the grant from MySQL, refreshes it with Google and forwards selected YouTube JSON. Item retrieval verifies ownership before reading a page. Create sends draft metadata and returns the created playlist to the editor. Update checks owner, forwards metadata and replaces the local list entry with the response. Add validates the video ID, checks ownership and inserts an item. Remove validates ownership and item membership, then deletes by item ID. Add/remove reload the first page on success. None of these operations writes the public search-cache tables.

## 7. Important debt and risks

| Severity | Finding and impact |
| --- | --- |
| Medium | The public reader validates every page. YouTube can still change during a multi-page read, and concurrent complete refreshes are not serialized across app instances. |
| High | Roles and ownership checks exist, but guest curation, member audience rules, manual verification and admin moderation are absent. The backend admits authenticated Guest to comment mutations and fetches shares/comments without verification filtering. Current role names alone cannot implement the desired community experience. |
| High | Legacy social and Discover endpoints still return exception text. Public retrieval returns safe errors and treats database lookup failures separately from cache misses. |
| High | The public cache cannot faithfully represent item identity, ordering, duplicate occurrences or availability. OAuth management has useful upstream data, but it is thinly typed and separate. This affects safe batch edits and any combined search/editor experience. |
| Medium | OAuth ownership checks repeat API reads and token refresh on each action. Confirm actual key-ring persistence, consent/verification and production channel authorization before scaling. Observed `channelNotFound` confirms a failed connected read in earlier testing. |
| Medium | Return paths and form state are page-local. Direct route navigation is handled via explicit server fallbacks and initial snapshots. There is no centralized activity or selection store for cross-page operations. |
| Medium | Full feed polling and wide Discover materialization can grow expensive. Public search loads a whole capped playlist and public retrieval buffers the validated pages before writing. There is no shared app-level paging/index strategy or API change polling worker. |
| Medium | Shares snapshot metadata and some paths repeat lookups. Sharing error feedback is uneven. Different DTOs, form styles and error shapes make interfaces harder to compose. |
| Medium | Angular’s initial JS/CSS bundle exceeds its configured warning threshold. Eager routes and legacy assets, including a bundled SuikaClone asset directory with no routed game, merit review. Build size numbers below describe initial chunks only. |
| Medium | Angular specs are smoke-level. A focused backend suite covers public retrieval and reconciliation. No end-to-end suite was found. Focus, tab order, keyboard behavior, player fallback and real mobile layouts require verification. Some interactive content has ARIA labels and live states already. |
| Low | Profile placeholders, stale DTOs including CounterStrikeLineUp, unused models, legacy test bootstrap/configuration and nullable compiler warnings increase orientation cost. No LineUps controller was found. |

## 8. Development and verification

- Backend from repo root: `dotnet run --project YTPlaylistSearcherWebApp`. Project profile uses HTTPS 7298 and HTTP 5143, Development and SpaProxy. Angular runs on HTTPS 44422. Follow the project’s README for trusted dev certificates. Run backend and `npm start` from `ClientApp` for the individual processes when needed. Angular’s proxy forwards playlist, login, Google, YouTube and debug requests to ASP.NET. Same-origin HTTPS is relevant to secure cookies and exact Google redirect URIs.
- Prerequisites are the pinned SDK, Node compatible with package.json (^22.22.3, ^24.15.0 or ^26.0.0), installed locked frontend dependencies and a compatible MySQL database. Configure `ConnectionStringYTPS`, `YTKey` and `PlaylistRefreshTimeInMinutes`. For Google, apply `Data/add-google-connections.sql` in the appropriate environment and supply `Google:ClientId`, `Google:ClientSecret`, `Google:AppOrigin` plus matching consent/client callbacks. Azure uses double underscores for nested keys. Telemetry is enabled separately with `Telemetry:ExportGoogleDiagnostics` and `APPLICATIONINSIGHTS_CONNECTION_STRING`. See `ClientApp/README.md`. No values are included in this report.
- Build with `dotnet build` and `npm run build -- --configuration production` inside ClientApp. `dotnet publish YTPlaylistSearcherWebApp -c Release` runs package installation plus production client build and copies dist into the server artifact. Deployment requires compatible ASP.NET runtime for framework-dependent publishing or an appropriate self-contained Windows artifact. Publish/deploy was not attempted during discovery.
- `npm test -- --watch=false --browsers=ChromeHeadless` invokes Karma/Jasmine. Eight checked-in component specs exercise component creation. Repository development conventions are in root AGENTS.md. There is no EF migrations project in this checkout.
- **Discovery baseline** with existing dependencies on SDK 11.0.100 and Node 22.22.3. `dotnet build --no-restore` passed with 11 warnings and no errors after opting out of CLI telemetry to avoid a sandbox registry error. The Angular production build passed with a 920.03 kB initial bundle, 201.03 kB estimated transfer versus the 500 kB warning budget. Output went to a temporary directory. Karma compiled the browser test bundle and started, then ChromeHeadless failed to launch, so no spec results were established.
- **Milestone 1.1** — Backend and Angular production builds passed with existing warnings. All 26 backend cases passed using simulated HTTP and in-memory SQLite. Run dotnet test YTPlaylistSearcherWebApp.sln to repeat the suite. Live YouTube, MySQL and browser behavior remain for manual verification. No new production configuration or migration is required.
- **Unverified** live database constraints and seeded roles, remote workflow/deployment settings, actual OAuth consent and mutation behavior, quota allocation and scale, and interactive rendering across browsers and devices. No dependencies were installed, no configuration was changed and no service was deployed for this audit.

## 9. Planning considerations

- Preserve fast within-playlist search, linkable search results, thumbnail previews, accessible dialog primitives and cache-backed discovery when evaluating UI changes.
- Decide whether “global search” means the shared public cache, every owned YouTube playlist, or access-controlled community collections. These have different availability, filtering, freshness and privacy requirements.
- Establish an item-level view model for management before multi-item tools. Include stable item ID, video ID, position, mutation eligibility and provenance. Decide whether private playlist indexing will be transient or persistent and explicitly isolate it from community data.
- Plan for pagination, item-level mutation results and rate/quota limits before promising reorder, clone, or merge. Decide how selections persist across pages and how to show partial results and stale state.
- Specify guest curation, member visibility and verification/moderation policy before choosing account and feed navigation. Preserve independent controls for app sign-in and YouTube permission.
- Treat desktop/mobile layout and dark mode as design decisions backed by real device and keyboard verification. Existing tokens and Material components provide places to extend consistency. These findings inform planning without committing to a redesign sequence.

