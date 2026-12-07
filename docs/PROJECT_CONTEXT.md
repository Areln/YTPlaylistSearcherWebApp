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
| Shell | Authenticated desktop pages share a sticky sidebar (240px expanded, 64px collapsed) and a compact header with page context and an account menu for settings, appearance and logout. Search has a document scroll shortcut. | Router-driven current page, accessible skip link, persisted desktop width, and inline logout errors. The existing guard redirects signed-out deep links to sign-in. | At 767px and below the header opens a modal drawer with focus management. Main uses 16–24px gutters, container queries and page-level width constraints. |
| `/loggedout` | App intro and sign-in and registration forms. Google button appears after an availability check. Credentials sign in or create an app account, then navigate to search. | Progress and inline errors, password confirmation feedback and OAuth callback messages. | Form layout uses component CSS, with narrow-width styling. |
| `/`, `/search` | Hero with playlist URL/ID input, previously searched playlist cards and a Recently shared preview. Choosing a card loads it. Sidebar links to full feed when there are more than five posts. | Progress and load error on search. Cards and feed have independent loading, error and empty states. | Search/sidebar stack around 880px. Cards and controls adapt at smaller breakpoints. |
| `/search/:id`, or selected playlist on Search | Auto-loads the route ID on initialization. Shows playlist title and owner, refresh, deselect and share actions, title/channel search, clear, video cards and paginator. Cards open details, watch on YouTube or share a video. | Progress, safe errors, stale-data warning and distinct empty/filter states. Failed manual refresh keeps the current results. Sharing from Search has no explicit success or failure presentation. | Video cards and form controls reflow at 540px and 360px. |
| `/discover` | Title/channel form, Search and Clear, result count and thumbnail grid. Blank query browses a sample. Selecting a video opens the details dialog. | Progress bar, inline error with Retry and explicit empty results. | Grid and form adapt to viewport width. |
| `/shared` | Full shared feed with thumbnails, author/date, playlist navigation or external YouTube link, and Delete on owned posts. Reuses the Search preview component. | Initial load, empty and request errors. Polls every 15 seconds and reacts to local share events. | Compact responsive feed layout. No server paging. |
| `/my-playlists`, `/my-playlists/:playlistId` | Dedicated playlist navigation, selected detail and focused management forms, or connection onboarding and recovery. | Paged, ownership-validated private workspace. | Desktop panel and detail or narrow list-to-detail. |
| `/profile/:username` | Guarded route renders placeholder text only. | No profile data, fetching or editing. | No substantive layout. |
| Details dialog | Angular Material dialog with video title/channel, responsive YouTube iframe, external Watch link, optional description and cached playlist links, expandable comments. | Optional content omitted when absent. Comments load on expansion, with progress, empty, retry and action errors. Own comments have Delete. Player has external link fallback. | Viewport-constrained dialog, responsive player and narrow comment layout. |

No routed Home, My Profile, My Posts, administration, or unmatched-route screen is registered. See `ClientApp/src/app/app.module.ts` and the route-specific component folders. Physical-device and live screen-reader verification remain pending.

### Workflows

- **Sign in or register.** Visit the login page, submit app credentials, or follow Google consent. The browser receives an app session, and search becomes accessible. Google sign-in creates or finds an app account by Google subject. An existing password account with a matching email must be linked from within that account.
- **Connect YouTube.** Sign in, choose **My Playlists → Connect YouTube**, complete Google’s consent, and return to the editor. Link Google sign-in is a separate action under Account Settings → Connections. Reconnect repeats YouTube authorization. Disconnect clears the app’s stored grant and editor state. There is no in-app Google sign-in unlink, account deletion, password recovery, or session/device dashboard.
- **Search.** Paste a YouTube playlist URL containing `list`, enter an ID, choose a recent card, or follow a search link. After the playlist loads, search by substring of title or channel. The browser filters the loaded dataset and slices it for pagination. Discovery searches the available shared cache from the server.
- **Create/edit.** Open My Playlists, choose New playlist or choose Edit details on an owned playlist, enter metadata and select visibility, then Save. The saved result updates the list and becomes the current selection. Subsequent item operations act on that playlist.
- **Add/remove.** Enter an 11-character video ID or supported YouTube URL, or select Remove and confirm. The editor reloads the first item page after mutation. Previously loaded later pages are discarded. There is no video picker, clipboard-based batch workflow, playlist deletion or reordering.
- **Share/comment.** Use Share on a cached playlist/video through Search or open a video’s details and expand Comments. Shares and comments live in MySQL. They are app records. Deleting one leaves the underlying YouTube content intact.

### Account Settings and connection state (Milestone 2.3)

The authenticated header account menu links to guarded `/settings` and `/settings?section=connections`. Account Settings reads the username from the existing session DTO and provides Account, Connections and Appearance sections. Appearance shares the browser-local preference service with the menu and signed-out header. The ASP.NET SPA fallback serves direct visits to Settings.

Google sign-in and YouTube playlist access use separate controls and the existing OAuth scopes. The connection state service shares one in-memory check per active browser session across My Playlists and Settings. Status reads coalesce. Logout or session expiry invalidates local state and older responses are ignored. A status error is shown as unavailable. “Authorization saved” means a stored grant is present. Actual playlist requests can return a missing, invalid or expired grant, unavailable channel, provider error or quota result. My Playlists offers Connect during onboarding and Reconnect for authorization and channel errors, with read retry for temporary problems.

OAuth initiators send an optional `from=settings|playlists` identifier. Linking returns to Settings Connections. YouTube authorization returns to Connections or My Playlists according to the protected flow cookie. The backend accepts only the fixed local destinations and retains state, PKCE, application session and role protections. The Google OAuth callback URI and scopes stay the same.

Disconnect requires confirmation and removes only the app-stored YouTube grant. The frontend then clears managed workspace state and rechecks the existing status endpoint. Application sign-in, the linked Google identity, playlists and videos are retained. Users can manage upstream consent from their Google account. Remote revocation is a public launch consideration. No live grant validation calls were added to the connection badges.

Release builds and 64 backend and 44 Angular tests passed. A mocked desktop and mobile-width Chrome review checked account navigation, theme changes, status handling, disconnect and authorization recovery. Live OAuth, production MySQL and physical devices remain to be checked.

### Playlist management workspace (Milestone 3.1)

`MyPlaylistsComponent` owns the connection, routing, two paged collections and existing mutations. `PlaylistNavigationComponent` renders loaded playlists and emits filter, selection, paging and panel actions. Playlists use playlist IDs and video occurrences use playlist item IDs. A playlist filter matches names case-insensitively in the loaded collection. Additional pages apply the same filter and overlapping IDs merge. Incomplete lists remain visibly incomplete. Video and metadata failures appear in the detail region and list failures appear in playlist navigation.

The guarded `/my-playlists/:playlistId` route retains the list when switching within the workspace. A direct link outside the first page uses `GET /youtube/playlists/{id}`. The endpoint validates the ID, uses the current encrypted YouTube grant and checks the provider playlist's owning channel before returning the existing managed DTO. Missing and non-owned playlists share a 404 response. Normal selection from loaded rows continues to use the existing ownership-validated item read. Direct resolution adds a metadata lookup and, for a returned playlist, one channel check. It never exhausts all owned pages. OAuth still returns to the fixed My Playlists base route or Settings Connections.

Selection is restored by URL and revalidated on refresh. Private metadata, filters and videos live in the workspace instance and are cleared on destruction, account change or known disconnection. The only persisted workspace values are panel width and collapse preference. The panel defaults to 300px, accepts 240–400px where space allows and reserves 440px for detail. At 739px or less of available content width, the workspace shows a list or detail view. Desktop scrolling uses a sticky playlist panel with an independently scrolling list. Videos use document scrolling with a sticky toolbar. The existing scroll-to-top action still targets the document.

New playlist, Edit details and Add video open focused inline forms. Drafts prompt before navigation discards them. Individual removal continues to confirm and use the occurrence ID. Writes retain the existing success, failed-refresh and uncertain-outcome behavior. The playlist header, video toolbar and occurrence list are extension points for later search, sorting, bulk actions and video metadata. Full library search and indexing remain planned.

The Release build and Angular production build passed. Tests covered 68 backend cases and 49 Angular specs. Mocked browser checks exercised history, direct routes, partial filtering, pagination, draft protection, keyboard and pointer resize, scrolling and mobile focus. Live YouTube, production and physical device checks remain pending.

### Playlist lifecycle dialogs (Milestone 3.2)

The workspace keeps Add video, Edit details, Open in YouTube and the overflow trigger next to playlist metadata. The overflow menu contains Refresh playlist and Delete playlist. A shared Angular Material metadata dialog defaults creation to Private and edits existing title, description and visibility. A separate delete dialog shows the target and requires acknowledgment. Dialogs retain input on failure, block duplicate actions and dismissal during writes, and restore focus. Confirmed creation opens a new route, clearing a conflicting filter. Metadata edits preserve loaded videos. Successful deletion clears the target and replaces the active URL with the overview.

DELETE /youtube/playlists/{id} requires the existing app session and roles, mutation protections, a YouTube grant, a valid identifier and a live owned-channel check. It sends a single provider DELETE and returns 204 on success. The existing youtube scope is sufficient. The write costs 50 YouTube units plus two ownership reads. Refresh reads metadata and the first item page, each through existing ownership checks. Verification after an uncertain deletion reads only owned playlist metadata. Missing or non-owned results establish that the account cannot access the playlist. They cannot prove the original deletion succeeded.

Before a managed delete or an edit to Private, the backend transaction evicts the matching cached playlist and its membership rows. If eviction fails, the upstream write is skipped. Shared playlist posts without a matching cache entry are hidden in feed reads, with post records retained. Video records, comments and other playlist memberships are unaffected. Definitively rejected writes can leave a previously public playlist uncached until a successful public lookup. Changes made outside the app, responses already sent to open tabs, and a concurrent cold public import that overlaps the provider write can leave stale snapshots. There is no durable invalidation marker or background reconciliation. Unlisted playlists continue to follow existing public lookup rules.

Backend tests use mocked Google/YouTube and SQLite. Browser scenarios use mock playlists and cover form validation, draft preservation after failed writes, confirmation, verified recovery and route cleanup. Live Google, YouTube, Azure and production MySQL verification remain pending.

## 3. Frontend architecture

`ClientApp/src/app/app.module.ts` bootstraps an NgModule app with eagerly imported routes, the shared module, browser animations and HTTP interceptor. `AppComponent` projects its single router outlet into `AppShellComponent`. The shell shares navigation between sticky desktop chrome and a CDK overlay drawer. It derives context from the router and persists desktop collapse independently of theme. Routed pages use document scrolling. The sidebar and dialogs can scroll independently. `AuthGuard.ts` owns a readonly Angular session signal, restores the session from `GET /login/session`, and redirects to `/loggedout` when required. It cleans obsolete JWT keys from local storage. `SessionRequestInterceptor.ts` attaches the application mutation header to same-origin API requests and handles session expiry. Browser cookies carry the session. Google access and refresh tokens stay on the server.

`services/PlaylistService.ts` uses HttpClient/RxJS for cached playlists, discover, sharing, and comments, including a local share-change observable. `services/youtube.service.ts` wraps the editor endpoints with firstValueFrom and typed promise methods. Base URLs are derived from the app origin. Most state is local to components, with no general store or normalized client cache. Search and credential/discovery forms use reactive forms. My Playlists binds a draft and video input with template-driven bindings and validates again on the server.

Styling uses semantic light/dark tokens in `ClientApp/src/design-tokens.css`, shared primitives in `src/styles.css`, and component layout CSS/SCSS. `src/material-theme.scss` uses Angular Material 22 Sass theme and override mixins. The root scheme covers Material overlays, native controls, and sign-in. `AppearanceService` persists System, Light or Dark in browser storage, and the index bootstrap applies explicit choices before paint. The authenticated header uses a Material account menu. The signed-out header exposes Appearance directly. Read [Design system](DESIGN_SYSTEM.md) for palettes, sizing, typography and accessibility conventions. SharedModule exports Material buttons, form fields, inputs, cards, dialog, expansion, progress, divider and paginator with Angular forms. Feedback uses inline alerts/status and Material progress bars. Material dialogs handle video details. Icons use component markup, and the app has no dedicated icon or toast library.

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
| `GET /youtube/status`, `POST /youtube/disconnect`, `GET/POST /youtube/playlists`, `GET/PUT/DELETE /youtube/playlists/{id}`, `GET/POST /youtube/playlists/{id}/items`, `DELETE /youtube/playlists/{id}/items/{itemId}` | Grant status/removal, owned playlist list and metadata read/write, list/insert/delete item | Admin, Trusted or Standard. Protected owner and membership checks where applicable. |

`LoginController → LoginService → LoginRepository` handles username/email login and registration. ASP.NET Core Identity password hashing upgrades legacy hashes on successful password login. The custom `BrowserSession` handler uses an HTTPS-only HttpOnly Strict cookie and validates its opaque random secret against a hash and expiry held in the existing authentication row. `BrowserSessionIssuer` issues a seven-day session. Active user state and role are read from MySQL on authentication. One stored hash per account means a new login replaces the previous session. The server-side stored field is named RefreshToken for historical reasons. It stores the app session hash, whereas Google refresh credentials live separately.

`GoogleController` and `GoogleOAuth` implement authorization-code flow with PKCE, state and a protected ten-minute Lax flow cookie. The link and YouTube callbacks also validate the originating user and session hash. The OAuth client exchanges the code and fetches UserInfo. Google email must be verified for new accounts. Existing sign-in mapping uses the Google subject. Link does not overwrite an existing different subject. Connect YouTube checks the granted scope and stores an encrypted refresh token in the user’s GoogleConnection. Sign-in/link scopes are `openid email`. YouTube connection requests `openid https://www.googleapis.com/auth/youtube`, with offline access and consent/account selection. The UI’s connected label means a credential is stored. Channel availability is only tested on a later request.

`YTPSContext` maps Users to AccountStatus, Role and UserAuthentication, with GoogleConnection keyed by user and a unique nullable Google subject. Playlist and Video link through Playlistvideo with a composite key of playlist and video plus date added. This model cannot represent two occurrences of the same video in a playlist. Videos have app-local comments with an author. Shares store author and snapshot fields for title, type, link and thumbnails. Follower, Playlistsearchhistory, Policy and RolePolicy mappings are present. The current UI and controller flows do not implement following, personal search history, policy editing or account verification. Account and role seed data in production were outside the audit.

API failures use the standardized problem response described below. The YouTube path returns narrower messages and per-request diagnostic references for recognized Google/YouTube failures. Optional Azure exporter sends warning and above from GoogleController, YouTubeController and the centralized API error handler when configured. There is no application logging table. The README documents the Application Insights and workspace query variants.

### API errors and operation safety (Milestone 1.2)

API failures return `application/problem+json` with `status`, a safe `title`, stable `code`, and `reference`. Framework binding failures include an `errors` map with field names and safe descriptions. Examples include `validation_failed` (400), `authentication_required` (401), `permission_denied` (403), `not_found` (404), data `conflict` (409), `rate_limited` (429), `youtube_quota_exceeded` (503), `upstream_unavailable`, and `internal_error`. Public cache failure codes include `playlist_incomplete`. The original cached-read warning and Google OAuth browser callback redirects remain supported.

`ApiErrors` centralizes framework and unexpected failures, suppresses raw exception text and logs endpoint, status, error type and reference. Unexpected errors include a server-only stack. Known relational duplicate/reference/locking errors and EF concurrency exceptions map to conflict. The opt-in Application Insights exporter includes centralized warnings/errors along with the previously selected Google and YouTube categories. Credential request headers are redacted. YouTube and Google clients do not follow redirects for credential-bearing requests.

Registration checks username and email collisions and commits the account and session before issuing the cookie. Google linking/connection validates the originating session inside the local transaction. Public cache reconciliation re-reads and checks the cache snapshot in a serializable transaction after the complete remote read. An overlapping change can return current cached data or a conflict for manual refresh. Community mutations validate references, derive authors from the authenticated user ID and scope deletes by primary key and author in a single SQL statement. Missing and disallowed deletes return the same 404. The current product roles remain in place.

The Angular `apiError` utility consumes the problem format and provides fallback messages for transport or unstructured errors. Session expiry redirects to sign-in, while a missing YouTube grant uses a 409 with separate reconnect guidance. Search discards a request when the route switches to another playlist. Feedback and in-flight guards prevent repeated clicks in search share, feed delete, comments, login and managed playlist operations.

Managed writes are sent once. If YouTube acknowledges a change but a subsequent read fails, the editor keeps the success notice and offers a refresh. If a transport failure or ambiguous HTTP status leaves the write outcome unknown, the editor requires a fresh read before retry. There is no server-wide idempotency key or transaction spanning Google and MySQL. Cross-tab submissions and provider changes during a read can still conflict. The database has no unique username/email or public external-ID constraints in the checked-in model. Production MySQL locking and OAuth callback behavior still require live verification.

## 5. YouTube integration, cache and metadata

### Public search and discover

The API-key path now uses `PublicPlaylistReader` for metadata and item reads. The key travels in a redacted header. Every item page uses a page size of 50, validates its JSON and item identities, and follows the continuation token. The reported total does not end pagination. If the terminal page reports more items than were retrieved, the read is incomplete. The reader detects token cycles and repeated playlist item IDs. [Google playlistItems.list reference](https://developers.google.com/youtube/data/reference/rest/v3/playlistItems/list)

`PublicPlaylistResult` records the outcome, failure cause, validated items, pages requested, pagination and limit flags, upstream status, and a sanitized reason. Only Complete and Empty permit a write. Its failure outcomes include incomplete retrieval, inaccessible playlist, invalid identifier, quota exhaustion, rate limiting, temporary failure, invalid response, cancellation and other upstream rejection. Success with zero items requires valid matching metadata and a valid terminal page. On a later failure the controller reports incomplete retrieval with its cause.

The defensive page cap defaults to 120 and is configurable through `PublicPlaylist:MaxPages` (Azure `PublicPlaylist__MaxPages`), bounded to 1–500. A remaining continuation token at the cap marks retrieval incomplete. The reader uses a two-minute overall deadline and a 15-second timeout per attempt. Transient reads and rate limits get up to three attempts per request. Fallback delays are 250 ms and 500 ms. Retry-After is honored up to five seconds. A longer wait ends the request without retrying early. Permanent failures and quota exhaustion receive no retries. Each upstream retry or page can consume additional quota.

`PlaylistService` reads the shared cache first, imports absent playlists, and refreshes on demand or once `UpdatedDate` exceeds `PlaylistRefreshTimeInMinutes`. Complete refreshes reconcile membership, metadata and timestamp in a single relational EF save. Removal affects only join rows. Shared Video rows, comments and other playlist memberships stay intact. Failed imports write nothing. Failed refreshes preserve membership, metadata and the prior timestamp. Automatic refresh can return stale cached results with a warning. Manual refresh returns a safe error and the browser retains its current results. Structured logs record the outcome and reference without logging keys or raw upstream responses. Public reader outcome logs stay available in the app logger. The centralized API handler exports warnings and errors when telemetry is enabled.

Recent cards show globally cached playlists ordered by UpdatedDate, with up to four thumbnails. Discovery still queries cached Video rows, including historically imported videos. The cache still collapses duplicate video occurrences, retains existing Video metadata, and has no background refresh or OAuth invalidation bridge. YouTube can change during a multi-page read. Cache writes use a serializable transaction. Cross-instance MySQL behavior remains unverified.

Search within a loaded playlist is an Angular title/channel substring operation. Discover performs a case-insensitive SQL substring search by title/channel and materializes matches before the service takes up to 100. A blank query samples up to four ordered windows of 25 videos, deduplicates and shuffles. Text search includes cached playlist memberships. Neither path uses YouTube `search.list` or `videos.list`.

The import drops rows by case-insensitive placeholder titles “private video” and “deleted video.” This heuristic loses actionable item identity and does not detect every kind of unavailability. Failure cases may appear as generic load errors. Managed listing returns YouTube’s item payload, with no explicit availability classification or cleanup action.

### Connected management

`YouTubeController` refreshes the protected grant for each API action. Access tokens are transient and sent as Bearer tokens to YouTube only on the server. Invalid grants, decryption failure, missing scopes, channel errors, quota errors and HTTP failures have targeted handling. Reconnect is the recovery path for invalid authorization. No in-memory token cache or automatic replay is implemented. The status endpoint checks presence, and disconnect clears the stored token locally without upstream revocation.

| App operation | YouTube calls |
| --- | --- |
| List playlists | `GET playlists?part=snippet,status,contentDetails&mine=true` |
| Create playlist | `POST playlists?part=snippet,status`, title/description/privacy |
| Edit metadata | `GET playlists` by ID and `GET channels?mine=true` for owner check, then `PUT playlists` with preserved default language and podcast status where returned |
| Read items | Owner check, then `GET playlistItems?part=snippet,contentDetails&playlistId=…` |
| Add video | Owner check, then `POST playlistItems?part=snippet` with video resource ID |
| Remove video | Owner check, `GET playlistItems` by item ID to confirm membership, then `DELETE playlistItems` |

OAuth list actions use 50-row pages and pass next-page tokens for a user-driven Load more. Managed endpoints return app-owned JSON mapped from separate upstream types. List/read calls generally cost one unit and the playlist/item mutations used here cost 50 each. An item removal additionally spends three reads for authorization and membership. Each page costs separately. Actual quota allocation and remaining quota were not inspected. [Google quota calculator](https://developers.google.com/youtube/data/determine_quota_cost)

### Managed contracts and pagination (Milestone 1.3)

The application contracts are in `DTOs/ManagedPlaylistDTO.cs`, provider response shapes in `Models/YouTubeManagementResponse.cs`, and validation/mapping in `Mappers/ManagedPlaylistMapper.cs`. Angular uses `ClientApp/src/app/services/managed-playlist.ts`. The controller maps list, create, and update responses through the existing error and write-outcome handling. Account and OAuth tokens stay server-side. Managed playlist rows remain in memory, with no write to the shared cache.

- A managed playlist has `playlistId` and nullable title, description, visibility, owning channel ID/title, video count, publication date, default language and podcast status. Thumbnail variants carry a URL and optional dimensions. The owned list requests contentDetails for itemCount on its existing call. Create/update use snippet,status, so counts can be null on write responses.
- A managed item has `playlistItemId` and optional `videoId`, returned parent `playlistId`, position, title, description, thumbnails, video owner ID/title, adding channel, date added, and original publication date. Video duration is null with the current provider parts. Valid occurrences survive missing snippets or images. Invalid required identity or a mismatched parent makes the upstream response invalid.
- `hasRemovalIdentity` indicates that the item ID and the requested parent are both present and validated. Mutation endpoints still verify ownership, exact item ID and membership. Use item ID for occurrence operations and video ID for future copy, comparison and duplicate detection.
- Lists return `items`, `nextPageToken`, `hasMore`, nullable provider `totalCount`, and `isComplete`. On the wire, `isComplete` indicates that one initial page establishes completeness. Angular tracks the full chain in `ManagedCollection` and marks it complete only after a terminal page without a token cycle or reported count shortfall. Overlapping pages merge by playlist or occurrence ID, preserving distinct occurrences of the same video. Load more remains user-driven and incomplete chains offer a reload.
- Optional metadata uses only existing requests. Owned-playlist listing adds contentDetails to the same one-unit playlists.list call. Ownership, membership and write call counts stay the same. Future enrichment can batch distinct video IDs into videos.list requests and attach durations by video ID while retaining item ID per occurrence. Availability cleanup requires stronger evidence. YouTube lists can shift between pages, so completeness describes the traversal rather than an atomic provider snapshot. [YouTube playlists.list](https://developers.google.com/youtube/data/reference/rest/v3/playlists/list) · [YouTube playlist item metadata](https://developers.google.com/youtube/data/reference/rest/v3/playlistItems)

### Metadata available for future UI

| Field | Cached DTOs for Search/Discover | App-owned managed DTO and current editor |
| --- | --- | --- |
| YouTube video ID | Yes, plus local numeric Video ID on mapped DB rows | Nullable videoId from contentDetails or resourceId. Distinct playlistItemId is authoritative for the occurrence. |
| Playlist item ID | Absent | Yes, playlistItemId is used for rendering, pagination merge and removal |
| Title | Yes | Yes, displayed |
| Description | DTO and DB support it, but new imports skip setting it. Details displays it when populated. | Mapped when present. The editor uses the playlist description in the metadata form. |
| Thumbnails | One high thumbnail URL per imported video when present. Recent/feed presentations compose previews. | Thumbnail variants carry HTTPS URLs and optional dimensions. Playlist rows use medium/default thumbnails. Item rows do not use images. |
| Channel | Video owner channel title when provided at import | Video owner ID/title are separate from the playlist owner and the channel that added the item. |
| Duration | Absent | Duration is null. Future enrichment can request videos.list contentDetails in batches. |
| Video publication date | DTO field exists but current mapping leaves it unset | Mapped as videoPublishedAt when present and valid. |
| Date added | Stored on Playlistvideo and shown in Search | Mapped as addedAt when present and valid. |
| Playlist position | Absent from stored DTO/join | Mapped as zero-based position when valid, otherwise null. |
| Availability | Private/deleted placeholder rows dropped during import, no availability field | Recognizable private/deleted placeholders without uploader metadata are unavailable. Other items are unknown. Missing IDs or images alone are insufficient to determine deletion. |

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

For managed list and item retrieval, `YouTubeService` uses the session-protected controller. The controller loads the grant from MySQL, refreshes it with Google and maps the selected provider data to app-owned DTOs. Item retrieval verifies ownership before reading a page. Create sends draft metadata and returns the created playlist to the editor. Update checks owner, forwards metadata and replaces the local list entry with the response. Add validates the video ID, checks ownership and inserts an item. Remove validates ownership and item membership, then deletes by item ID. Add/remove reload the first page on success. None of these operations writes the public search-cache tables.

## 7. Important debt and risks

| Severity | Finding and impact |
| --- | --- |
| Medium | The public reader validates every page. YouTube can still change during a multi-page read, and MySQL cross-instance contention and deployment-specific isolation need live verification. |
| High | Roles and ownership checks exist, but guest curation, member audience rules, manual verification and admin moderation are absent. The backend admits authenticated Guest to comment mutations and fetches shares/comments without verification filtering. Current role names alone cannot implement the desired community experience. |
| High | API errors use safe problem responses. Database failures are separated from cache misses and raw upstream bodies stay off the failure response. |
| High | The public cache cannot faithfully represent item identity, ordering, duplicate occurrences or availability. OAuth management has useful upstream data, but it is strongly typed and separate from the public cache. This affects safe batch edits and any combined search/editor experience. |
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
- **Milestone 1.2** — Both builds passed. All 43 backend cases passed using simulated HTTP and isolated SQLite, including the Milestone 1.1 regressions. All 14 Angular specs passed in ChromeHeadless. Live Google, YouTube and MySQL behavior was not exercised.
- **Milestone 1.3** — Both builds passed. All 57 backend cases passed using simulated HTTP and isolated SQLite. All 22 Angular specs passed in ChromeHeadless. Live YouTube and production behavior remain for manual verification.
- **Milestone 2.1** — The Angular production build and .NET Release build passed. All 28 Angular specs and 57 backend tests passed. The 939.21 kB Angular initial bundle remains above its 500 kB warning threshold. Headless Chrome visually verified Sign in, Search and the shared preview, My Playlists, and the video details and comments overlay with mock API data in both themes. Browser checks verified stored preferences, live system switching, keyboard field focus and a 390px-wide Search viewport. Live playback, assistive technology and physical-device checks remain pending.
- **Milestone 2.2** — Angular production and .NET Release builds passed. All 35 Angular specs and 57 backend tests passed. Chrome with mocked API data verified 390, 1360, 1920 and 3440 CSS px, plus an effective 960px reflow check. The review covered sidebar persistence, router selection, protected deep links, back/forward navigation, document scrolling, drawer dismissal and focus restoration, and the settled light dialog surface. Real devices, assistive technology and live YouTube playback remain outside this review.
- **Unverified** live database constraints and seeded roles, remote workflow/deployment settings, actual OAuth consent and mutation behavior, quota allocation and scale, and interactive rendering across browsers and devices. No dependencies were installed, no configuration was changed and no service was deployed for this audit.

## 9. Planning considerations

- Preserve fast within-playlist search, linkable search results, thumbnail previews, accessible dialog primitives and cache-backed discovery when evaluating UI changes.
- Decide whether “global search” means the shared public cache, every owned YouTube playlist, or access-controlled community collections. These have different availability, filtering, freshness and privacy requirements.
- Establish an item-level view model for management before multi-item tools. Include stable item ID, video ID, position, mutation eligibility and provenance. Decide whether private playlist indexing will be transient or persistent and explicitly isolate it from community data.
- Plan for pagination, item-level mutation results and rate/quota limits before promising reorder, clone, or merge. Decide how selections persist across pages and how to show partial results and stale state.
- Specify guest curation, member visibility and verification/moderation policy before choosing account and feed navigation. Preserve independent controls for app sign-in and YouTube permission.
- Treat desktop/mobile layout and dark mode as design decisions backed by real device and keyboard verification. Existing tokens and Material components provide places to extend consistency. These findings inform planning without committing to a redesign sequence.


## Managed video presentation (Milestone 3.3)

The managed table consumes existing DTOs and uses stable occurrence IDs. The workspace owns paging and mutations. Dates retain separate meanings, duration is unavailable, and optional playback uses a fixed YouTube origin without accessing the public cache.

The Release and production builds, 79 backend tests and 59 Angular specs passed. Mocked Chrome covered desktop and mobile layouts, private details, failed insertion, occurrence removal and paging. Live playback, clipboard permissions, physical hardware and production remain unverified.

## Within-playlist search (Milestone 4.1)

The managed video toolbar derives a view from the selected playlist’s in-memory occurrence collection. Each whitespace-delimited title/channel term must match. Sorts use title, owner channel, date added, publication date, or original provider position, with missing values last. Filters combine channel, supplied metadata status, and inclusive UTC date ranges. A bounded sequential traversal reuses loaded pages and follows existing server-validated continuation tokens. It stops on cancellation, errors, token cycles, or after 120 automatic continuation pages. Results remain provisional until the terminal page passes completeness checks. This traversal is not an atomic YouTube snapshot. Cancellation unsubscribes from the HTTP request and selection/account guards reject late data. Confirmed item writes refresh the first page and can rebuild an active view. Failed refreshes retain stale data with a warning. Criteria remain in memory across layout and dialog interactions and reset when selection or account changes.

Both production builds, 79 backend tests and 65 Angular specs passed. Mocked Chrome exercised successful traversal, progressive counts, provider failure, retry, combined filters, empty matches, and desktop/mobile rendering. Live YouTube, production and physical hardware verification remain pending.

## Personal library (Milestone 4.2)

All Videos is a guarded static route at /my-playlists/all-videos, registered before the managed playlist ID matcher. The existing SPA fallback serves it. PersonalLibraryService retains at most one displayed scan and one refresh scan plus one complete selected-playlist seed in memory for the current browser session. A fresh load explicitly enumerates owned playlists, then reads each playlist sequentially with two concurrent workers. Existing ManagedCollection logic validates terminal completeness, merges overlapping item IDs, and detects token cycles. Each scan and all its continuations share a budget of 240 estimated YouTube units. Enumeration reserves one unit and item pages reserve three, including both ownership checks. The 4.1 cap is not reused because the aggregate library budget already bounds item pages to at most 79. A stopped scan preserves its pages. Global quota or rate errors halt the queue. Auth loss clears the snapshot. Explicit refresh stages a replacement and retains prior results labeled stale until a complete replacement is available. Confirmed or uncertain managed writes and explicit playlist refresh invalidate a previously loaded snapshot. This is a point-in-time traversal, and changes made in YouTube may need a refresh.

The .NET Release and Angular production builds passed with 79 backend tests and 73 Angular specs. Headless Chrome reviewed explicit loading, provisional results, failed-page continuation, memberships, route reuse and responsive layout using mocks. A local Release smoke test served the direct All Videos route. Live YouTube and production remain unverified.

## Persistent playback (Milestone 4.5.1)

The authenticated shell owns the persistent single-video player and a server-side eligibility gate. Managed playback survives internal routes. The architecture describes visibility, session cleanup and privacy requirements. [Playback architecture](PLAYBACK_ARCHITECTURE.md)

## Playlist playback queues (Milestone 4.5.2)

My Playlists starts an occurrence-based queue in the existing persistent player. The queue owns an in-memory pagination snapshot, background continuation across app routes, and private session cleanup.

## Application-wide playback (Milestone 4.5.3)

Shared playback action and result components delegate to the existing persistent player and session-scoped queue. Managed playlists, All Videos, Search, Discover, Shared videos and video details can submit Play now, Play next and Add to queue. Result queues are local snapshots and label partial or cached data. Queue entries have occurrence identities. Reorders, removals and clearing preserve playback, and queue edits reconcile with progressive retrieval. Shared playlist recommendations use the existing Search route. See [Playback architecture](PLAYBACK_ARCHITECTURE.md) for behavior, privacy and verification.

## Playback stability and queue export (Milestone 4.5.4)

The playback host coalesces geometry checks and distinguishes desktop workspace overlays, mobile modal scrims, actual overlap and inline player suspension. Export uses the existing metadata dialog and keeps progress in the shell. The authenticated export routes reuse the authorized creation and item insertion paths with an explicit position, ownership checks, a 30-item cap and rate limits. Confirmed and uncertain writes invalidate account-local managed views. See [Playback architecture](PLAYBACK_ARCHITECTURE.md) for behavior and recovery.
