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

## Open decisions

- **Community audiences and role transitions.** Earlier discussion proposed allowing unverified members to see posts and comments by other unverified members, making historical posts and comments visible to other verified members once the author is verified, and giving verified members access to all member content. Confirm how those member-only rules fit with public participation by approved users. Define approval, reversal, and moderation workflows.
- **Curation and discovery eligibility.** Decide who curates anonymous content and how entries are selected and removed. Define how a publicly accessible playlist or video becomes eligible for shared discovery, while keeping personal searches and access-controlled data private. The current recently searched cards are derived from the shared cache.
- **Personal-library indexing and retention.** Decide whether owned data is fetched live or indexed privately, how it is refreshed, and what is retained or removed after disconnect.
- **Visual identity.** Choose the palette, typography, density, and theme behavior during milestone 2.1.
- **Advanced tool semantics.** Decide how duplicate occurrences, unavailable items, ordering, and partially successful requests appear in tool previews and which export formats are supported.

The [product specification](PRODUCT_SPEC.md) and [roadmap](ROADMAP.md) describe intended behavior. The [project context](PROJECT_CONTEXT.md) records the current implementation.
