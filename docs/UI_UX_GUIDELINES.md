# UI and UX guidelines

## Direction

Use the indigo, neutral surface and DM Sans conventions in the [design system](DESIGN_SYSTEM.md). Keep the hierarchy clear and the layout efficient.

Use a desktop-first layout that reflows for narrow screens. Support light and dark themes through centralized design tokens and reusable components. Reuse Angular Material and CDK where they fit, and justify additional dependencies.

## Intended navigation

The authenticated shell uses a persistent desktop sidebar and a modal navigation drawer up to 767 CSS px. Follow the [shell and content-width conventions](DESIGN_SYSTEM.md#application-shell) when adding pages.

| Destination | Purpose |
| --- | --- |
| Search | Search within an accessible YouTube playlist. |
| My Playlists | Manage owned playlists and search the personal library. |
| Tools | Use specialized playlist organization utilities. |
| Discover | Explore the app's shared content library. |
| Community | Browse intentional recommendations and shared content. |
| Account settings | Manage application account and connection settings in a supporting interface. |
| Administration | Manage user access and moderation in a separate supporting interface. |

These are intended destinations. The current routes and access rules are described in the [project audit](PROJECT_CONTEXT.md).

The authenticated header account menu opens Account Settings, Connections and Appearance and offers logout. Account Settings separates sign-in linking from optional YouTube playlist permission. Keep onboarding and reconnect actions in My Playlists when live management is unavailable.

## Interaction principles

- Keep primary tasks visible and offer secondary actions in context. Use compact rows for management and thumbnail-oriented layouts for exploration.
- Reuse dialogs for focused editing. Provide keyboard access, visible focus, accessible names, and sensible focus placement and return.
- Give loading, empty, success, and error states consistent treatment. Identify partial data and give users a clear way to recover where applicable.
- Expose only functional actions. Explain unavailable actions when the user can resolve the cause.
- Keep app sign-in and YouTube permission easy to distinguish. Make the source and audience of content clear when moving between private management, shared discovery, and community.
- Keep view sorting distinct from changing playlist order. For bulk operations, make the selection scope, progress, individual results, and recovery options visible.

## Managed playlist workspace

Keep the app sidebar, playlist navigation and selected playlist visually distinct. Use compact, title-first playlist rows and show whether the local filter applies to a complete collection or only loaded pages. Keep the selected playlist open when it is filtered out. Keep paging visible under the scrolling desktop list. On narrow screens display one view at a time, with a Back to playlists action and focus returned to the filter. Keep creation, metadata edits and single-video addition contextual and preserve unsaved input if the user declines a discard prompt. Show errors near the affected list, selection, video list or form.

## Playlist lifecycle interactions

Place playlist actions next to the compact playlist header. Keep the video area available for later video-specific controls. Use a shared metadata dialog for creation and editing, with a Private default for creation, inline validation, and visible explanations for supported visibility levels. Require an acknowledgment in a separate delete dialog. Preserve input on a recoverable error and block repeat submits during requests. Distinguish an uncertain operation from a confirmed result and offer verification before a retry.

## Managed video presentation (Milestone 3.3)

Use row titles and overflow for details, dedicated destructive confirmations, and accurate partial counts.

## Within-playlist search (Milestone 4.1)

Label partial matches and channel choices. Only show definitive empty matches when the traversal completes. Keep independent Clear search, Clear filters, and Reset view actions. Keep playlist actions outside the video toolbar.

## Personal library (Milestone 4.2)

Keep the library load explicit. Show known memberships and provisional search status while a scan is incomplete. Link to individual managed playlists for mutations. Use readable empty, cancelled, failed, limited, and stale states.

## Persistent playback (Milestone 4.5.1)

Open the panel only on request. Keep native YouTube controls accessible, pause when covered, and keep Watch on YouTube available when embedding is blocked. [Playback architecture](PLAYBACK_ARCHITECTURE.md)

## Playlist playback queues (Milestone 4.5.2)

Keep Play in player distinct from Play from here. Keep completeness and unavailable entries visible and make queue controls accessible without hiding the player.

## Application-wide playback (Milestone 4.5.3)

Use the shared Playback menu on video surfaces and reuse action names in managed row menus. Show Playing or Paused for matching rows. Label partial or cached result queues clearly. Provide keyboard controls for queue reordering alongside drag handles. Keep current and played entries anchored, and distinguish Clear upcoming queue from Close player. Keep editing controls outside the native player surface.

## Playback stability and queue export (Milestone 4.5.4)

Keep desktop playlist dialogs inside the workspace when playback is docked. Retain the modal focus trap and click interception on the full screen. Display an explicit resume control after real suspension. Reuse playlist metadata fields for Save as playlist. Show selected and excluded counts before confirmation, and show confirmed progress, stop behavior and destination links beside routed content.
