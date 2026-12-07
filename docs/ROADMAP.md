# Development roadmap

| Phase | Milestone | Status |
| --- | --- | --- |
| 0 — Planning | 0.0 Project discovery and audit | Complete |
| 0 — Planning | 0.1 Product specification and development guidelines | Complete |
| 1 — Technical foundation | 1.1 Public playlist API reliability and pagination | Implemented. Builds, automated tests, and user manual verification passed. |
| 1 — Technical foundation | 1.2 Error handling and data integrity | Implemented. Both builds, 43 backend cases, and 14 Angular specs passed. Manual and production verification pending. |
| 1 — Technical foundation | 1.3 Managed playlist data models and automated tests | Implemented. Both builds, 57 backend cases, and 22 Angular specs passed. Manual and production verification pending. |
| 2 — Application UI/UX | 2.1 Design system and light/dark themes | Implemented. Both builds, 57 backend tests, and 28 Angular specs passed. Desktop and narrow-view browser checks passed with mock data. Production verification pending. |
| 2 — Application UI/UX | 2.2 Application shell and navigation | Implemented. Both builds, 57 backend tests, 35 Angular specs and desktop/mobile browser checks passed. Production verification pending. |
| 2 — Application UI/UX | 2.3 Account and YouTube connection interface | Implemented. Both builds, 64 backend tests, 44 Angular specs, and desktop/mobile browser checks with mock data passed. Live OAuth and production verification pending. |
| 3 — Playlist management | 3.1 Playlist management workspace | Implemented. Both builds, 68 backend tests, 49 Angular specs, and mocked desktop and mobile-width browser checks passed. Live and production verification pending. |
| 3 — Playlist management | 3.2 Playlist creation, editing, and deletion dialogs | Implemented. Both production builds, 79 backend tests, 56 Angular specs, and mocked desktop and mobile-width browser checks passed. Live and production verification pending. |
| 3 — Playlist management | 3.3 Video presentation and contextual actions | Implemented. Both builds, 79 backend tests, 59 Angular specs and mocked desktop/mobile checks passed. Live and production verification pending. |
| 4 — Search and filtering | 4.1 Within-playlist search, sorting, and filtering | Implemented. Both builds, 79 backend tests, 65 Angular specs, and mocked browser checks passed. Live and production verification pending. |
| 4 — Search and filtering | 4.2 Cross-playlist personal library search | Implemented. Both builds, 79 backend tests, 73 Angular specs, and mocked browser checks passed. Live and production verification pending. |
| 4.5 — Playback and queue management | 4.5.1 Persistent player foundation | Implemented. Both builds, 85 backend tests, 79 Angular specs and mocked browser checks passed. Live playback and production verification pending. |
| 4.5 — Playback and queue management | 4.5.2 Playlist playback and queue management | Implemented. Both builds, 85 backend tests, 84 Angular specs and mocked browser checks passed. Live and production verification pending. |
| 4.5 — Playback and queue management | 4.5.3 Application-wide playback integration | Implemented. Both production builds, 87 Angular specs and 85 backend tests passed. Live verification pending. |
| 4.5 — Playback and queue management | 4.5.4 Playback stability and save queue as playlist | Implemented locally. Both builds, 96 Angular tests, 90 backend tests and mocked Chrome verification passed. Live playback and YouTube mutation verification pending. |
| 5 — Bulk management | 5.1 Bulk selection | Planned |
| 5 — Bulk management | 5.2 Bulk removal and copying | Planned |
| 5 — Bulk management | 5.3 Moving videos between playlists | Planned |
| 5 — Bulk management | 5.4 Operation progress and partial failure recovery | Planned |
| 6 — Advanced playlist tools | 6.1 Playlist reordering | Planned |
| 6 — Advanced playlist tools | 6.2 Duplicate and unavailable video detection | Planned |
| 6 — Advanced playlist tools | 6.3 Playlist comparison | Planned |
| 6 — Advanced playlist tools | 6.4 Playlist merging and cloning | Planned |
| 6 — Advanced playlist tools | 6.5 Randomization, statistics, and export | Planned |
| 7 — Discovery | 7.1 Discover redesign and improvements | Planned |
| 7 — Discovery | 7.2 Private personal search history | Planned |
| 8 — Community and administration | 8.1 Guest access and curated content | Planned |
| 8 — Community and administration | 8.2 Community recommendations and comments | Planned |
| 8 — Community and administration | 8.3 User approval and admin moderation | Planned |
| 9 — Public launch readiness | 9.1 Security and privacy review | Planned |
| 9 — Public launch readiness | 9.2 OAuth compliance and quota protection | Planned |
| 9 — Public launch readiness | 9.3 Performance, accessibility, and public launch readiness | Planned |

Phase 5 requires safe operation handling starting with the first bulk write. Milestone 5.4 consolidates and expands progress and recovery. Security, privacy, and quota protection apply throughout development. Phase 9 is the final readiness review. Phase 4 is complete. Phase 4.5 precedes Phase 5. Phase 4.5 includes the 4.5.4 stability and export follow-up. Live playback and mutation verification remain pending. Approved deferred enhancements are tracked in the [product backlog](BACKLOG.md).

When closing a milestone, record which functionality is implemented, which builds and tests ran, what was tested manually, and what was verified in production. Record gaps and include a manual testing checklist for implementation work.
