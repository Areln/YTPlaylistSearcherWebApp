# Feature inventory

Status reflects the inspected checkout. Implemented means the UI and API paths exist where applicable. See [PROJECT_CONTEXT.md](PROJECT_CONTEXT.md) for verification and source references.

## Current application

| Feature | Implementation status | Current behavior | Frontend components | Backend dependencies | Limitations | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| Password registration/sign-in | Implemented | Creates and authenticates app users | LoginComponent, AuthGuard | LoginController, LoginService, LoginRepository | No recovery or account settings | Legacy hashes upgrade on sign-in |
| Session/logout | Implemented | Secure cookie backed by an expiring DB hash | AuthGuard, NavMenu, interceptor | BrowserSession, BrowserSessionIssuer, LoginController | One active stored session per account | Former browser JWT flow is retired |
| Google sign-in | Implemented, live success unverified | Signs in by Google subject or creates Standard account | LoginComponent, YouTubeService | GoogleController, GoogleOAuth, GoogleConnection | Existing email requires explicit linking | Requires OAuth client and SQL setup |
| Link Google sign-in | Implemented | Associates existing app account with Google identity | AccountSettingsComponent | POST /google/link | No unlink control or overwrite with different subject | Independent of playlist permission |
| Connect/reconnect YouTube | Implemented, runtime issue observed | Stores encrypted grant for playlist management | MyPlaylistsComponent | POST /google/youtube, callback | Observed channelNotFound after connection | Connected means token present |
| Disconnect YouTube | Implemented | Clears saved grant and local editor state | AccountSettingsComponent | POST /youtube/disconnect | Google grant is not revoked remotely | Sign-in linkage remains |
| Open/search a playlist | Implemented | Loads accessible URL/ID then filters locally by title/channel | PlaylistSearchComponent | GetPlaylist, PlaylistService, PublicPlaylistReader | Validated 50-item pages with a configurable defensive cap. OAuth library is separate. | Supports deep links |
| Previously searched playlist cards | Implemented | Shows globally cached playlists with thumbnails | PlaylistsView, ThumbnailPreview | GET /playlist/GetPlaylists | Ordered by cache update, no personal history | Up to four thumbnails |
| Refresh cached playlist | Implemented | Reloads and reconciles cached members on demand | PlaylistSearchComponent | POST /playlist/RefreshPlaylist | Incomplete retrieval preserves memberships, metadata and refresh timestamp | Age-based refresh can return cached data with a warning |
| Discover video search/browse | Implemented | SQL title/channel search or random cached sample | DiscoverSearchComponent | POST /playlist/SearchVideos | Up to 100 results, no server paging | Shared imported corpus |
| Details and playback | Implemented | Embedded player, external link, optional description and related playlists | DiscoverSearchDetails, SafePipe | Search/Discover DTOs, YouTube embed | Metadata gaps and provider embed restrictions | Shared across Search and Discover |
| Share a playlist or video | Implemented | Creates app-local feed item for cached content | PlaylistSearchComponent | POST /playlist/CreateSharedPost | Validated references with in-flight feedback | No YouTube-side write |
| Shared feed and own-post deletion | Implemented | Preview/full list, author/date, linked content and delete | SharedPostsFeedComponent | GetSharedPosts, DeletePost | Full-list polling and atomic owner-scoped deletion | Five preview items and 15s polling |
| Video comments | Implemented | Lazy-load, create and delete own comments | CommentSectionComponent | GetVideoComments, CreateComment, DeleteComment | No editing, moderation or verification filters | App-local comments |
| Account-owned playlist browsing | Implemented, live success unverified | Lists owned playlists and loads pages | MyPlaylistsComponent | GET /youtube/playlists, OAuth playlists.list | Same authorization must resolve to a YouTube channel | Typed visibility, thumbnails, owner and optional video count |
| Playlist create/edit/visibility | Implemented, live writes unverified | Creates and updates title, description, public/unlisted/private | MyPlaylistsComponent | POST/PUT /youtube/playlists, OAuth playlists.insert/update | Owner checks, provider constraints, no cache invalidation | New drafts private |
| Read/add/remove playlist items | Implemented, live writes unverified | Loads pages, adds by URL/ID, removes chosen item with confirmation | MyPlaylistsComponent | GET/POST/DELETE /youtube/playlists/{id}/items, YouTube playlistItems | One item per mutation. Confirmed changes and failed reloads are reported independently. | Typed occurrence identity preserves duplicate videos. The client tracks completeness and merges overlapping pages. |
| Playlist deletion | Absent | No delete action or endpoint for whole playlist | None | Would need playlists.delete | Requires ownership and destructive-flow handling | Distinct from removing item or share |
| Video ordering | Absent | No order editor | None | Would need playlistItems.update | YouTube manual ordering rules apply | Cached list can be sorted by date internally |
| Profiles | Scaffolded | Guarded profile placeholder | Profile, MyProfile, MyPosts | No dedicated API | Profile editing, password reset and account deletion remain future work. | MyProfile and MyPosts are unrouted. |
| Guest curation and admin verification/moderation | Absent | Role and policy data shapes exist | No UI | Role checks, no moderation endpoints | Guest-authenticated role may comment. No curated anonymous feeds. | Verification-based audiences remain a product requirement |
| Following and personal history | Scaffolded | EF entities only | None | Follower, Playlistsearchhistory | No user workflow | Current recent cards are shared cache |
| Google/YouTube diagnostic logs | Implemented and previously observed | Structured warnings and reference IDs | My Playlists inline error | Program, Azure exporter, GoogleController, YouTubeController | Opt-in and category/level filtered | Application Insights and linked workspace |
| Authenticated application shell | Implemented | Sticky desktop sidebar with persistent collapse, mobile overlay drawer and workspace header | AppShellComponent, Angular Router, CDK Dialog | Browser storage, current session and existing logout | Search, My Playlists, Discover and Shared are available. Sign-in uses a simple header. | Document scrolling, skip link, route-derived selection and accessible overlay focus. |
| Account Settings and menu | Implemented | Username, Connections and synchronized appearance in guarded Settings. Compact header menu provides navigation, theme and logout. | AppShell, AccountSettings, ConnectionStateService | Existing session and connection status. Fixed OAuth return choices. | Stored grants describe saved authorization. Remote Google revocation remains separate. | My Playlists offers onboarding and grant-specific recovery. |

## Proposed features and feasibility

FE means frontend changes and BE means backend changes. DB changes are optional where a transient workflow can use current endpoints, but persistent indexing and recoverable batch jobs may need new tables. Complexity estimates assume the current Angular and ASP.NET Core stack. Provider behavior on special playlists, maximum practical batch sizes, quota allocations and partial failures need live validation. Quota estimates exclude additional paging, ownership checks and retries. [Google Data API quota costs](https://developers.google.com/youtube/data/determine_quota_cost) · [Google playlist item update constraints](https://developers.google.com/youtube/data/reference/rest/v3/playlistItems/update)

| Feature | Implementation status | Current behavior | Frontend components | Backend dependencies | Limitations | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| Global search across all playlists | Partial | Discover searches imported cache | Discover UI, My Playlists | Cache query or new authenticated index | Coverage and private visibility | High · FE yes / BE yes / DB optional · Cold sync costs one unit per page. Decide corpus and retention. |
| Improved individual playlist searching | Partial | Title and channel substrings on loaded public list | PlaylistSearch, managed editor | Existing DTO or dedicated query | Rich fields need data enrichment | Medium · FE yes / BE for managed or rich data / DB optional · No new requests for loaded fields. |
| Playlist filtering and sorting | Partial | Basic text filter, internal cached date sorting | Search and My Playlists | Existing DTOs or new filters | Consistent global ordering needs complete pages | Low for local fields, Medium across pages · FE yes / BE optional / DB optional · No quota for local sorts. |
| Bulk video selection | Absent | Single clicked row per action | Managed item list | Existing item IDs | Selection scope across pages | Low · FE yes / BE no / DB no · Define stable IDs and pagination selection. |
| Bulk video removal | Absent | Single-item delete endpoint | Managed item list | Existing single-item deletes or batch coordinator | Per-item outcome and quotas | Medium · FE yes / BE advisable / DB optional for durable jobs · 50 units per delete plus checks. |
| Copying videos between playlists | Absent | Single insert primitive | Source/destination selector | Item read and insertion | Destination ownership and duplicates | Medium · FE yes / BE advisable / DB optional · 50 units per insert. Depends on selection. |
| Moving videos between playlists | Absent | Individual insert and delete primitives | Source/destination selector | Insert then delete coordination | Partial failures and no atomic move | High · FE yes / BE yes / DB optional for recovery · Roughly 100 write units/item. Depends on copy semantics. |
| Drag-and-drop playlist reordering | Absent | Typed item IDs and optional positions available | Managed list and CDK or other input | New playlistItems.update action | Manual ordering and special-playlist restrictions | High · FE yes / BE yes / DB optional · 50 units per update. Needs keyboard controls and paging strategy. |
| Moving videos to top/bottom | Absent | No position mutation | Editor action | New position update action | Requires correct playlist length/order | Medium · FE yes / BE yes / DB no for live operations · 50 units per update. Depends on reorder support. |
| Duplicate video detection | Absent | Cache join loses duplicate occurrences | Managed item list | Typed managed playlist items or faithful index | Need all pages and stable item IDs | Medium · FE yes / BE optional / DB if persisted · Read cost per page. Define duplicate policy. |
| Unavailable video cleanup | Absent | Public imports drop two placeholder titles | Managed list and preview | Better availability data and removal | Distinguish private/missing from permanently deleted | High · FE yes / BE yes / DB optional · Metadata reads plus 50 per delete. Validate edge cases. |
| Playlist comparison | Absent | Current public or managed readers can provide sets | Comparison screen | Compose existing paged reads | Ordering and duplicate semantics | Medium · FE yes / BE optional / DB no for transient · Read cost per page. Needs complete lists. |
| Playlist merging | Absent | Create and insert primitives exist | Source/destination and merge preview | Bulk insertion and status | Partial results and duplicate/order rules | High · FE yes / BE yes / DB optional for durable jobs · 50 per insert and create if needed. |
| Playlist cloning | Absent | Create and insert primitives exist | Clone form and progress | Copy orchestration | Private/deleted items may not copy | High · FE yes / BE yes / DB optional for durable jobs · 50 per insert plus creation. Depends on copy. |
| Playlist randomization | Absent | Discover sampling is unrelated | Preview or reorder UI | None for preview, updates for saved shuffle | Persisted order requires manual sorting | Low preview / High saved · FE yes / BE for writes / DB optional · 50 per position update. |
| Playlist import and export | Partial | Internal public cache import only | File controls and validation | Parsing and optional YouTube creation/inserts | Format, privacy and partial imports | Medium export / High write import · FE yes / BE for write import / DB optional · Read pages and 50 per write. |
| Playlist statistics | Absent | List length and dates can support basic summaries | Stats views | Optional videos.list enrichment | Duration and reliable availability absent | Medium · FE yes / BE for enriched fields / DB optional · More reads for enrichment. |
| Appearance themes | Implemented | System, Light and Dark preferences with browser persistence and live system updates | AppShell, AppearanceService, Material Sass theme | Browser local storage and media query | Device-specific preference. Future account settings can host the control. | Semantic tokens, inherited overlay theme and automated coverage. See [Design system](DESIGN_SYSTEM.md). |
| Responsive mobile layouts | Partial | Several breakpoint and fluid layouts | Shell, pages, dialogs, editor | None for layout | No mobile device or accessibility validation | Medium · FE yes / BE no / DB no · No quota impact. Verify touch, keyboard and narrow content. |

## Playlist workspace

| Capability | Status | Implementation |
| --- | --- | --- |
| Playlist navigation | Implemented | Compact rows with thumbnails, visibility, available counts, loaded-name filtering and manual pagination. |
| Responsive layout | Implemented | Independent sidebar and persisted resizable playlist panel. Constrained widths use list-to-detail navigation without changing desktop preferences. |
| Managed deep links | Implemented | Guarded selection URLs and ownership-validated single-playlist lookup outside loaded pages. Selection restoration uses the URL. |
| Existing management | Implemented | Focused create, metadata edit and single-video add forms. Individual removal retains confirmation and stable occurrence IDs. |
| Expanded management | Planned | Reusable dialogs, video action menus, sorting, within-playlist search, personal library search and bulk actions are separate milestones. |

## Playlist lifecycle

| Capability | Status | Implementation |
| --- | --- | --- |
| Metadata dialogs | Implemented | Single create/edit form with visibility explanations, Private default and recoverable submissions. |
| Playlist actions | Implemented | Add video, Edit details, Open in YouTube, Refresh playlist and Delete playlist. |
| Owned deletion | Implemented | Ownership validation, confirmation acknowledgment, one write, explicit verification for uncertain outcomes. |
| Public cache eviction | Implemented for managed delete and Private edits | Evicts one cached playlist and its memberships. Shared playlist entries without a cache row are hidden, preserving community records. |

## Managed video presentation (Milestone 3.3)

Managed video list, details, copy, watch, and single-item dialogs are implemented. Search, sorting, bulk actions and enrichment remain deferred.

## Within-playlist search (Milestone 4.1)

Implemented within-playlist title/channel search, original order and metadata sorts, channel and metadata-status filters, UTC date ranges, progressive counts, and retry/cancel controls. Duration, playback availability and cross-playlist search are outside this milestone.

## Personal library (Milestone 4.2)

Implemented All Videos with known memberships, unique and occurrence views, local search and filters, progressive results, budgeted continuation, and invalidation on managed changes. Persistent private indexing and cross-session history remain deferred.

## Persistent playback (Milestone 4.5.1)

Implemented single-video playback, docked panel, responsive stacking, explicit visibility pause and authenticated eligibility. Queue and broad entry-point integration are planned. [Playback architecture](PLAYBACK_ARCHITECTURE.md)

## Playlist playback queues (Milestone 4.5.2)

Implemented persistent owned-playlist queues, partial retrieval recovery, shuffle and repeat. Application-wide playback actions and manual queue editing remain deferred.

## Application-wide playback (Milestone 4.5.3)

| Area | Implemented behavior |
| --- | --- |
| Managed playlists and All Videos | Per-video playback actions, applicable playlist actions and playback of loaded filtered results |
| Search and Discover | Per-video playback actions, loaded result playback and shuffle, and public playlist playback in Search |
| Shared and details | Playback actions for shared videos and video details, with shared playlists opened in Search |
| Queue | Drag and keyboard reordering, single-occurrence removal, clear upcoming, stable current/played entries and late-page reconciliation |
| Indicators | Playing and Paused state on matching occurrences or video IDs, according to the source |

## Playback stability and queue export (Milestone 4.5.4)

| Area | Implemented behavior |
| --- | --- |
| Player and overlays | Desktop workspace modal placement, coalesced visibility checks, explicit inline-player suspension and explicit resume |
| Save as playlist | Shared metadata form with frozen scope, duplicate handling, invalid entry counts, partial warning and Private default |
| Export progress | Confirmed destination links, ordered insertions, partial and uncertain outcomes, and cancellation between requests |
