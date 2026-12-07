# Product specification

## Vision

YouTube Playlist Search is a utility for finding, organizing, and managing YouTube playlists, with content discovery and recommendations as complementary features. It began as a personal utility and should remain useful even with no community activity. Safe public availability is a future release goal and requires explicit launch authorization.

## Priorities

The primary workflows are searching within a YouTube playlist, managing owned playlists, searching a personal library across owned playlists, advanced playlist organization, and content discovery.

Secondary workflows are intentional recommendations, sharing videos and playlists, video comments, and lightweight community participation. Private messaging, following, complex social profiles, and notifications are outside the current scope.

## Access and privacy

| Audience | Intended future access |
| --- | --- |
| Anonymous visitors | Browse curated content. API-backed playlist search is available to registered users. |
| Registered users | Search, discover, and use available application utilities. YouTube playlist management is optional and requires separate authorization. |
| Trusted or manually approved users | Participate in public community sharing and commenting. The exact rules for member-only audiences remain open. |
| Administrators | Manage user access and moderate community content. |

Application authentication and YouTube authorization remain separate. Private playlists, access-controlled playlist data, and personal search history must stay isolated from shared discovery and community data. A search is a personal action and does not publish a recommendation. Public recommendations require an explicit sharing action. The release roadmap does not grant permission to expose unfinished functionality.

## Playlist capabilities

| Area | Planned scope |
| --- | --- |
| Playlist lifecycle | Create, edit, and delete playlists. Manage visibility. |
| Video management | Add and remove items. Reorder the playlist through an explicit YouTube write. |
| Search and organization | Search within a playlist and across owned playlists. Filter and sort views. |
| Bulk actions | Select multiple items, remove them, copy them between playlists, and move them between playlists. |
| Library tools | Detect duplicates, detect and clean up unavailable items, compare playlists, merge or clone them, randomize order, export, and generate statistics. |

Managed writes use YouTube as the authority. Identify each occurrence by playlist item ID, preserve legitimate duplicates, and distinguish partial retrieval from complete results. Sorting or filtering a view leaves provider order intact. A move may remove its source only after the corresponding destination insertion succeeds. Bulk writes require progress, per-item outcomes, partial failure handling, and safe retries from the first milestone that performs them. Plan for provider quotas and pagination.

## Current implementation baseline

The implementation baseline is recorded in [Project context](PROJECT_CONTEXT.md), [Feature inventory](FEATURE_INVENTORY.md), and [Project summary](PROJECT_SUMMARY.md). The current app has authenticated Search, Discover, Shared, and My Playlists, an API-key-backed shared cache, and an OAuth-backed editor for listing owned playlists, creating and editing metadata and visibility, and adding or removing individual items. Anonymous curation, approval-based audience rules, admin moderation, personal history, cross-playlist owned search, and most advanced tools are future work. Current authorization stays in effect until an implementation milestone explicitly changes it.

## Managed video presentation (Milestone 3.3)

Approved deferred enhancements are recorded in the [product backlog](BACKLOG.md).

## Persistent playback (Milestone 4.5.1)

Phase 4.5 establishes visible single-video playback before playlist playback, queue management and broader integration. [Playback architecture](PLAYBACK_ARCHITECTURE.md)

## Playlist playback queues (Milestone 4.5.2)

Playback queues are session-local snapshots. Playback navigation and ordering leave saved playlists unchanged.

## Application-wide playback (Milestone 4.5.3)

Signed-in users can replace the queue with Play now, prioritize an occurrence with Play next, or append an occurrence with Add to queue. An idle queue cues its first video. Loaded and filtered result queues are snapshots, with partial results identified. Users can reorder, remove and clear upcoming occurrences independently while current playback continues. Queue edits are session-local and separate from saved playlist writes. Managed playback uses the existing account, connection and eligibility checks.

## Playback stability and queue export (Milestone 4.5.4)

An authenticated user with a connected YouTube account can confirm creation of a new playlist from up to 30 valid occurrences captured from the playback queue. The queue remains in memory and separate from saved playlists. The export uses effective order, defaults to Private, preserves duplicates by default and reports partial scope and mutation outcomes. Destination recovery requires a fresh provider read before further edits where outcomes are uncertain.
