# Enhancement backlog

## UX-001 — Consistent Layered Playlist Thumbnails

- **Status:** Planned.
- **Suggested target:** Milestone 7.1 or a dedicated visual polish milestone.
- **Description:** Use representative video thumbnails consistently for playlist artwork.
- **Intended behavior:** One reusable artwork component adapts to navigation, selected headers, Search, Discover, recommendations, selectors, and advanced tools. Explore overlaps, subtle depth, angled stacks, and diagonal divisions during design review.
- **Dependencies:** Available thumbnail DTOs and a decision on the final treatment.
- **Implementation considerations:** Provide fallbacks for empty, single-video, unavailable, missing-image and partially loaded playlists. Use available data, preserve private isolation and lazy loading, and avoid loading playlist contents for decoration.

## UX-002 — Add to Playlist from Discover

- **Status:** Planned.
- **Suggested target:** Milestone 5.2 with reusable copying and insertion.
- **Description:** Add a discovered video to an owned playlist from its details.
- **Intended behavior:** Open details, choose Add to playlist, select a destination, confirm, and report the outcome. Reuse destination selection from Search, community, My Playlists and personal library search.
- **Dependencies:** Owned-playlist picker, YouTube connection, and safe insertion workflow.
- **Implementation considerations:** Consider searchable and multiple destinations, destination creation, reliable membership indicators, duplicates, connection onboarding, per-destination results and uncertain-write recovery. Keep private destinations and memberships out of discovery and community data.

## UX-003 — Persistent YouTube Playback and Queue Management

- **Status:** Implemented. Live verification pending.
- **Suggested target:** Phase 4.5. The foundation, playlist queues, application-wide integration and 4.5.4 overlay stability changes are implemented. Live provider testing remains pending.
- **Description:** Explore continuous, visible YouTube playback while navigating the app via the official IFrame Player API.
- **Intended behavior:** Consider a persistent player outside the router outlet, optionally in a resizable right panel. Explore single-video and playlist playback, play from a selected item, previous/next, shuffle, repeat, queueing and Play next across My Playlists, Search, Discover and community recommendations.
- **Dependencies:** Official embedding requirements and developer policy review, autoplay and embedding feasibility, and an approved playback UI.
- **Implementation considerations:** Preserve required visibility, dimensions, controls, ads and branding. Exclude hidden playback and audio extraction. Treat OAuth playlist access and playback permissions separately, isolate private queues, keep queue actions separate from playlist writes, and avoid unnecessary Data API requests.

## UX-004 — Save playback queue as a YouTube playlist

- **Status:** Approved and implemented locally. Live mutation verification pending.
- **Target:** Milestone 4.5.4.
- **Behavior:** Create a new private-by-default playlist from an explicit queue snapshot and order with progress, cancellation and partial outcomes.
- **Deferred:** Durable operation recovery and occurrence-aware retries after verification.
