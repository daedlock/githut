# Design System

The single source of truth for how GitHut looks and behaves. If `CLAUDE.md`,
a comment, or existing code disagrees with this file, this file wins. Fix
the other place.

Tokens live in `src/app/styles/tokens.css`. Palettes in
`src/app/styles/themes/*.css` override them, so components never use raw
colors and every theme works for free.

## Principles

1. **Surfaces, not borders.** Hierarchy comes from luminance steps between
   surfaces. Borders appear only where structure demands them (see below).
2. **Color means something.** Achromatic structure plus one brand color
   (under 10% of the surface) and status colors. Gray is structure; color is state.
3. **Dense but calm.** A tight type scale, generous rhythm, and no decoration.
4. **Nothing jumps.** Hover reveals never move content, skeletons match the
   final layout, and pending states keep their footprint.
5. **Feedback is instant.** Apply changes optimistically, confirm quietly,
   and make mistakes undoable.

## Color

### Surfaces

| Token | Class | Use |
|---|---|---|
| `--color-frame` | `bg-(--color-frame)` | Window frame behind the sidebar and islands (see Islands). Nothing else. |
| `--color-bg` | `bg-background` | Island and page canvas. Rows at rest, in-page sidebars, cards. |
| `--color-bg-subtle` | `bg-muted` | Raised: toolbars, row hover, file and hunk headers, group headers (`/60`). |
| `--color-bg-sunken` | `bg-accent` | Active: selected rows, pressed or open controls. |
| `--color-popover` | `bg-popover` | Every overlay: popovers, menus, dialogs, floating bars, notices. |
| `--color-popover-active` | `bg-(--color-popover-active)` | The highlighted item inside an overlay. |
| `--color-code-bg` | `bg-(--color-code-bg)` | Code and diff areas. |

shadcn's `accent` is our **sunken surface**, not the brand color. The brand
color is shadcn's `primary`.

### Text

| Token | Class | Use |
|---|---|---|
| `--color-fg` | `text-foreground` | Primary text. |
| `--color-fg-muted` | `text-muted-foreground` | Meta text and secondary labels (AA for body). |
| `--color-fg-faint` | `text-(--color-fg-faint)` | Placeholders, glyphs, and secondary identifiers (4.5:1 in every palette, held by `contrast.test.ts`). Never body copy. |

### Brand and status

| Token | Class | Use |
|---|---|---|
| `--color-brand` | `bg-primary`, `text-primary` | Primary button, checked controls, links, insertion lines, the roadmap's today marker, focus. |
| `--color-success` | `text-(--color-success)` | Open, additions, passing checks. |
| `--color-danger` | `text-destructive`, `bg-destructive` | Closed (PRs), deletions, failures, errors. |
| `--color-warning` | `text-(--color-warning)` | Pending, draft. |
| `--color-pr-merged` | `text-(--color-pr-merged)` | Merged. |

Status colors share one lightness and chroma, so they sit at matched
perceptual weight in every palette. Diff tints derive from them via
`color-mix`. **Never use `primary` as a surface fill** for rows, sections
or selection.

### Option colours (GitHub Projects)

GitHub project single-select options carry one of eight colours. They map to
`--color-option-*` tokens that alias or derive from the theme's own status
colours, so no option outshouts a status in any palette. Derived hues (blue,
orange, pink) take hue, lightness and chroma offsets from per-palette
`--option-{h,l,c}-*` variables, written by `scripts/option-colors.ts`.
`optionColors.test.ts` keeps every derived option at least 0.08 OKLab ΔE from
the brand and from every other option, in every palette. Only glyphs and dots
carry option colour; text never does.

### Borders

Use them only for structure:

| Use | Class |
|---|---|
| Form controls | `border-input` (primitives already apply it) |
| Separators between unrelated regions (sticky page bars, diff file cards) | `border-border` |
| Code and diff containment | `border-border` |

Never use borders to separate list rows, wrap cards, underline toolbars, or
divide a sidebar from the content.

## Typography

Only these sizes exist. **Never use `text-xs`, `text-sm`, `text-base`,
`text-lg` or pixel values.**

| Class | Size / line-height | Use |
|---|---|---|
| `text-micro` | 11 / 1.2 | Badges, eyebrow labels (`uppercase tracking-widest`) |
| `text-caption` | 12 / 1.4 | Counts, timestamps, keyboard hints, toolbar controls |
| `text-ui` | 13 / 1.35 | Buttons, tabs, menu items, row meta |
| `text-code` | 13 / 20px fixed | Code, diffs, file names (the fixed height keeps the virtualized code view's row math intact) |
| `text-body` | 14 / 1.55 | Comments, paragraphs, row titles |
| `text-body-lg` | 16 / 1.5 | Rare lead copy |
| `text-title` | 18 / 1.35 | Section titles |
| `text-heading` | 24 / 1.25 | Page headings, issue and PR titles |
| `text-display` | 32 / 1.15 | Login and empty-state centerpieces |
| `text-mark` / `text-mark-sm` | 9.5 / 8.5, line-height 1 | Repo-mark glyphs only (an identity graphic, like an icon) |

- Tokens set size, line-height and tracking; **callers set weight.** Row
  titles use `font-[475]`, emphasis and labels use `font-medium`, and
  everything else stays regular. Avoid bold in chrome.
- `font-mono` is for identifiers and code: issue and PR numbers, SHAs,
  branches, paths, code. Labels and prose use sans.
- Use `tabular-nums` for counts that change in place.
- Keep prose under 72ch.

## Spacing

Base unit 4px. Prefer these steps:

| Step | Use |
|---|---|
| `1` (4px) | Icon gaps, between list rows |
| `2` (8px) | Inside components |
| `3` (12px) | Between related items, row content columns |
| `4` (16px) | Between groups, row side padding |
| `6` (24px) | Between sections, page padding |
| `8` (32px) | Page-level separation |

Use `gap-*` for stacks (`flex flex-col gap-*`), never `space-y-*`.

## Radius

The tokens override Tailwind's defaults; **`rounded-lg` is 6px here.**

| Class | Value | Use |
|---|---|---|
| `rounded-sm` | 3px | Kbd, tiny chips |
| `rounded-md` | 4px | Items inside overlays, small icon buttons, group headers |
| `rounded-lg` | 6px | Rows, toolbars, buttons, inputs, popovers, menus, code blocks |
| `rounded-island` | 10px | Islands, and the top corners of island tabs (they are part of the sheet) |
| `rounded-xl` | 12px | Dialogs, floating bars, notices |
| `rounded-full` | — | Avatars, label pills, status dots |

## Elevation and layering

In-flow surfaces never cast shadows: headers, toolbars, sidebars, rows,
cards. Islands are the one exception, with a fixed recipe (see Islands).
Overlays use their primitive's recipe and nothing else:

| Overlay | Recipe |
|---|---|
| Popover, menu, hover card | `bg-popover rounded-lg shadow-md ring-1 ring-foreground/10` (from the primitive) |
| Floating bar, notice | `bg-popover rounded-xl shadow-lg ring-1 ring-foreground/10` |
| Tooltip | The primitive (`bg-foreground text-background`) |

Use only this z-index scale:

| Layer | Use |
|---|---|
| `z-10` | Stretched row link (`after:` overlay) |
| `z-20` | Interactive controls inside a row (label pills, author links, checkboxes) |
| `z-30` | Sticky in-page bars (group headers, diff toolbar), fixed page affordances |
| `z-40` | Floating action bar |
| `z-50` | Radix overlays: popovers, menus, dialogs, tooltips |

## Interaction states

| State | Treatment |
|---|---|
| Rest | No background. |
| Hover | `hover:bg-muted` |
| Selected / active | `bg-accent` (hover keeps it) |
| Open (trigger with a popover) | `aria-expanded:bg-muted` (built into `Button`) |
| Disabled | `opacity-50`, no pointer events |
| Pending | A spinner in place of the control, so the footprint doesn't change |

**Focus.** Never remove focus without a replacement.
- Primitives (`Button`, `Input`, `Checkbox`) own their focus ring. Don't override it.
- Custom controls: `outline-none focus-visible:ring-1 focus-visible:ring-ring`.
- Whole-row links put the ring on the stretched overlay:
  `focus-visible:after:ring-1 focus-visible:after:ring-ring`.

## Layout

### Chrome
- Pages have no navigation bar of their own. Global controls live in the sidebar; each island owns its header (`h-9`); see Islands. Rows inside
  chrome are `h-* flex items-center`. **Never use `py-*` on a chrome bar.**
- Each tab scrolls in its own pane, with no chrome above the page inside it.
  Sticky page bars stick at `top-0`; sticky sidebars offset only by the page's
  own padding (`top-6` under a `py-6` container).
- Full-height regions size against the pane, never the viewport:
  `var(--pane-height, 100dvh)`, not `100dvh` or `min-h-screen`.

### Containers
Wrap every page in `<Container>`. It owns horizontal padding
(`px-4 sm:px-6`) and the user's width preference: Small 896, **Medium 1280
(default)**, Large 1536, Full. Never hand-roll `max-w-*` on a page.

### List page (issues, PRs)
```
Container
  ├── Toolbar (bg-muted, rounded-lg, p-2)
  │   ├── State tabs (Open / Closed with counts)
  │   └── Search · Filter · Display · primary action
  ├── Filter pills (only when filters are active)
  └── List (gap-1)
      ├── Group header (sticky, when grouped)
      ├── Row … Row
      └── Load more
```

### Detail page (issue, PR)
```
Container
  ├── Header (title, state, meta, actions)
  ├── Sub-tabs (Conversation / Commits / Checks / Review)
  └── Main (comments, timeline, merge box) + Sidebar (reviewers, assignees, labels)
```

### Review page
```
Full viewport, no Container
  ├── Sticky bar (back, PR context, Unified/Split, Submit)
  ├── File tree (same surface as the page)
  └── Diff cards (gap-3)
```

## Islands

The workspace is a darker **frame** holding a sidebar and rounded **islands**. Every page renders inside an island. Vocabulary is in
`GLOSSARY.md`; the shell lives in `components/shell/TabHost.tsx`.

### Frame
- `--color-frame` is derived from the theme's `--color-bg` with Linear's
  low contrast: 5% toward the text colour in light themes, 16% toward
  black in dark themes. Islands sit barely above the frame; the hairline
  edge does most of the separating.
  A palette that needs a different frame sets `--color-frame` in its
  `themes/*.css` block. Never hardcode a frame colour in a component.
- The frame leaves a consistent `max(8px, safe-area)` gutter on every outer edge, including narrow screens. The sidebar-to-island gap is `8px`; gaps between islands are `12px`. No global header row reserves space above the islands.

### Island
- An island is its header (tabs, on the frame) above its **sheet**: the
  sheet is `bg-background rounded-island overflow-hidden`, with
  `shadow-(--island-shadow)` at rest and `shadow-(--island-shadow-focus)`
  for the focused island. The recipe is a 1px hairline edge plus
  `--island-elev`: a barely-there drop in light themes, a 1px top
  highlight in dark themes. Don't add others.
- Edges are Linear-style: a translucent tint of the text colour, never a
  border colour. Idle `--color-island-edge` (fg 9%), focused
  `--color-island-edge-focus` (fg 13%). No brand on the edge or the tabs.
- An island is a `@container`, so its header adapts to the island's
  width, not the window's.
- Islands are labelled regions (`<section aria-label>` naming the
  selected tab's page and repo). A press or keyboard focus anywhere in an
  island focuses it.

### Layout and gaps
- The layout is a tree of islands and row/column splits
  (`src/app/workspace/model.ts`). Islands render as flat, absolutely
  positioned siblings (`IslandLayout`), so splitting or resizing never
  remounts a page.
- Minimum island size is **320×200**. Resizing never goes past it.
- A gap is a focusable `role="separator"` with `aria-orientation`. At rest
  it is just frame; on hover (after 150ms), focus or drag a 2px
  `bg-primary` line appears, inset 12px from its ends. Cursor
  `col-resize` / `row-resize`.
- Gaps resize by drag, or with arrow keys while focused (16px, Shift
  64px, Home/End to the limits). Double-clicking a gap equalizes its
  split.
- Docking drags hit-test against the islands: the outer 28% of an island
  from its nearest edge splits it, the centre moves into it, the strip
  inserts at a 2px `bg-primary` line, and the outer 24px of the islands
  area docks at the window edge. Every preview but the line carries a
  centred label chip ("Split right", "Move here", "Merge tabs", "Dock at
  window left"). Dropping on your own island's centre does nothing.
- Double-clicking an island header (outside buttons, links and sections)
  maximizes the island over the others; again restores the exact
  previous sizes. Nothing animates.

### Global controls
- The sidebar's top row (`h-10`) is the account switcher (avatar, login, ⌄) on
  the left, then the command-search icon and the sidebar toggle. The collapsed
  rail keeps only the toggle on top and stacks search and account at its foot. There is no global title
  bar or visible command-search field. Cmd/Ctrl+K still opens command search.
- Repo identity lives in each island's breadcrumb row and the repo's sections
  in the repository row under it; focused
  context is reflected by the focused island and browser URL.
- Offline, rate-limit and storage-full notices float at the workspace's
  bottom-right while needed, without reserving space (all focusable `Badge`s
  with a tooltip).
  An expired sign-in shows a persistent top-centre toast with its recovery
  action and never replaces tabs or drafts.
### Island header
- `h-9 flex items-center gap-1 pr-0.5` (tab row inset `pl-2.5`, the island radius, so the first tab clears the sheet corner), sitting on the frame outside the
  sheet and overlapping it by 1px (`-mb-px`, above it) so the selected tab
  covers the sheet's top edge. The tab row takes the
  remaining width, then the island menu (`Button ghost icon-sm`,
  `Columns2`: Split right, Split down, Maximize/Restore). The header holds
  only tabs and island actions; location lives in the rows below.
- **Tabs:** `h-[31px] rounded-t-island pl-2.5 pr-1.5 gap-1.5 text-ui`, 64–220px
  wide, bottom-aligned in the row.
  Order: repo mark (`sm`) → state icon (16px box, `size-3.5`, coloured by
  open / merged / closed / draft) → mono `#number` in `--color-fg-faint` →
  title (truncates) → close `×` (shown on hover and on the selected tab).
  A tab whose page has an unsent draft shows a 6px `--color-warning` draft
  dot in the close slot instead; `×` replaces it on hover. Closing never
  prompts: the draft stays with the page.
- Tab states: rest has no fill; hover `bg-accent` (the sunken token).
  The selected tab is part of the sheet, like a folder tab: `bg-background`,
  and the sheet's edge continues around its sides and top (a 1px border
  drawn just outside the tab, no bottom) in the same colour as the
  island's edge, idle or focused. Its text is `text-foreground` in the
  focused island, muted elsewhere.
- Tabs activate on pointer-down. Nothing animates on switch.
- Pinned tabs lead the row and show only their repo mark and state icon,
  with the title in the tooltip. They keep their draft dot and survive
  bulk close actions. Pin and unpin are in the tab menu and command palette.
- The tab row scrolls horizontally and keeps the selected tab visible.
  While it overflows, a chevron menu lists every tab, including pins. In
  narrow mode the island switcher lists them instead, so there is never a
  second menu with the same list.
- A maximized island shows a Restore button (`Minimize2`) before the
  island menu, so hidden islands never look closed.
- In narrow mode the header is sidebar toggle → tabs → island switcher:
  no island menu, no tab chevron.

### Breadcrumb row
`BreadcrumbRow` (`components/shell/BreadcrumbRow.tsx`), directly under every
island's tabs, for its selected tab:

```
[mark] owner / repo ⌄  ›  #n Title ⌄      ⎇ branch ⌄  ↗
```

- `mt-1 h-8 flex items-center gap-2 pl-2 pr-1.5 text-ui text-muted-foreground`. The `mt-1` keeps it clear of the tabs above.
  Crumbs are `h-6` links; a crumb and its chevron share one hover surface
  (`bg-accent/60`). Separators are `›` in `--color-fg-faint`. The current
  crumb is `font-medium text-foreground` and goes nowhere.
- Crumbs are links that navigate the island's tab: ⇧-click opens a new tab,
  ⌥-click opens to the side, ⌘/Ctrl-click goes to the browser.
- Each chevron opens a `SiblingPicker` (shadcn Popover + Command) listing
  the crumb's siblings: repos grouped by owner (picking one keeps the
  section), or the repo's other PRs/issues with state
  icons and mono numbers. It opens on the current item; ↵ opens here, ⇧↵ in
  a new tab, ⌥↵ to the side, Esc closes, and the chevron toggles it.
- Remote lists share their queries with the sidebar and list pages and load
  only while a picker is open: `Skeleton` rows on first load, cached rows at
  once with a silent refresh, and the empty-state pattern with Retry when
  loading fails with nothing cached.
- Branch-aware pages (Code, Commits, Actions) add a mono branch chip with
  the same picker; choosing a branch switches the page (`?branch=`).
  GitHub does the searching, so a repository's 900th branch is as easy to
  reach as its first. Actions also offers All branches. Then Open in GitHub (`ExternalLink`,
  only where GitHub has the page) ends the row.
- An unknown PR or issue title shows a `Skeleton` (`h-3 w-36`).
- Unfocused islands dim the row (`opacity-65`). Islands at 480px and
  narrower drop the owner, the item title and the branch name.
- App-wide pages (Inbox, profiles) show one crumb naming the page.

### Repository row
`RepoNav` (`components/shell/RepoNav.tsx`), under the breadcrumb row on every
repo page: lists, items, files and sub pages.

```
[Code]  Issues  Pull requests  Actions  Projects  Releases  Commits
```

- `h-9 flex items-center gap-0.5 px-2 text-ui text-muted-foreground`. Links
  are `h-7 rounded-md px-2 gap-1.5`, icon (`size-3.5`) then label; hover
  `bg-muted`, current `bg-accent font-medium text-foreground`.
- It never moves or changes between pages of a repo. On an item or sub page
  its section stays marked, and clicking it goes back to the list.
- Up to 700px only the current section is named; the others are icons with
  tooltips. Labelled links have no tooltip.
- Same click modifiers as crumbs. Unfocused islands dim it with the
  breadcrumb. App-wide pages have no row.

### Sidebar

The sidebar holds Inbox, Favorites, Your repos, then Organizations. Repository
lists start with six rows and reveal more on request. There is no filter
field: command search (Cmd/Ctrl+K) finds repos and favorites. Organizations
start collapsed and load accessible repos when expanded; their repos indent
under a hairline guide (`bg-foreground/8`) with the caret beside the name.

- Section headers are quiet: `h-7 text-caption font-medium` in
  `--color-fg-faint`, sentence case, no icons. Hovering shows a collapse caret
  and the section's one action (Favorites: favorite this page). In the rail a
  section header is a hairline.
- Rows are `h-7 rounded-md px-2 gap-2 text-ui`, icon or repo mark first.
  Each row has one trailing slot: at rest a count pill (Inbox) or up to three
  3px dots for tabs open on that repo; on hover the favorite star takes the
  slot. No star shows at rest.
- Favorited views read like the breadcrumb: `nickai-app › PRs`, with the
  section in `--color-fg-faint`.
- The current row is `bg-accent text-foreground`; others are
  `text-foreground/90` with muted icons. Gaps between sections are `gap-3.5`. Your repos includes owned and direct-collaborator
repos, not every repo from organization membership.

Favorites are explicit local navigation preferences for this verified account
on this device. Repos and specific pages are independent entries; a page label
uses `repo › section` on screen, `repo · section · owner/repo` as its
accessible label, and the owner/repo in its tooltip. Keep the favorite action
keyboard accessible (it reveals on focus too, and always shows on touch). Do not populate the
sidebar with GitHub stars, recent pages, or expanded pull request queues.

### Repo marks
- `RepoMark` (`components/shell/RepoMark.tsx`): a 16px (`sm` 14px)
  rounded square with the repo's initial (`text-mark`, `sm` uses
  `text-mark-sm`), two letters when two open or favorite repos share one.
  Only open tabs and favorites count, both local state, so a mark never
  changes when network data arrives.
- Colour hashes the repo's full name onto a curated hue set that skips
  the status hues. Every hue shares `--repo-l` / `--repo-c`, so no repo
  is louder than another. Fill is the colour at 20% over `bg-muted`, `ring-1 ring-inset`
  at 35%. With `<html data-repo-color="off">` marks go neutral.
- A repo that ships a favicon (`favicon.svg|ico|png` at the root or in the
  usual static folders; failing that, the shallowest favicon, logo or
  Next.js `app/icon` anywhere outside examples, fixtures, tests and similar
  folders — `lib/repoFavicon.ts`) shows it in the mark's box
  instead: same size and radius, `object-contain`, no fill or ring. The
  letter shows until the icon is known, so the first visit to a repo can
  swap letter → favicon once. Afterwards the icon comes from the IndexedDB
  cache with no request: it replaces the letter as soon as that local read
  finishes, right after load. Repository favicons can be turned off in
  Settings.

### Settings
- Settings is a scrollable shadcn Dialog over the workspace, including direct
  `/settings` visits. Opening and closing it preserves tabs, focus and layout;
  closing restores the focused tab's URL. It has a visible title and close
  button, traps keyboard focus, and dismisses with Escape.
- Repository colours and repository favicons default on and can be turned off in Settings. Preferences
  remain local to the browser. There is no tabs on/off mode.
- The avatar menu contains Settings, theme controls, Reset layout and Sign out.
  Reset layout gathers all open tabs and pins into one island, keeps the
  focused tab selected, and offers Undo.

### Narrow workspace

Below 720px, or when the saved island sizes cannot each provide 320×200px,
show only the focused island at full width. A compact icon in its existing tab strip lists every island and tab. Use the same tab labels as the tab strips, retain
keyboard menu navigation, and return focus to the selected page.

The sidebar toggle in the island strip and Cmd/Ctrl+B open the sidebar in a left Sheet. Reuse the desktop
sidebar content, close it after a launch or when a drag begins, and keep
docking targets available after the drawer closes. A resize never changes
the saved layout or sidebar width: determine fit using the hypothetical
desktop sidebar space, and restore the exact layout when it fits again.
Hidden selections pause their page queries and share the eight recent-tab
memory budget; pinned tabs remain mounted.

## Components

Use the shadcn primitives in `src/app/components/ui/` for every popover,
menu, dialog, command palette, tooltip, checkbox and input. Never wrap Radix
yourself.

### Rows
- Flat on the page: no background at rest, `hover:bg-muted`, `rounded-lg`,
  no dividers, `gap-1` between rows.
- The whole row is a link: the title link stretches over the row
  (`after:absolute after:inset-0 after:z-10`). Secondary links and controls
  sit above it at `relative z-20`.
- Anatomy: `px-4 py-2.5`, a 16px state icon (`mt-0.5`), a `text-body
  font-[475]` title with label pills inline, then a meta line in `text-ui
  text-muted-foreground` with `#number` in mono.
- Selectable rows reserve a checkbox gutter (`pl-10`). See Selection.

### Toolbars
`bg-muted rounded-lg p-2`. Controls are `h-7` (`Button size="sm"`, inputs
`h-7 text-ui`): state tabs on the left, search, filter and display on the
right. Toolbars recede; they never dominate.

### Group headers
Sticky at `top-0` with `z-30 bg-background`. The header
button is `min-h-10 rounded-md bg-muted/60 px-3 text-ui font-medium`:
chevron, icon, label, then the count in `text-caption tabular-nums
text-muted-foreground`.

### Dense item rows (Projects)
Collections of planning items use a single-line `h-10` row with fixed slots,
so every column scans straight down: checkbox gutter, priority (`w-4`),
status glyph (`w-4`), ID (`w-(--id-w)`, measured, with a reserved `w-3` state
slot), title (`text-body font-[475]`, the stretched link), packed property
chips (only set values), assignees (`w-14`). Same hover, selection and focus
treatment as other rows. Issue and PR lists keep the two-line row.
The inline composer is built from the same slots (lead glyph on the status
column, destination on the ID column, title on the title column), so a new
item doesn't move when it becomes a row. Below 480px the row drops to `pl-3`,
shows a short `#n`, and the checkbox gutter appears only while selecting
(started from the row's menu).

Meta separators (`·`) are their own flex child (`MetaDot`), so the
container's gap sets equal space on both sides; never a `"· x"` string.

### Board
Lane `bg-muted/60 rounded-lg p-1.5`, lane header `h-10` (aligned with group
headers). Card `bg-background rounded-lg p-3 ring-1 ring-(--color-island-edge)`,
hover `ring-(--color-island-edge-focus)`, selected `bg-accent`. This is the one
in-flow surface with a hairline: a card on a raised lane needs an edge, and it
reuses the island-edge recipe rather than `border-border`. No shadow at rest;
the drag overlay uses the overlay recipe.

### Item page and peek (Projects)
Opening an item (click, ↵) gives it its own page, as Linear does: it covers
the whole project page, the view stays mounted underneath (Back and Esc
return to the same row and scroll), and the shell trail becomes
`Projects › Project › item`. A centred reading column (`max-w-[860px]`) holds
the title (`text-heading`), description and activity; properties sit in a
`w-[320px]` sidebar with a left hairline from 1000px of page width. Narrower,
the key values sit on one line under the title with an "All properties"
expander, so the description stays on the first screen. Space peeks instead:
a one-column preview over the list from the right (`min(720px, 88%)`, a
left hairline and the overlay shadow; full-island on phones) that leaves the
URL and the row's focus alone. j/k walk items in both.

### Selection (multi-select)
Reference: `features/repo/components/BulkSelection.tsx` and `BulkActionBar.tsx`.
- **Checkbox:** `ui/checkbox` (supports `"indeterminate"`), at `left-3 top-3`
  in the row's reserved gutter. Hidden until the row is hovered or focused;
  shown on every row once anything is selected; always shown on touch.
- **Selected row:** `bg-accent`. Adjacent selected rows merge into one block
  (shared corners squared, the gap filled). No ring, border, or brand tint.
- **Behavior:** in selection mode a row click toggles the row. Modifier-clicks
  keep native link behavior. Rows that leave the view leave the selection.
- **Keys:** `x` toggles, `Shift-x` / Shift-click extend a range, `⌘A` selects
  all, `Esc` clears.

### Floating action bar
- Centered at the bottom (`fixed bottom-6`), `h-11 p-1.5`, overlay recipe
  above. Contents: master checkbox and count, a vertical `Separator`, ghost
  `size="sm"` actions (icon-only below `sm`), another `Separator`, then clear
  (`size="icon-sm"`).
- Results appear in a notice stacked above the bar (`h-10`, same surface)
  with **Undo** or **Retry**. Successes auto-dismiss after 6s; errors stay
  until dismissed.
- On narrow screens it owns the bottom of the viewport, and page scroll
  controls hide.

### Pickers
Label, assignee, reviewer and status pickers use `SidebarPicker` (with `quickKeys`
for 1–9 selection and `group` for headed sections). It's the
same component in detail sidebars and the bulk bar: ✓ when every target has
the value, – when only some do (`mixedIds`), and `closeOnSelect` for
single-choice pickers. List filters use `ui/filter-bar`.

### Buttons
`Button` variants: `default` (brand, at most one primary action per view),
`ghost` (toolbars, bars, icon actions), `outline`, `secondary`,
`destructive` (soft tint), `link`. Sizes: `xs` h-6, `sm` h-7, `default`
h-8, `lg` h-9, plus `icon-*` squares. Icons take
`data-icon="inline-start|inline-end"` and no manual size. Don't invent
variants.

### Tooltips and previews
Two hover surfaces, each with one job:

- **Shell tooltip** (`ShellTipContent`) for islands and app chrome: tabs,
  sidebar rows, island controls. Inverted to the theme (the tooltip
  primitive). A title line (`text-caption font-medium`, two lines max), then
  one quiet detail line (`text-micro`, `text-background/65`) whose parts join
  with `·`: a state dot and mono `owner/repo#n`, state, pinned, draft.
  Identifiers truncate, never wrap. 500ms first, instant between neighbours.
- **Preview card** (`EntityHoverCard`) for content refs: #issues, PRs and
  @people inside comments and descriptions. The hover-card primitive, `w-72`.
  An identity line (state icon, mono `owner/repo#n`, age in fg-faint), the
  title (`text-ui font-medium`, two lines), the first line of the body, labels,
  then author and comment count. Loading is a `Skeleton` card.

Never use a preview card on chrome or a shell tooltip on content.

### Shortcuts
Every icon-only control gets a tooltip. Put shortcuts in the tooltip as
`<Kbd>`, set `aria-keyshortcuts`, register them with `useKeybindings`, and
list them in `KeyboardHelp.tsx`. `Esc` belongs to the innermost layer
(input, picker) before any page-level action.

### Active surfaces
A card that communicates state (ready, conflict, merged) tints from one
status variable. Reference: `PrMergeBox.tsx`.

| Layer | Formula |
|---|---|
| Border | `color-mix(in oklab, var(--status) 40%, var(--color-border))` |
| Background | `color-mix(in oklab, var(--status) 6%, var(--color-bg))` |
| CTA border | `color-mix(in oklab, var(--status) 50%, var(--color-border))` |
| CTA background / hover | `12%` / `20%` into `var(--color-bg-subtle)`, text `text-foreground` |

Mix into theme tokens, never into `transparent`, so tints keep the
palette's warmth. No glow.

### Diffs
- Review files are separated by `gap-3`. The file header is `bg-muted` and
  sticky below the toolbar; hunk headers use the same surface. Single-hunk
  files skip the hunk header.
- Media files render a Before/After pane pair (a single pane when added or
  removed) on a palette-derived checkerboard. Other binaries get a one-line
  notice and an "Open on GitHub" link. Never show "No changes" for a 0/0
  file without a patch.

### Changed-file tree
File rows always show `+N −N`. Folder rows carry their descendants' rollup:
always shown when collapsed, shown on hover or focus when expanded, and
always shown on touch.

### Sidebar sections
Sidebar cards are `Card variant="surface"`: a surface step (`bg-muted/60`) with no
border or shadow. Their heading is the shared `SectionHeader` (`text-caption
font-medium text-muted-foreground`, sentence case, `size-3` icon). Known
deviation, filed separately: comment cards (`variant="muted"`) still carry
`border shadow-sm`, and `IssueDetail.tsx` uses `text-xl font-semibold`.

### Loading and empty states
- Skeletons (`SkeletonGroup` + `Skeleton`, `skeleton-fade`) mirror the final
  geometry exactly: same padding, gutters and icon positions.
- Empty states: a centered `size-5` icon in `--color-fg-faint` above one
  `text-body text-muted-foreground` line.
- Errors use `PageError` / `RegionError` with `describeError`: what failed, why
  in words, and Retry. A page that throws is contained in its tab.
- A list never shows a shorter result as the whole one: say what was left out.

## Motion

- Micro-interactions take 120–160ms on `cubic-bezier(0.16, 1, 0.3, 1)`;
  hovers use `transition-colors`.
- Radix primitives animate through `tw-animate-css` `data-[state]` classes.
  Never add keyframes.
- Toasts (the layout undo notice, the expired sign-in alert) use shadcn
  `sonner` (`components/ui/sonner.tsx`): it owns their motion, stacking,
  and pauses auto-dismiss on hover and keyboard focus. Never hand-roll one.
- Other app-owned enter and exit (floating bars, sidebar lists) uses
  framer-motion `AnimatePresence`: opacity plus at most 8px of translation.
  Under `useReducedMotion`, drop translation and scale; for CSS transitions
  use `motion-reduce:`.
- No scroll-linked motion.
- `EASE`, `EASE_CSS` and `DURATION` (`quick` 120, `base` 160, `move` 200) live
  in `lib/motion.ts`; `ease-snappy` is the Tailwind utility for the same curve.
  Reorders FLIP by hand with `element.animate()` (transform only) on mounted
  rows, starting from the current on-screen position so motion is
  interruptible. Nothing animates width or height.

## Anti-patterns

- Card wrappers or borders around list rows.
- `primary` as a fill for rows, selections or sections.
- Shadows on in-flow surfaces.
- An in-page sidebar on a different surface from the page. (The workspace
  sidebar is chrome and sits on the frame.)
- Navigation bars inside pages. Repo identity and sections belong to the
  island's breadcrumb and repository rows; search and account to the sidebar.
- `text-xs` / `text-sm`, arbitrary pixel sizes, or z-index values off the scale.
- Hover reveals that shift layout, or skeletons that don't match the loaded rows.
- Hand-rolled popovers, menus, checkboxes or tooltips.
- Decorative color. Color is state.
