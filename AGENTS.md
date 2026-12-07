# Repository instructions

- Read the relevant project documentation before each milestone. Start with the [product specification](docs/PRODUCT_SPEC.md), [UI/UX guidelines](docs/UI_UX_GUIDELINES.md), [roadmap](docs/ROADMAP.md), and [decision log](docs/DECISIONS.md). Use the [project context](docs/PROJECT_CONTEXT.md), [feature inventory](docs/FEATURE_INVENTORY.md), and [project summary](docs/PROJECT_SUMMARY.md) for the implementation baseline.
- Complete only the requested milestone and its necessary dependencies. Preserve unrelated behavior and follow existing architectural conventions unless a justified change is needed. Start the next milestone only when requested.
- Preserve authentication and authorization protections. Keep app sign-in separate from YouTube authorization, and keep private library data and personal history outside shared discovery and community storage. Follow the managed-write, pagination, quota, and bulk safety requirements in the product specification.
- For implementation work, build and run relevant tests. Report what was implemented, build-verified, manually tested, and production-verified, along with verification limitations and a manual testing checklist.
- Update affected entries in the feature inventory, project context, project summary, and roadmap. Record significant product and architecture decisions.
- Use the shared ProblemDetails error conventions in the project context. Keep secrets, raw upstream bodies and exception messages out of API failures. Report uncertain writes and require a fresh read before retrying.
- Use the [design system](docs/DESIGN_SYSTEM.md) for UI tokens, Material overrides, theme behavior and component conventions.
- Deploy only with explicit authorization.
- Review [BACKLOG.md](docs/BACKLOG.md) for relevant milestones. Preserve entries, update status when implemented, and record newly approved deferred work. Implement backlog items only within the requested milestone.
- For playback changes, review [Playback architecture](docs/PLAYBACK_ARCHITECTURE.md) and preserve eligibility, visibility, session isolation, and native player behavior.
