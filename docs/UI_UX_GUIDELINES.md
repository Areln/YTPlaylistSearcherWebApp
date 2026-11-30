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
