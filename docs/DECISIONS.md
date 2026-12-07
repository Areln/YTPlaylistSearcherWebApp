# Product and architecture decisions

## Confirmed

| Decision | Implication |
| --- | --- |
| Standalone playlist utility comes first | Search, organization, management, and discovery remain useful with an empty community. |
| Community stays lightweight | Recommendations, sharing, and comments are in scope. Full social-network features are deferred. |
| Separate app authentication and YouTube authorization | Users can use the app without granting playlist-management permissions. |
| Separate the API-key-backed shared search cache from OAuth-backed personal management | Access-controlled library data and personal history stay outside shared discovery and community data. |
| A search is private activity | Discover corpus eligibility and intentional recommendation publishing require their own rules. |
| YouTube owns managed playlist state | Identify occurrences by stable item ID, handle duplicates and incomplete reads, and require an explicit action for order changes. |
| Safe bulk writes from the first release that uses them | Show progress and per-item outcomes, support retries after partial failures, and confirm destination insertion before removing a source item. |
| Curated guest access and moderated public participation are future features | Registered users can search. Trusted or manually approved users can participate publicly. Administrators manage access and moderation. Current authorization stays in place until the relevant milestone. |
| Desktop-first productivity workspace with responsive light and dark themes | Centralize tokens and compose reusable components with Angular Material/CDK where appropriate. |
| Public release requires explicit authorization | Address security, privacy, OAuth and quota throughout development, then review readiness before launch. |

## Milestone 1.1 decisions

- Follow validated continuation tokens. Bound reads with a configurable page cap, retrieval deadline and limited retries. Partial items are diagnostic data.
- Reconcile memberships, metadata and timestamp in one relational save following complete retrieval. Preserve shared videos, comments and unrelated memberships.
- Use SQLite in memory for relational tests. Live MySQL behavior and cross-instance concurrency remain separate verification concerns.

## Milestone 1.2 decisions

- Use one API error envelope with safe titles, actionable codes and diagnostic references. Preserve Google callback redirects and cached-read warnings as part of those workflows.
- Scope community updates to authenticated user IDs and use local transactions for related account, connection and completed cache writes. Do not span YouTube and database work with one transaction.
- Send managed writes once. Keep a confirmed write separate from a failed follow-up read, and require a refresh before retrying a potentially successful write. Durable mutation idempotency and strict cross-instance database uniqueness require separate design.
- Keep the existing role policies. Manual and production verification are tracked separately from build and automated test status.

## Milestone 1.3 decisions

- Keep OAuth transport models separate from the application DTOs. Use nullable metadata and retain unavailable or incomplete rows when the playlist item identity is valid.
- Use playlist item ID for a managed occurrence and video ID for the referenced video. Ownership and membership still require live server-side checks.
- Track the continuation chain and merge overlapping pages by occurrence ID. Provider totals are advisory and a terminal shortfall or token cycle keeps the local collection incomplete.
- Use existing requests for metadata. Owned playlist listing also requests contentDetails for item count. Future batched video enrichment, a private library index, database uniqueness changes and durable cross-tab mutation idempotency remain separate concerns.

## Milestone 2.1 decisions

- Use indigo, neutral surfaces, and DM Sans with shared semantic tokens. Management uses compact rows and discovery uses larger thumbnails.
- Default appearance to System and store explicit preferences in the browser. The root scheme powers both app CSS and Material overlays.
- Use Angular Material Sass theming and supported component overrides. Reuse the [design system](DESIGN_SYSTEM.md) for future shell, account and workspace work.

## Milestone 2.2 decisions

- Keep one router outlet in the shell. Derive active navigation and header context from the current route.
- Store desktop collapse in the browser and use a separate transient CDK drawer at narrow widths.
- Keep the document as the primary page scroll surface. Scope width constraints to the page or form and use container queries for workspace layouts.
- Use the existing appearance and logout controls in the compact header. Keep the signed-out header focused on branding and appearance.

## Milestone 2.3 decisions

- Keep Google sign-in and YouTube playlist access in separate settings panels. The Account section uses only the available session username.
- Scope shared connection state to the active browser session, coalesce status reads and ignore old responses. Present a stored grant as saved authorization.
- Whitelist OAuth return sources and store the selection in the protected flow cookie. Keep consent scopes and redirect URI.
- Confirm disconnect and remove the local grant. Verify upstream revocation policy separately before public launch.

## Milestone 3.1 decisions

- Use route-based restoration. Private playlist and video data, filter text and drafts are workspace memory. Local storage holds layout preferences only.
- Reuse the loaded playlist DTO during ordinary selection. Resolve unloaded direct IDs with a narrow, authenticated read and live provider ownership verification. Keep manually paged lists and avoid library-wide retrieval.
- Retain document scrolling for videos and isolate only the desktop playlist list. The compact video toolbar is the extension point for later filtering and contextual actions. Keep temporary focused forms until the reusable dialogs milestone.

## Milestone 3.2 decisions

- Keep create and edit in a single dialog and whole-playlist deletion in its own confirmation dialog. Keep single-video addition and removal in the existing workspace.
- Send one owned deletion using the existing OAuth grant, and verify access with a metadata read after an uncertain result. Absence is reported as loss of access unless the write itself was confirmed.
- Evict public playlist metadata and memberships before a managed delete or change to Private. Hide playlist posts whose cache entry is absent. Keep videos, comments and the underlying shared posts. Durable invalidation and external visibility changes remain separate work.

## Open decisions

- **Community audiences and role transitions.** Earlier discussion proposed allowing unverified members to see posts and comments by other unverified members, making historical posts and comments visible to other verified members once the author is verified, and giving verified members access to all member content. Confirm how those member-only rules fit with public participation by approved users. Define approval, reversal, and moderation workflows.
- **Curation and discovery eligibility.** Decide who curates anonymous content and how entries are selected and removed. Define how a publicly accessible playlist or video becomes eligible for shared discovery, while keeping personal searches and access-controlled data private. The current recently searched cards are derived from the shared cache.
- **Personal-library indexing and retention.** Decide whether owned data is fetched live or indexed privately, how it is refreshed, and what is retained or removed after disconnect.
- **Advanced tool semantics.** Decide how duplicate occurrences, unavailable items, ordering, and partially successful requests appear in tool previews and which export formats are supported.

The [product specification](PRODUCT_SPEC.md) and [roadmap](ROADMAP.md) describe intended behavior. The [project context](PROJECT_CONTEXT.md) records the current implementation.

## Managed video presentation (Milestone 3.3)

Keep managed details independent of shared data and render provider order keyed by playlist item ID. Separate confirmed writes from follow-up refresh failures.

## Within-playlist search (Milestone 4.1)

Complete only the selected playlist using the existing authenticated item endpoint. Reuse continuation pages and keep sorting presentation-only. The defensive automatic traversal cap is 120 continuation pages per rebuilt snapshot. Per-page quota still includes two ownership reads and the item read. No new OAuth scope, provider metadata call, or private persistence.

## Personal library (Milestone 4.2)

Group valid IDs by video and group missing IDs by parent playlist and item identity. Choose the first qualifying occurrence by position and enumeration order, independent of worker response order. Apply parent, text, channel, metadata and date predicates to the same occurrence before grouping. Unique view shows all known memberships of a qualifying result and omits date added. Occurrence view retains date added and parent links. Render up to 100 matches initially and expand locally. A 240-unit scan budget includes each existing YouTube ownership check.

## Persistent playback (Milestone 4.5.1)

Use one shell-mounted player and official API loader. Gate each embed with explicit Made for Kids and embeddable status, and pause rather than auto-resume when visibility changes. [Playback architecture](PLAYBACK_ARCHITECTURE.md)

## Playlist playback queues (Milestone 4.5.2)

Reuse the authenticated managed page contract and one official player. Use occurrence IDs, explicit partial shuffle, and genuine provider ended events. Block hidden advancement and stop after bounded consecutive failures.

## Application-wide playback (Milestone 4.5.3)

Use one typed playback action surface and one session-local queue. Resolve result queues from available data to keep search and filtering independent of playback. Preserve manually edited upcoming order across late pages, using occurrence identities for moves and removals. Cancel outstanding retrieval on clear. Keep shared playlist playback behind the existing public Search flow and clear mixed queues on YouTube disconnect if they contain private entries. Reuse the existing CDK and player integration.

## Playback stability and queue export (Milestone 4.5.4)

Maintain the persistent iframe and use workspace-confined desktop modal visuals with actual geometric overlap and explicit inline-player suspension. Use a frozen queue snapshot and the existing metadata dialog. Use ordered, bounded, individually authorized writes so an account loss or stop prevents further unstarted requests. Report uncertain outcomes and provide destination inspection without automatic retry or rollback. Defer durable and duplicate-aware reconciliation to later bulk operation work.
