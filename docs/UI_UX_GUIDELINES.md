# UI and UX guidelines

## Direction

Design a modern productivity workspace with neutral surfaces, restrained accents, clear hierarchy, and efficient use of space. A full visual redesign is allowed. The palette and visual identity will be settled in milestone 2.1. The current purple theme and layouts are historical design choices.

Use a desktop-first layout that reflows for narrow screens. Support light and dark themes through centralized design tokens and reusable components. Reuse Angular Material and CDK where they fit, and justify additional dependencies.

## Intended navigation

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

## Interaction principles

- Keep primary tasks visible and offer secondary actions in context. Use compact rows for management and thumbnail-oriented layouts for exploration.
- Reuse dialogs for focused editing. Provide keyboard access, visible focus, accessible names, and sensible focus placement and return.
- Give loading, empty, success, and error states consistent treatment. Identify partial data and give users a clear way to recover where applicable.
- Expose only functional actions. Explain unavailable actions when the user can resolve the cause.
- Keep app sign-in and YouTube permission easy to distinguish. Make the source and audience of content clear when moving between private management, shared discovery, and community.
- Keep view sorting distinct from changing playlist order. For bulk operations, make the selection scope, progress, individual results, and recovery options visible.
