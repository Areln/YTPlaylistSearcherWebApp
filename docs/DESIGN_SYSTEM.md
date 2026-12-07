# Design system

## Visual direction

Use indigo for primary actions and interaction highlights, DM Sans for interface typography, and neutral surfaces for the rest of the interface. Use light borders and reserve elevated surfaces for dialogs or important containment. The application shell pairs a persistent desktop sidebar with a compact workspace header and Appearance selector.

Management interfaces use compact rows, small thumbnails, and contextual actions. Discovery uses larger 16:9 thumbnails and responsive grids. Both use the same semantic tokens, typography, controls, and feedback patterns.

## Color tokens

The source of truth is `ClientApp/src/design-tokens.css` under the web project. Use semantic token names in components.

| Role | Token | Light | Dark |
| --- | --- | --- | --- |
| App canvas | `--canvas` | #F7F8FA | #101116 |
| Sidebar and navigation | `--sidebar` | #F3F4F6 | #15161C |
| Standard surface | `--surface` | #FFFFFF | #1B1D25 |
| Elevated surface | `--surface-raised` | #FFFFFF | #232631 |
| Hover surface | `--surface-hover` | #F1F2F5 | #232631 |
| Selected surface | `--surface-selected` | #E9E9FD | #292B45 |
| Standard border | `--line` | #E3E5EB | #2B2E38 |
| Strong border | `--line-strong` | #788298 | #697487 |
| Primary text | `--ink` | #20212A | #EEEFF4 |
| Secondary text | `--ink-secondary` | #596272 | #969BA9 |
| Muted text | `--muted` | #626B7D | #A0A6B6 |
| Primary action | `--action` | #4F46E5 | #6259EE |
| Primary action hover | `--action-hover` | #4338CA | #665EF0 |
| Primary action foreground | `--on-action` | #FFFFFF | #FFFFFF |
| Accent text | `--accent` | #4338CA | #A5B4FC |
| Accent foreground when accent fills a surface | `--on-accent` | #FFFFFF | #1B2046 |
| Focus ring | `--focus-ring` | #4338CA | #B8C1FF |
| Disabled surface and text | `--disabled-bg`, `--disabled-ink` | #E9EBF0 / #687184 | #2B2E38 / #A2A9BB |
| Success text and surface | `--success`, `--success-surface` | #146346 / #EAF7EF | #87DBAD / #19342B |
| Warning text and surface | `--warning`, `--warning-surface` | #814800 / #FFF3DE | #FFC47C / #3A2B1B |
| Error text and surface | `--danger`, `--danger-surface` | #A12538 / #FCEFF1 | #FFABB6 / #41232C |
| Info text and surface | `--info`, `--info-surface` | #284B9F / #EDF3FF | #A9C7FF / #25324E |
| Dialog scrim | `--overlay-scrim` | RGB 25 30 47 at 46% | RGB 4 6 12 at 68% |

`--shadow` is a subtle 2px offset and 8px blur. `--media-background` is a shared dark neutral behind video media. The light secondary color was darkened for text on light hover and selected surfaces. Dark primary and hover fills are brighter for contrast against dark panels. White labels measure 6.29:1 on the light primary fill, 5.02:1 on the dark primary fill, and 4.75:1 on the dark hover fill. The dark primary fill measures 3.00:1 against the elevated panel. Strong form outlines and the separate focus ring use dedicated colors.

## Type, spacing and sizing

| Role | Default | Token |
| --- | --- | --- |
| Page heading | 28px, bold | `--type-page` |
| Section heading | 19px, semibold | `--type-section` |
| Card heading | 16px, semibold | `--type-card` |
| Body and button | 14px | `--type-body`, `--type-label` |
| Secondary text | 13px | `--type-secondary` |
| Compact metadata | 12px | `--type-meta` |

Use `--ui-font` for DM Sans with Segoe UI and sans-serif fallback. Default line-height is 1.5 for body text and 1.25 for headings. Type and dimension tokens use rem units.

- Spacing uses 4, 8, 12, 16, 24, 32 and 48px steps through `--space-1` to `--space-12`. Desktop content padding resolves through `--gutter`, which ranges between 16px and 24px.
- The sidebar widths are 240px expanded and 64px collapsed. The header and compact row references are 56px and 64px. Standard desktop buttons and inputs use 36px and 40px, with 44px control sizing on coarse pointers.
- Use 4px for small corners, 8px for standard corners and 12px for dialogs. Existing component breakpoints and responsive layouts remain local.

## Controls and feedback

| Variant | Use | Implementation |
| --- | --- | --- |
| Primary | Load, create, save, add | `mat-flat-button` |
| Secondary | Open in YouTube, alternate sign-in | `mat-stroked-button` |
| Tertiary | Clear, cancel and contextual actions | `mat-button` |
| Destructive | Remove and delete | `mat-button` with `.action-destructive`, or the styled native equivalent |

Use real disabled states while writes are pending. Give controls a visible label and preserve existing keyboard and focus behavior. Prefer outlined Material fields with `mat-label`. For native controls use `.ds-input` with associated labels and the global focus treatment. Use the framework validation messages and existing input constraints. Place helper and validation text adjacent to the corresponding field.

Use `.feedback` for information, `.feedback.success` for confirmed operations, `.feedback.warning` for stale or incomplete results and authorization notices, and `.feedback.error` for failures. Keep existing alert and live status semantics. Use explicit text for connection and visibility badges. For pending work use an accessible progress label, and give empty views a short, readable explanation.

Use `app-thumbnail-preview` for 16:9 layout reservation, object-fit cover and missing-image fallback. Keep photos prominent for discovery, and use the 80px compact thumbnail token in management. A playlist preview may use a mosaic within the same container.

## Appearance and Material

`AppearanceService` owns preference (System, Light, Dark) and the resolved system-aware theme. It listens to the browser media query and persists the preference under `ytps.appearance`. A short script in `src/index.html` applies a saved explicit choice before styles paint. System is the CSS default using `color-scheme: light dark`. The native Appearance selector works on the sign-in screen and throughout the current shell.

`src/material-theme.scss` uses Angular Material 22 Sass `mat.theme`, `mat.theme-overrides`, and component override mixins. The Material scheme follows the root and uses the same semantic tokens. The CDK overlay container inherits from the root and the dialog uses the themed surface and scrim. Use the same supported mixins for future components and prefer component token overrides for visual variants.

## Application shell

`AppShellComponent` supplies a workspace header and a shared navigation template around one projected router outlet. Search, My Playlists, Discover and Shared are the functional destinations. Angular Router supplies the current path and page context. The header uses the existing appearance service and session logout. Signed-out pages use a focused header and a bounded form area.

- Desktop uses a sticky 240px sidebar and a 56px workspace header. Collapse to 64px for icon-only links with accessible names, tooltips and the same active indicator. Browser storage records `ytps.sidebar` independently of appearance.
- At 767 CSS px and below, the compact header opens a CDK Dialog drawer above a themed scrim. It traps focus, blocks document scrolling, supports Escape and backdrop dismissal, and restores trigger focus on dismissal. Route selection and resizing to desktop close the drawer.
- Use document scrolling for routed pages. Sticky chrome stays in view, and the sidebar scrolls independently if it exceeds viewport height. The Search shortcut scrolls that same document surface. Dialogs use their own scrolling and scroll lock.
- The main content area sets fluid 16–24px gutters and supplies an inline-size query container. Size inner layouts by available workspace width. Use unconstrained outer width for management and page-specific constraints for forms, dialogs and narrow feeds. Limit discovery cards to 320px.
- Keep the skip link, visible focus and `aria-current` indicators when extending the shell. Theme state and desktop width preferences have independent lifecycles.

## Account controls

Use the compact Material account menu with an accessible user icon and a nested theme choice. Retain the direct Appearance selector on signed-out screens. Settings uses a bounded 52rem content width, section links and compact panels. Use plain text badges for the Google identity and locally stored YouTube authorization, plus inline errors and a clear retry. Confirm destructive connection changes in a Material dialog with Cancel first. Show the Search scroll shortcut once the document has scrolled 400px.

## Accessibility and usage

Keep focus visible in both themes and retain descriptive labels for controls and icons. Color should reinforce text such as “Private”, “YouTube disconnected” or “The list is incomplete.” Review new screens at 200% zoom and on touch layouts. Reduced-motion preferences suppress nonessential CSS transitions and smooth scrolling. Live assistive technology and mobile hardware testing are separate from automated checks.

```html
<button mat-flat-button type="submit" [disabled]="saving">Save changes</button>
<p class="feedback warning" role="status">Showing the previously loaded playlist.</p>
<app-thumbnail-preview [urls]="thumbnailUrls"></app-thumbnail-preview>
```

```css
.result-row {
  min-height: var(--row-height);
  padding: var(--space-3);
  color: var(--ink);
  background: var(--surface);
  border-bottom: 1px solid var(--line);
}
```

## Playlist workspace

Use the existing indigo selected surface, compact cover and row thumbnails, and neutral separators. The desktop navigation panel starts at 300px with a 240–400px range and a 440px detail reserve. Provide a visible divider grip and focusable separator. Arrow keys resize, Home selects the minimum and End selects the currently available maximum. Keep both panel preferences independent of the app sidebar. At 739px or less of content width, use a list-to-detail view. In wide layouts, the video list uses document scrolling with a sticky toolbar and the playlist list scrolls within a sticky panel. On narrow and short views, prioritize the document scroll and full focus visibility.

## Playlist dialogs and header actions

Group playlist actions in a wrapping row with indigo for Add video and a compact overflow trigger. Separate Delete playlist from refresh with a menu divider. Use theme-aware Material surfaces, scrollable dialog content, labeled visibility radio choices, an accessible destructive acknowledgment and visible focus. Restore focus to the invoking control on cancel. After a confirmed deletion, route to the overview and focus the playlist filter on narrow layouts.

## Managed video presentation (Milestone 3.3)

Use border-separated rows, 96 × 54px desktop thumbnails and smaller mobile thumbnails. Reveal dates according to content width.

## Within-playlist search (Milestone 4.1)

Group the search field, sort selector, filter popover and counts above the managed table using existing tokens. Keep the toolbar sticky in roomy layouts and allow wraps at narrower widths.

## Personal library (Milestone 4.2)

Reuse the managed video table and within-playlist search controls. The All Videos route uses the main content area with responsive membership expansion and no second playlist panel.

## Persistent playback (Milestone 4.5.1)

The player docks with its own 512px default desktop region, adjustable from 380px to 720px subject to workspace width. Stack on smaller screens and preserve the official iframe minimum size. [Playback architecture](PLAYBACK_ARCHITECTURE.md)

## Playlist playback queues (Milestone 4.5.2)

Show compact occurrence rows below the player using indigo for selection and an explicit current-entry label. Bound the independent queue scroll region.

## Application-wide playback (Milestone 4.5.3)

Shared playback menus use Material menu buttons and theme tokens. Keep playback feedback local to the action and use existing status styles for Playing and Paused. Queue controls use the panel action styles and CDK drag-and-drop with a queue boundary. Keep keyboard Move earlier, Move later and Remove available alongside pointer controls.

## Playback stability and queue export (Milestone 4.5.4)

The desktop Material overlay wrapper reserves the docked player width. The dark backdrop uses the existing scrim token over the workspace while retaining its full pointer-blocking surface. Queue export reuses playlist form fields, indigo actions and existing panel and feedback tokens. Progress announcements use a polite live region.
