# Projects — page and interaction design

Status: **approved 2026-12-01** (council: UX 9.6, Typography 9.6, Motion 9.7); implementation approved the same day (UX 9.6, Typography 9.6, Motion 9.6). Scope: GitHub Projects (v2) inside
Githut, issue #84. Everything here obeys `DESIGN.md`. The places where this
feature needs something `DESIGN.md` doesn't define, or exposes an existing
violation, are listed in §15 as amendments, to be merged into `DESIGN.md` with
the implementation.

The bar is Linear: dense, calm, keyboard-first, and nothing jumps. It must also
read as a Githut screen, built from the same rows, toolbars, group headers,
pickers, sub-tabs and bars as Issues and PRs.

## 0. Rules

1. **Reuse, never fork.** Each surface is built from existing components (§10).
   When a component is too specific, it is **generalized in place** and the
   issue/PR screens keep working. No `Project*` copy of anything that exists.
2. **No native controls.** No `<select>`, `<input type=date>`, `<details>`, or
   raw `<h2>`/`<label>` forms. Pickers are `SidebarPicker`, dates are
   `Calendar` in a `Popover`, forms use `Field`/`Input`/`Textarea`.
3. **Optimistic, quiet, undoable.** Edits apply at once. Plain field edits are
   silent. Moves, removals, archives and bulk edits get the bar notice with Undo.
   A failed write reverts and offers Retry.
4. **GitHub is the source of truth, and nothing pretends.** Everything the
   GraphQL API can write is edited in Githut (verified by introspection, §14).
   The few things it can't write (view grouping/sort/column visibility,
   workflow rules) are either clearly saved **on this device** or open the exact
   GitHub page with `Edit on GitHub ↗`. They never look like a server save.

## 1. Information architecture

| Entry | Route | Shows |
|---|---|---|
| Sidebar → **Projects** | `/projects` | Every project you can see, grouped by owner (you, then orgs). |
| Repo section menu → **Projects** (between Issues and Actions) | `/$owner/$repo/projects` | Projects linked to that repo, using the same list component. |
| A project | `/projects/$kind/$login/$number` | Opens the **last view you used** in that project (else its first view). |
| A view | `…?view=<n>` / `…?view=overview` | List, Board, Roadmap or Overview. Temporary overrides live in search params (`q`, `f`, `group`, `sort`, `zoom`): shareable, and kept on Back. |
| An item | `…&item=<itemId>` | Item panel open over the view. Back closes it and restores focus. |
| Issue / PR sidebar | — | **Projects** card (§6.5). |

**Tab and breadcrumb.** The island tab shows `SquareKanban` (`size-3.5`, in the
state-icon slot) + the project title. The breadcrumb is
`Projects ⌄ › Hushbox ⌄ › Sprint board ⌄`, or `[mark] octo / hushbox ⌄ ›
Projects ⌄ › Hushbox ⌄ › …` in a repo. The chevrons are `SiblingPicker`s
(projects grouped by owner; the project's views). Open in GitHub ↗ ends the
row and opens the exact view.

## 2. Projects directory

The **List page** layout from `DESIGN.md`.

```
Container py-6
├── Toolbar  bg-muted rounded-lg p-2
│   ├── StateTab  ⊞ 6 Open   ⊞ 2 Closed
│   └── Search… (h-7 w-44) · Filter (Owner, Template) · Display (group: Owner|none · sort: Updated|Title|Number) · [+ New project]
├── FilterBar pills (only when active)
└── GroupedList (gap-1), grouped by owner — header: [Avatar 16] octo  6
```

**Row**: the existing issue-row anatomy (`px-4 py-2.5`, 16px icon `mt-0.5`,
two lines). Projects are few and identity-heavy, so the two-line Issues row is
right here; item lists use the dense row in §5.1.

```
[⊞]  Hushbox  [Template]                                              14 items
     #1 · Private · updated 3h ago · 2 repos
```

- Icon `SquareKanban size-4`: open `text-(--color-success)` (same as an open
  issue, so state color means the same thing everywhere), closed
  `text-(--color-fg-faint)`.
- Title `text-body font-[475]`. A template gets a `Badge` (`text-micro`).
  Meta is `text-ui text-muted-foreground` with mono `#1`.
- The trailing count is `text-caption tabular-nums text-muted-foreground`,
  hidden at island width ≤ 480px.
- The row is a stretched link. Hover prefetches after 100ms of intent, never
  while scrolling. `j/k`, `↵`, `⇧↵` new tab.
- Skeleton: `IssueListSkeleton`. Empty: the empty-state pattern ("No projects
  yet", "No projects match", "No projects linked to hushbox" + ghost `Link a
  project`).

**New project**: a shadcn `Dialog` (`rounded-xl max-w-md`) built from `Field`
rows.

```
New project                                                  ×
Title        [ Hushbox v2.1                           ]
Owner        [ (o) octo                             ⌄ ]   SidebarPicker single, avatars
Start from   ( Blank ) ( Board ) ( Roadmap ) ( Template ⌄ )   ToggleGroup
Repository   [ Link a repository (optional)         ⌄ ]   SidebarPicker
                                          [Cancel] [Create project ↵]
```

↵ submits. The button shows its pending spinner in place. On success the app
navigates to the project with the composer focused (§5.6). Board/Roadmap
create the first view with that layout (`updateProjectV2View`).

## 3. Project page

```
List, Overview: Container py-6 · Board, Roadmap: full island width, px-4 sm:px-6 pt-6
├── Header  h-10 flex items-center gap-3
│   [⊞] Hushbox  ● On track · Nov 21                 (o)(m)(j)  [⋯]
├── Description  text-ui text-muted-foreground, one line, truncates (hidden if empty)
├── View tabs  (SubTabs, the PrSubTabs recipe)
│   Overview   ≡ Backlog 14   ▥ Sprint board 6 •   ▤ Release plan   [+]
├── Toolbar  bg-muted rounded-lg p-2   (not on Overview)
│   ├── StateTab  ◉ 14 Active   ⊟ 3 Archived
│   └── Search… · Filter · Display · [Reset] [Save view ⌄] · [+ New item]
├── FilterBar pills
└── Canvas (List | Board | Roadmap) + item panel (§6)
```

- **Title**: `text-heading font-[475] tracking-tight` (the `PrHeader` recipe),
  one line, truncates. `⊞` is a 16px `SquareKanban` in `--color-fg-faint`.
- **Health pill** (latest status update): a new `StatusPill` health variant
  (dot + label `text-caption` + target date). On track = success, At risk =
  warning, Off track = danger, Complete = pr-merged, Inactive = fg-faint dot
  with muted text. Clicking opens Overview › Updates. There's no pill when
  there are no updates.
- **Avatars**: up to 3 collaborators, 20px `Avatar`, `-space-x-1.5 ring-2
  ring-background`; the tooltip lists everyone.
- **⋯** `DropdownMenu`: Settings… `⌘,` · Copy link · Open in GitHub · Make a copy… ·
  separator · Close project / Reopen.
- **View tabs** use **`SubTabs`**, extracted from `PrSubTabs` (which then
  renders through it): `Button variant="ghost"` (h-8), active
  `bg-muted !text-foreground font-medium aria-current="page"`, layout icon
  `data-icon="inline-start"` (`List`, `SquareKanban`, `GanttChart`), and the
  count in `tabular-nums text-muted-foreground`. **Overview** is first and has
  no count. A view with unsaved temporary changes shows the 6px
  `--color-warning` draft dot after its label. Overflow scrolls horizontally and
  keeps the active tab visible. Right-click or `⋯` on hover/focus opens
  (`ContextMenu`/`DropdownMenu`): Rename (inline, in the tab), Duplicate,
  Layout ▸ List/Board/Roadmap, Copy link, separator, Delete (confirm). These
  run `updateProjectV2View`, `createProjectV2View` and `deleteProjectV2View`.
  `[+]` opens a menu: New List / Board / Roadmap view → `createProjectV2View`,
  selected and renamed inline straight away.
- **Two kinds of view change, marked separately.**
  - **Server-saveable** (filter, visible fields, name, layout). A temporary
    change marks the tab with the warning draft dot, and the toolbar shows
    `Reset` (ghost sm) and `Save view ⌄` (outline sm): **Save to "Sprint
    board"** (`updateProjectV2View`), Save as new view…, Copy filter.
  - **Device-only** (grouping, sub-grouping, sort, collapsed and hidden lanes,
    roadmap zoom, Sum field). GitHub exposes these for reading
    (`groupByFields`, `verticalGroupByFields`, `sortByFields`) but not for
    writing. Githut **starts from GitHub's values**, so a teammate's Board
    grouped by Iteration opens grouped by Iteration. A local change is stored
    per view in a persisted Zustand prefs store (like `listGrouping`). The
    changed Display row then shows a quiet `text-caption text-muted-foreground`
    note, "Differs from GitHub · this device", with `Reset`. There's no tab dot,
    because nothing can be saved to the server.
- **Read-only role** (`viewerCanUpdate === false`): New item, `[+]`, tab
  menus, drag and the composer are absent. Toolbar's trailing slot shows a
  `Badge` "Read only" with a tooltip naming the needed role ("Ask an admin of
  hushlabs for write access").

### 3.1 Narrow islands (≤ 640px, phone)

- **Header**: title, health dot and `⋯`. Avatars move into `⋯`.
- **Tabs**: view tabs scroll horizontally.
- **Toolbar**: two rows. Row 1 is StateTab and New (icon-only `+`). Row 2 is
  Search (flex-1), Filter and Display.
- **List**: shows the status glyph, ID, title and assignee slot only.
- **Board**: one lane at a time, starting on the first lane with items. The
  lane header becomes a picker (name and count open a lane menu; `‹ 2 of 6 ›`
  steps), and `←/→` or a swipe changes the lane. A keyboard move follows the
  card into its new lane.
- **Roadmap**: renders as the List with a Start → Target date chip per row,
  since a timeline at 390px isn't usable.
- **Item panel**: fills the island.

## 4. Color: status, priority, options

GitHub's eight option colors map to `@theme` tokens **derived from each theme's
own status colors**. Custom palettes (catppuccin, solarized…) hard-code
`--color-success`/`danger`/`warning`/`pr-merged`. Relative color syntax inherits
their lightness and chroma, so every option sits at the same weight as the
theme's statuses. The four statuses alias directly. The three derived options
take **hue, lightness and chroma from per-palette variables**. Those are plain
numbers in `:root` and theme blocks, not `@theme` tokens, so Tailwind generates
no utilities for them.

```css
:root {
  /* Derived option geometry. Defaults are the nominal GitHub hues. Palettes
     override only what optionColors.test.ts needs (table below). */
  --option-h-blue: 250;   --option-l-blue: 0;   --option-c-blue: 1;
  --option-h-orange: 60;  --option-l-orange: 0; --option-c-orange: 1;
  --option-h-pink: 350;   --option-l-pink: 0;   --option-c-pink: 1;
}
@theme {
  /* GitHub project option colours, aliased or derived from the theme's status
     colours so no option outshouts a status in any palette. Derived hues stay
     within ±25° of their nominal hue, so an orange option always reads as
     orange. */
  --color-option-gray:   var(--color-fg-muted);
  --color-option-blue:   oklch(from var(--color-success) calc(l + var(--option-l-blue)) calc(c * var(--option-c-blue)) var(--option-h-blue));
  --color-option-green:  var(--color-success);
  --color-option-yellow: var(--color-warning);
  --color-option-orange: oklch(from var(--color-warning) calc(l + var(--option-l-orange)) calc(c * var(--option-c-orange)) var(--option-h-orange));
  --color-option-red:    var(--color-danger);
  --color-option-pink:   oklch(from var(--color-danger) calc(l + var(--option-l-pink)) calc(c * var(--option-c-pink)) var(--option-h-pink));
  --color-option-purple: var(--color-pr-merged);
}
```

**Rule, enforced by `optionColors.test.ts`** (logic in
`features/projects/lib/optionPalette.ts`). For every palette (the `tokens.css`
defaults, light and dark, and every `themes/*.css` block), each derived option
(blue, orange, pink) must be at least **0.08 OKLab ΔE** from:

- `--color-brand`
- every other option, including the aliased ones

Lightness counts as well as hue. Pairs of aliased options are exempt: they *are*
the theme's status colors, and matrix, moss and sagecream deliberately use their
success color as the brand.

**Computed overrides.** `proposeOverrides()` searched for the cheapest fix:
small hue moves, then lightness, then chroma. Its output is below. Palettes not
listed pass with the defaults, and every row passes the rule above.

| Palette | Overrides (h / l / c) |
|---|---|
| default light, stone | orange `60 / -0.06 / 1` |
| default dark, stone-dark | orange `60 / +0.06 / 1` |
| ember-light | orange `60 / +0.06`; pink `325 / 0` |
| ember, ember-soft | orange `45 / +0.02`; pink `350 / -0.08` |
| main-dark | blue `250 / -0.06`; orange `50 / 0` |
| main-light | blue `225 / 0`; orange `40 / 0` |
| catppuccin-light | orange `35 / -0.04` |
| catppuccin-dark | orange `60 / -0.08`; pink `330 / -0.04` |
| solarized-light | blue `250 / +0.06`; orange `45 / 0` |
| solarized-dark | blue `255 / 0`; orange `55 / 0` |
| dune | blue `250 / +0.04`; orange `55 / +0.04`; pink `345 / 0` |
| haze | blue `250 / +0.04`; orange `65 / +0.08`; pink `350 / +0.08` |
| lagoon | orange `55 / 0` |
| lagoon-light | orange `60 / +0.08`; pink `340 / 0` |
| matrix | pink `325 / -0.02` |
| moss | pink `335 / 0` |
| sagecream | orange `50 / 0`; pink `345 / -0.06` |

The test re-derives these from the CSS, so a palette edit that breaks one fails
CI with the theme, option and distance named.

**Status glyph** (`ProjectStatusIcon`: one 14px SVG in a 16px box, colored by
the option token; a circle drawn with `stroke-dasharray` so the fill tweens):

| Option | Glyph |
|---|---|
| No status | dashed ring, `--color-fg-faint` |
| Backlog / Triage / Icebox (by name) | dashed ring, option color |
| Todo / Ready / first open option | empty ring |
| In-between options | ring + pie = position among the in-progress options (¼, ½, ¾) |
| Done / Complete / Shipped / Closed / Merged | filled disc with a check |
| Canceled / Won't do / Duplicate | filled disc with an ×, `--color-fg-faint` |

Names decide the end states and option order decides the pie fraction. **Only
glyphs and dots are colored; text stays `text-foreground`/muted.**

**Priority glyph** (when a single-select is named `/priority|severity/i`): Linear
bars. The first option (Urgent/P0) is a filled square with `!` in
`--color-danger`. The next three options are 3/2/1 bars in
`text-muted-foreground`. No value shows `···` in fg-faint.

Other single-selects: dot (6px, option token) + name. Iteration `◷ Sprint 12`,
date `▦ Nov 21`, number `5`, text as is. In chips the glyphs are `size-3`
`--color-fg-faint` (option dots keep their color) and the text is
`text-caption text-muted-foreground tabular-nums`. An **overdue** target date
(before today, item not done) shows its text in `text-destructive`. That's
state, so color is allowed.

## 5. Layouts

### 5.1 List

```
▾ ◔ In progress  3 · 13 pts                                  [+]      ← GroupedList header
  ☐ ▮▮▮ ◔  ✓hushbox#41   Encrypt vault exports with age  security   ◷ Sprint 12  ▦ Nov 21   (o)(m)
  ☐ ▮▮  ◔   cli#15       Support HTTPS_PROXY in hush login           ◷ Sprint 12             (j)
  ☐ ··· ◌   Draft        Pricing page copy for Teams plan
```

- **Row**: one line, `h-10 rounded-lg pl-10 pr-4 flex items-center gap-3`,
  flat; `hover:bg-muted`, selected `bg-accent` (adjacent selected rows merge),
  `active:bg-accent`, `gap-1` between rows. It's denser than the two-line issue
  row on purpose: project lists run to hundreds of items, and Linear's
  single-line row is the reference. Hover, selection and focus treatments are
  the same as Issues, so it reads as the same app.
- **Fixed slots, left to right**, so every column scans straight down:
  1. Checkbox gutter (`BulkRowCheckbox` behavior, `left-3`).
  2. **Priority** slot, `w-4`, only when a priority field is visible in the
     view. It's reserved even when empty (`···`).
  3. **Status** glyph `w-4`: a button at `z-20` that opens the Status picker.
  4. **ID cell**, `w-[var(--id-w)]` measured from the widest visible ID (max
     160px): a `w-3` state slot (12px closed/merged icon, empty when open), then
     `font-mono text-caption text-muted-foreground`. `repo#n` drops the owner
     when it matches the project owner. A draft shows `Draft` in sans, same
     color, and a pending row shows a 12px spinner here (§11).
  5. **Title** `text-body font-[475] truncate` is the stretched link. Up to two
     `LabelPill size="xs"` follow inline, then `+N`. A closed item's title goes
     `text-muted-foreground` (no strikethrough).
  6. **Packed chips** (flex, right-aligned, `gap-1`): other single-selects,
     iteration, dates, numbers, sub-issue progress `◔ 2/5`, linked PR. Only set
     values render; nothing appears on hover.
  7. **Assignee** slot `w-14 justify-end`: up to 3 stacked 20px avatars.
- **Keyboard**: roving tabindex gives one Tab stop for the list. Inside it,
  `j/k` move between rows and chips are `tabindex=-1`, reached through
  shortcuts (§12) or the context menu. Each row's accessible name reads
  "hushbox#41, Encrypt vault exports with age, In progress, P1, Sprint 12,
  due Nov 21, assigned octo and mira".
- **Context menu** (right-click, or `⇧F10` / the ContextMenu key on the focused
  row, `ContextMenu`):
  Status ▸, Priority ▸, Iteration ▸, Assign ▸, Labels ▸, separator, Open, Open
  in new tab, Copy link, Move to top / bottom, separator, Convert to issue
  (drafts), Archive, Remove from project.
- **Grouping** (`GroupedList`, generalized §10): sticky headers. The header
  shows the group's glyph or avatar, then the label, the count, and the **sum**
  of the number field chosen in Display › Sum (e.g. `13 pts`), all
  `text-caption tabular-nums text-muted-foreground`. `t` toggles the hovered or
  focused group and `Alt+T` toggles all (the existing bindings). `[+]` sits in
  the header's own trailing action slot (a sibling of the toggle button, shown
  on hover or focus, with its space always reserved). It opens the composer at
  the top of the group, preset to the group's value. Empty groups are hidden
  unless Display › Show empty groups is on. "No …" groups sort first.
- **Iteration grouping** labels groups `Current · Sprint 12 · Nov 10–23`,
  `Next · Sprint 13`, `Previous`, then later iterations by date (scenario 4).
- **Manual order** is the default. Drag rows (§5.2 has the drag spec; List uses
  the same overlay, slot and reflow). Dropping into another group sets its
  value. `⌥↑/⌥↓` reorders the focused row. Other sorts turn dragging off.
- **Virtualized** past 60 rows (`@tanstack/react-virtual`, headers and rows in
  one flattened list at fixed 40px/44px sizes, overscan 8). The `rangeExtractor`
  always keeps the focused and dragged rows mounted.
- **Restricted item**: `Lock` 12px in the status slot and "Restricted item" in
  muted text. No link, not selectable, not draggable. Visible project fields
  still render.

### 5.2 Board

```
 ◌ No status  1           [+][⋯]   ◯ Todo  4 · 8 pts      [+][⋯]   ◔ In progress  3        [+][⋯]
 ┌───────────────────────────┐     ┌───────────────────────────┐
 │ hushbox#41            (o) │     │ Draft                     │
 │ Encrypt vault exports     │     │ Write migration guide for │
 │ with age                  │     │ v2 vaults                 │
 │ ▮▮▮  ◷ Sprint 12  ▦ Nov 21│     │ ▮▮   ◔ 0/3                │
 └───────────────────────────┘     └───────────────────────────┘
```

- **Lane**: `w-72 shrink-0 rounded-lg bg-muted/60 p-1.5 flex flex-col gap-1.5`,
  `gap-3` between lanes, on a horizontally scrolling canvas. That's the same
  step as group headers, with no border. Its card list scrolls vertically on its
  own and virtualizes past 40 cards.
- **Lane header**: `h-10 px-1.5 flex items-center gap-2 text-ui font-medium`,
  the same height as a `GroupedList` header. It shows the glyph, name, count
  and sum (`text-caption tabular-nums text-muted-foreground`), then a fixed
  trailing slot with `[+]` (composer at the top of the lane) and `[⋯]` (Collapse
  lane, Hide lane — both saved on this device). The slot reveals on hover or
  focus, in 120ms. Collapsed lane: a `w-10` strip with the glyph, count, and
  name in `writing-mode: vertical-rl`.
- **Card**: `rounded-lg bg-background p-3 flex flex-col gap-1.5 ring-1
  ring-(--color-island-edge)`. Hover `ring-(--color-island-edge-focus)`,
  selected `bg-accent ring-transparent`, pressed `active:bg-accent`, and the
  standard focus-visible ring. No shadow at rest.
  - Line 1: ID (`font-mono text-caption text-muted-foreground`, with the `w-3`
    state slot) … assignee avatars (20px) at the right.
  - Line 2: title `text-ui font-medium text-foreground line-clamp-2`.
  - Line 3 (only when values exist): priority glyph first, then the packed chips
    as in the List. Labels show as dots only (max 4, names in the tooltip).
- **Lanes** come from the grouping field (Status by default; any single-select
  or iteration). Display › Sub-group adds **swimlanes**: bands across all lanes,
  each with a sticky header that matches `GroupedList`.
- **Selection**: the same as List, with the checkbox overlay at `left-2 top-2`
  shown on hover, focus and in selection mode.
- **Keyboard**: `↑/↓` moves within a lane, `←/→` between lanes (`h/l` are
  avoided because `l` means Labels in the app). `⇧←/⇧→` moves the card to the
  previous or next lane, `⌥↑/⌥↓` reorders it, and `m` opens Move to… (lane
  picker). There's no Space-pickup mode: `Space` is peek everywhere.
- **Restricted cards**: muted, with `Lock` and "Restricted item". Not draggable.
- **Drag (pointer and touch)**: full spec in §11. In short: the card lifts into
  an overlay, neighbours part to open a slot, and lanes that can't accept the
  card are visibly unavailable *while hovering*, before the drop.

### 5.3 Roadmap

```
                 │ ▕ Sprint 12 ▏          ▕ Sprint 13 ▏          Dec
                 │ 10 11 12 13 14 ┃15 16 17 18 19 20 21  ◆
 ────────────────┼────────────────┃────────────────────────
 ◔ Encrypt vault…│    ▕████ Encrypt vault exports ████▏
 ◯ Write migrat… │                ┃   ┊┄┄┄┄┄┄┄┄┄┄┄┊   (hover ghost)
```

- **Frozen column** `w-64 sticky left-0 z-30 bg-background`. Rows are `h-10`
  (the List row height): glyph, then the title `text-body font-[475] truncate`
  (the List's title type). The ID goes in the row tooltip, so the title gets the
  width. Grouping works as in the List.
- **Header** (sticky top, two `h-7` rows):
  - **Top row**: months (`text-caption font-medium`). Iteration names sit in
    `bg-muted/60 rounded-md` bands spanning their dates.
  - **Collision rule**: when an iteration field is shown, bands own the top row,
    and the month name moves to the month's first-day tick in the bottom row
    (`font-medium text-foreground`, so it reads as a label, not a day
    number), and labels never overlap.
  - **Bottom row**: days or weeks in `text-caption tabular-nums
    text-muted-foreground`.
  - **Milestones**: 8px diamonds in `--color-fg-faint` on the bottom row, with
    the name and due date in a tooltip.
- **Grid**: iteration boundaries and month starts are 1px lines in
  `bg-(--color-island-edge)` (one hairline token everywhere). No weekend or band
  fills, so the tints never stack.
- **Today**: a 1px `bg-primary` line, plus a chip on the header
  (`bg-primary text-primary-foreground rounded-sm px-1 text-micro`).
- **Bar**: `h-6 rounded-md`, filled `color-mix(in oklab, var(--opt) 18%,
  var(--color-bg))` with a `ring-1 ring-inset` of `color-mix(in oklab,
  var(--opt) 40%, var(--color-border))`. `--opt` is the item's status option
  token (gray if none).
  - **Title**: `text-caption text-foreground` inside the bar when it fits,
    otherwise just past the end in muted text.
  - **Hover**: ring at 60%, plus 6px handles at each end with a 10px hit area
    and `cursor-ew-resize`. They reveal in 120ms.
- **Focus model** (one meaning per key):
  - **On a row**: `↑/↓` moves between rows. `↵` opens the item panel, as in the
    List. `→` enters the row's bar; on an unscheduled row, `→` opens the date
    popover instead.
  - **On a bar**: `←/→` shifts the dates a day (`⇧` a week), `⌥←/⌥→` resizes the
    end, `↵` opens the date popover (`Calendar`, range, two months), and `Esc`
    returns focus to the row.
- **Unscheduled rows**: after 150ms of hover intent, a dashed ghost bar
  (`border border-dashed border-foreground/20`, one week or the iteration's
  length) tracks the cursor's day. Click schedules it there; drag sets the
  length.
- **Zoom**: Week · Month · Quarter (`ToggleGroup` in Display; `-`/`=`;
  `ctrl`+wheel/pinch anchored at the cursor). Wheel and pinch deltas accumulate
  and step one level per ±50px, with a 150ms cooldown, so continuous input never
  re-renders the canvas per event. The date under the anchor stays put.
- **Today**: `⇧T` and a `Today` ghost button in the toolbar.
- **Date source**: Display › Dates chooses two date fields or an iteration
  field.

### 5.4 Overview

The first view tab, for reading and reporting.

```
Container py-6 · ≥1024px: main (max-w-[72ch]) + rail (w-72, same surface); stacked below
main
  ├── README (GithubMarkdown; Edit → ComposeBox in place; empty → "Add a README" link-button)
  ├── Progress
  │    one h-2 rounded-full segmented bar by Status option (gap-0.5), legend below:
  │    glyph · name · count · % (text-caption tabular-nums); per-iteration rows for the
  │    current and next iteration: name, dates, done/total, points
  └── Updates (§5.5)
rail (w-72, page surface; sections = the generalized sidebar section of §6.2, the same as the issue sidebar)
  ├── Details: Health · Start · Target · Visibility (property rows §6.2)
  ├── Repositories: RepoMark + name, Link repository…
  ├── Members: avatars + role
  └── Fields: n fields · Manage… → Settings
```

There's no burn-up chart. GitHub doesn't expose history, and rebuilding it
costs hundreds of timeline requests. Progress comes from the items already
loaded.

### 5.5 Updates

A composer that sits as one row ("Write a project update…") until focused.
Focused, it shows:

- Health: a `ToggleGroup` with a dot + label per health.
- Start and Target: date chips with a `Calendar` popover.
- The body in `ComposeBox`.
- `Post update` (default sm, `⌘↵`).

The feed is a list of `CommentCard`s whose header shows the health pill and the
dates. Edit and delete use `updateProjectV2StatusUpdate` and
`deleteProjectV2StatusUpdate`.

### 5.6 Composer

The same component at the top of a List group, the top of a Board lane, and in
an empty canvas.

```
◯  Title for a new item…                                  [Draft ⌄]   ↵ · ⇧↵ open
```

- A row-shaped `Input`: `h-10`, row padding, the group glyph leading, title
  type `text-body font-[475]`. The typed text is already in its final type, so
  it doesn't change size when it becomes a row. The input is borderless and
  sits on `bg-muted` (the hover surface: a row being written).
- `[Draft ⌄]` (`Button ghost xs` + `SidebarPicker`, grouped): **Draft**, then
  **Issue in** linked repos, then all repos. It remembers the last choice per
  project. A project with exactly one linked repo defaults to Issue in that repo.
- ↵ creates and **stays open**, cleared. `⇧↵` creates and opens the panel. Esc
  closes and returns focus to where `c` was pressed.
- `#…` or a pasted GitHub URL switches it to **add existing**: a `Command`
  list (state icon, mono ID, title). ↵ adds the item (`addProjectV2ItemById`).
- The new row appears **below the composer** with its group value already set.
  While pending it shows a 12px spinner in the ID slot (§11).
- **Writes, in order**, so the row stays where it was made:
  1. Create: `addProjectV2DraftIssue`, or a REST issue create followed by
     `addProjectV2ItemById`.
  2. Field values for the group/lane (`updateProjectV2ItemFieldValue`; several
     run in parallel).
  3. In manual order only, `updateProjectV2ItemPosition` with `afterId` = the
     item displayed above it, or none for the top. GitHub appends new items to
     the end otherwise.
- **Non-manual sort**: the row is created at the composer and, once GitHub
  confirms it, FLIPs to its sorted position (200ms). If that position is
  off-screen, it leaves with the departure-hold exit and a "Moved to … · Show"
  notice. The composer's caption says "Sorted by Updated: new items move to
  their place".
- **Partial failure** keeps progress and never duplicates:
  - Issue created but the project add failed: `Retry adding to project`, reusing
    the created issue's node id (scenario 6).
  - Added but a field write failed: `Retry setting Status`.
  - Position write failed: the row shows where GitHub put it, with a notice and
    Retry.

  Each is an inline ghost button on the row. The typed title is never lost.

## 6. Item panel

### 6.1 Frame and placement

- **Docked** when the island is ≥ 1100px wide: the panel takes
  `w-[min(720px,50%)]` on the right and the canvas **shrinks beside it**, so
  nothing being edited is hidden.
  - **Hysteresis**: the panel docks at ≥ 1100px and undocks below 1060px, so
    dragging an island gap across the line doesn't flap.
  - **Reflow is pure CSS**: the canvas is a `@container`. List chips drop with
    container queries (packed chips go first, before the title truncates below
    40ch), and Board lanes keep their width and scroll. There's no JS
    measurement, so toggling peek causes no measure storm.
  - **In the same layout effect** as the width change: the origin row, card or
    bar scrolls into view (`nearest`), and the Roadmap keeps its left-edge date
    fixed.
- **Overlay** when the island is narrower: `absolute inset-y-0 right-0 z-30
  w-[min(720px,88%)]`. At ≤ 640px it fills the island. It never extends past the
  island.
- **Surface**: the panel is a pane of the same sheet: `bg-background`, a left
  hairline in `--color-island-edge`, no shadow.
- **Stacking**:
  - The canvas is `isolate`, so its own `z-30` layers (sticky group headers,
    the Roadmap's frozen column) stay inside it, and the overlay panel, a later
    sibling at `z-30`, sits above all of them.
  - The floating bulk bar (`z-40`) stays above the panel. `FloatingActionBar`
    gains an optional `anchorRef` that centres it on the canvas element instead
    of the viewport (§10).
- **Semantics**: the panel is a non-modal `region` labelled "hushbox#41 Encrypt
  vault exports with age", with no focus trap.
  - `↵` from the canvas opens it and focuses the title heading (`tabindex=-1`).
  - `Space` (peek) opens it and keeps focus on the row.
  - `j/k` moves to the next item (only `j/k`: arrow keys keep scrolling the
    panel's long content). The row selection follows and is scrolled into view
    (`nearest`), and a polite live region says "3 of 14, Encrypt vault exports
    with age".
  - Esc or `×` closes, and focus returns to the origin row or card.
- **Header**: `h-10 px-3 flex items-center gap-1` (chrome, no `py`). It holds
  `RepoMark`, the mono ID (links to the repo item page; `↗` on hover), and `‹ ›`
  (`Button ghost icon-sm`, tooltips `K`/`J`). On the right: Open full page (opens
  the issue/PR page in this tab), `⋯` (Copy link, Copy ID, Open in GitHub, Move
  to top/bottom, Archive, Remove from project), and `×`.
- **Body**: two columns at ≥ 600px panel width (main `flex-1 px-6 py-5`, rail
  `w-64 py-5 pr-4`). Narrower, it stacks with the rail first.

### 6.2 Property rows

The rail reuses the issue sidebar's structure: sections in a `Card`, each with
the shared `SectionHeader`. Both are generalized in
§10 to meet `DESIGN.md`:

- `Card` gains a `variant="surface"`: a pure surface step (`bg-muted/60
  rounded-lg p-3`) with no border and no shadow. Today every `Card` variant
  inherits `border shadow-sm` from the base class, which DESIGN.md bans in flow.
  Comments and profile cards keep `muted`, unchanged.
- `SectionHeader` loses its banned `text-xs`. The title becomes `text-caption
  font-medium text-muted-foreground` in sentence case with a `size-3` icon, so
  it sits below the `text-ui` values in the hierarchy. Its empty text becomes
  `text-ui text-muted-foreground`.

The issue sidebar picks up the same fix, so the two stay identical. User
content keeps its own casing.

| Section (header) | Rows |
|---|---|
| `⊞ Hushbox` (project name) | Status, Priority, Iteration, Estimate, Start, Target, and every other visible project field |
| `◉ Issue` / `⑂ Pull request` | Assignees, Labels, Milestone, Repository, Type |
| `⊞ Projects` | each membership with its Status (picker); Add to project… |

Row: `grid grid-cols-[88px_1fr] items-center min-h-8`.

- **Label**: `text-ui text-muted-foreground`.
- **Value**: `Button variant="ghost" size="sm"` with `className="text-ui
  text-foreground justify-start px-2 -mx-2 w-full"`. It shows the glyph or dot
  plus the value.
- **Empty value**: "Set status" in `text-muted-foreground`, with its glyph in
  fg-faint.
- **Read-only value**: plain text with a 12px `Lock` and a tooltip naming the
  missing permission ("Needs write access to octo/hushbox").

| Field | Editor |
|---|---|
| Status, single-selects, iteration | `SidebarPicker` single (`closeOnSelect`, glyph/dot icons, quick keys `1–9`) |
| Assignees, labels | `SidebarPicker` multi, the same wiring as `IssueSidebar` |
| Milestone | `SidebarPicker` single |
| Date | `Popover` + `Calendar` (Today and Clear in the footer) |
| Number, text | inline `Input h-7` in place of the button (↵/blur saves, Esc reverts) |

The section split shows which edits stay in this project and which change the
shared issue (scenario 2).

### 6.3 Main column

- **Title**: overlay or full-island mode uses `text-heading font-[475]
  tracking-tight`. Docked mode, beside the page's own `text-heading`, uses
  `text-title font-[475]` so the two don't compete. Click to edit in place (an
  autosizing `Textarea` with identical metrics); ↵ saves, Esc reverts.
- **Description**: rendered with `GithubMarkdown`. A pencil (`Button ghost
  icon-xs`, in a reserved slot, revealed on hover/focus) swaps in a `ComposeBox`
  of the same width.
- **Sub-issues**: header `Sub-issues 2/5` + an `h-1 rounded-full bg-muted` bar
  with a `--color-success` fill. Then compact `h-8` rows: the glyph shows the
  child's Status in this project if it's a member, else its issue state icon,
  followed by the mono ID, title, and assignee. `[+]` opens an inline composer
  (`#` picks an existing issue; `addSubIssue`). Rows can be reordered
  (`reprioritizeSubIssue`).
- **Relationships**: Blocked by / Blocking chips (state icon + mono ID +
  title), with `+` (`addBlockedBy`) and `×` (`removeBlockedBy`) on each.
- **Linked pull requests**: `PrStateIcon`, mono ID, title, state.
- **Activity**: the existing issue timeline and `CommentCard`s, then
  `ComposeBox` ("Leave a comment", `⌘↵`) with Close issue / Reopen beside it,
  as on the issue page.
- **Draft**: the sub-issue and activity blocks are replaced by one row:
  `Convert to issue ⌄` (default sm + repo picker →
  `convertProjectV2DraftIssueItemToIssue`). Membership and field values
  survive conversion (scenario 1).
- **Restricted item**: an empty state ("You don't have access to this item")
  with a `Lock` icon. The project fields stay visible, read-only.

### 6.4 Loading

The frame and the cached row data (title, fields) render at once. The
description, sub-issues and activity show `SkeletonGroup`s with their final
geometry, then mount in a transition after the panel's enter animation (§11).
Skeletons are replaced in place without a fade, here and when `j/k` reaches an
item that wasn't prefetched.

### 6.5 Issue / PR sidebar card

A `Card variant="surface"` + `SectionHeader` "Projects" (replacing today's
`<details>`). Each membership row: `SquareKanban` 14px, project title
(`text-ui`, link to the item in that project), and the Status as a glyph +
label ghost button (picker). The header's picker adds the issue to a project
(`addProjectV2ItemById`).

## 7. Selection and bulk edits

`SelectionRoot` + `BulkRowCheckbox` + `FloatingActionBar` + `BarAction`, keyed
by `ProjectV2Item.databaseId`. `x`, `⇧x`, `⌘A` and `Esc` work as on Issues, in
List and Board.

- **Bar actions**: Status, Priority, Iteration, Assignees, Labels, Move to top,
  Archive, Remove.
- **Mixed values**: project fields use `SidebarPicker` with `mixedIds`.
- **Labels and assignees across repos**: the picker shows the union of the
  selected items' repos' labels and people, each tagged with its repo when names
  collide. Applying writes per repo. Items whose repo doesn't have the value are
  skipped and named in the result notice ("Applied to 5 · skipped 2 in
  hushbox-cli · Undo"). Drafts take only assignees.

## 8. Settings

`⋯ › Settings…` (`⌘,`) opens a shadcn `Dialog` (`max-w-3xl
h-[min(680px,85vh)]`), structured like the app Settings dialog. It has a left
nav (`w-44`, sidebar-row recipe: `h-7 rounded-md px-2 text-ui`, current
`bg-accent`) and a scrolling pane of `Field` rows.

| Section | Contents (all written in Githut) |
|---|---|
| General | Title, Short description, README (`ComposeBox`), Visibility (`Switch`, confirm), Template (`Switch`), Close / Reopen |
| Fields | One row per field: type icon, name (inline rename), type, `⋯` (Rename, Delete + confirm). `+ New field` takes a name and type. Single-select options are reorderable rows with a swatch picker (the 8 option tokens), a name and a description (`updateProjectV2Field singleSelectOptions`). |
| Iterations | Start date, duration, and the iteration list (title, dates, add, remove, and breaks) via `updateProjectV2Field iterationConfiguration` |
| Repositories | Linked repos with `RepoMark`. Link uses a picker; Unlink asks to confirm. |
| Access | Collaborators and teams with role pickers (Read / Write / Admin) and Add people (`updateProjectV2Collaborators`) |
| Workflows | Name, enabled state and Delete. Rule editing has no API, so each row has `Edit on GitHub ↗`. |
| Danger zone | Delete project: an `AlertDialog` where you type the title to confirm |

Saves are per field and optimistic. After GitHub confirms, a quiet `Check` fades
in for 120ms beside the field, holds 1.2s, then fades out over 120ms. For
read-only roles every control is disabled, and a top notice names the role
needed.

## 9. States

- **Loading**: skeletons that copy each layout's geometry (List rows; Board
  lanes with 3/2/4 cards; Roadmap rows with bars) with `skeleton-fade`. The
  header renders at once from the directory cache.
- **Streaming**: the first 100 items render on arrival. The toolbar's trailing
  caption reads `Loading 300 of 1,204` (`tabular-nums`, 12px spinner). Rows
  arriving above the viewport never push content: scroll is anchored to the
  first visible row's key (§11).
- **Refresh**: cached content shows immediately and refreshes silently, like
  the issue lists.
- **Empty view**: the empty-state pattern ("No items in this view") with the
  composer open. If filters are active, "No items match" + `Clear filters`
  (link button).
- **Errors**: when a load fails with nothing cached, the empty-state pattern +
  Retry. A missing `project` scope shows "Githut needs permission to read your
  projects" + `Authorize` (default), which re-runs OAuth with the scope.
- **Offline**: the existing connectivity tooltip (`useCanMutate`). Read-only
  roles get their own wording (§3).
- **Rate limit**: the existing notice. Edits queue Retry instead of failing
  silently.

## 10. Reuse map

| Need | Component | Generalization (in place; Issues/PRs keep working) |
|---|---|---|
| Sub-tabs | `PrSubTabs` | Extract `components/ui/SubTabs` (items: `{key,to,label,icon,count,dot,menu}`). `PrSubTabs` becomes a thin wrapper over it. |
| State tabs | `StateTab` | Take `icon`, `label`, `activeTone` props. `PrStateTab` folds into it. |
| Toolbar | Issue list toolbar classes | Same classes. Extract `ListToolbar` only when a third copy appears. |
| Filters | `ui/filter-bar` | None. Field defs are data, including an "Unsupported query" pill for GitHub filter tokens the pills can't show. Round trip: `parseFilter(string) → ActiveFilter[] + raw[]`, `formatFilter(...) → string`. |
| Display menu | `ListDisplayMenu` | Take `groupingOptions`, a `sum` option, and `children` for the Properties / Layout / Zoom / Dates sections. |
| Grouped list | `GroupedList` + `listGrouping` | Make the group type generic (`ListGroup<T, K extends string>`). Add a `renderHeaderLead` slot for the glyph or avatar and a `headerAction` slot rendered as a sibling of the toggle button. Add a `virtualize` mode (one flattened list). |
| List keys | `useListNavigation` | Take an optional controller `{count, index, setIndex, scrollToIndex}` for virtual lists. With no controller it keeps today's DOM path. |
| Stable order | `useStableList` / `holdGroupItems` | Add `commit(key)` (your edits update the held snapshot at once), `pin(key)` for the departure hold, a held-elsewhere exclusion so no key renders twice, and release (on pointerleave only, never on a timer) with FLIP for visible movers (§11). The issue lists get the duplicate fix too. |
| Selection, bulk bar | `SelectionRoot`, `BulkRowCheckbox`, `FloatingActionBar`, `BarAction` | Numeric `databaseId` keys need no change. `FloatingActionBar` gains an optional `anchorRef` that centres it on an element (the canvas) instead of the viewport. The project bar composes `BarAction`s; `BulkActionBar` stays the issues/PRs composition. |
| Sidebar cards | `Card` | Add `variant="surface"` (`bg-muted/60 rounded-lg`) and move the base `border shadow-sm` into the variants that keep it, so `surface` has neither. The issue sidebar switches to `surface`. Comment and profile cards (`muted`) render exactly as before. |
| Pickers | `SidebarPicker` | Add `quickKeys` (`1–9` selects the nth item) and `groups` (headed sections, e.g. Draft / Linked repos / All repos). |
| Section headers | `IssueSidebar`'s `SectionHeader` | Move it to `components/ui/SectionHeader` and use it from both, fixing its banned `text-xs`. The title becomes `text-caption font-medium text-muted-foreground`; the empty text becomes `text-ui text-muted-foreground`. |
| Health pill | `StatusPill` | Add `health-*` variants. |
| Labels, avatars, comments, compose, markdown, state icons | `LabelPill` (add a `dot` size), `Avatar`, `CommentCard`, `ComposeBox`, `GithubMarkdown`, `PrStateIcon`, issue state icon (export it from `IssueRow`) | As noted |
| Overlays and inputs | `Dialog`, `AlertDialog`, `DropdownMenu`, `ContextMenu`, `Popover`, `Command`, `Tooltip`, `ToggleGroup`, `Switch`, `Field`, `Input`, `Textarea`, `Badge`, `Skeleton`, `Kbd` | None. **Calendar** is the only new primitive (shadcn CLI). |
| Notices, keys | bar notice, `sonner`, `useKeybindings`, `KeyboardHelp` | Add a "Projects" scope to `KeyboardHelp`. |

Components with no app-wide counterpart, in `features/projects/components/`:
`ProjectStatusIcon`, `PriorityIcon`, `PropertyChip`, `ItemRow`, `BoardLane`,
`BoardCard`, `RoadmapCanvas`, `ItemPanel`, `ItemComposer`, `ProjectHeader`,
`ProjectSettingsDialog`. None of them restyles a primitive.

## 11. Motion

**Vocabulary.** One curve: `EASE = cubic-bezier(0.16, 1, 0.3, 1)`, the constant
in `BulkActionBar`, moved to `lib/motion.ts` and shared. Three durations:

- **120ms**: color, opacity, value swaps, reveals.
- **160ms**: enter, exit, reflow.
- **200ms**: cross-group and cross-lane moves, drag return.

Translation is never more than 8px for enter or exit. Nothing animates height
or width. Everything is transform and opacity.

**Interruption.** A new animation always starts from the element's
*current* on-screen state (WAAPI: read the computed transform, cancel, then
animate from it; framer: interrupt the animation). Nothing snaps to an end
state.

**Implementation rules.**

- FLIP is done by hand with `element.animate()` (transform only) on the
  **mounted, visible** rows. The "before" position comes from each row's
  virtual `start` offset, so there are no layout reads in a loop. No framer
  `layout` on virtualized rows.
- **Your edits**: `useStableList.commit(key)` rewrites the held snapshot when
  *you* edit, so your row responds right away (subject to the departure hold
  below).
- **Background updates** (teammates, refresh) are held while the pointer is
  over the list, and *always* during a drag.
  - **During the hold**: values update in place (glyph, chips). A row whose
    group changed stays in its old position, and its key is **left out of the
    new group's appended rows while it's held elsewhere**. Fixing
    `holdGroupItems` this way means a key can never appear twice.
  - **On release**, which happens **only on a real pointerleave** (no timer,
    as on the issue lists today, so content never moves under a resting
    pointer): rows outside the viewport move instantly. Visible rows that
    changed group FLIP to their new place in 200ms, the same motion as your own
    edits.
- **Departure hold.** One rule covers both ways your own edit can send the
  focused row away: to a group that is off-screen, or out of the view's filter.
  - The row **stays in its place** while focus, selection or the panel is on it.
    Its title turns `text-muted-foreground`, its glyphs go to `opacity-60`, and
    a full-contrast `text-caption` tag shows in the chip area: "Moved to Done"
    or "Not in view". The row itself is never dimmed, so text keeps AA contrast.
  - It is pinned through background refreshes by `commit(key)`.
  - When focus, selection and the panel leave it: fade 120ms, close-up 160ms,
    and a notice ("Moved to Done · Show" / "Moved out of this view · Undo").
    When it's released by `j/k`, the `nearest` scroll for the newly focused row
    runs after the close-up's final layout, so that row is never left partly
    clipped.
  - **Board**: the same hold covers a card that leaves the filter and a card
    sent to a lane that's scrolled out of view. Its notice's **Show** scrolls the canvas horizontally to the card
    and focuses it.
  - So a second shortcut (`s` then `p`) always lands on the same item
    (scenario 5).
  - An edit that changes the group *and* filters the row out uses the departure
    hold only, with no FLIP first.
  - **Bulk**: a bulk edit holds every affected row. They leave together when
    the selection clears: one fade, one close-up, one notice ("12 moved out of
    this view · Undo").
  - An edit that moves the row to a **visible** group isn't held: it FLIPs
    there (200ms), and focus moves with it.
- **Scroll anchoring**:
  - Before paint (`useLayoutEffect`), `scrollTop` is corrected so the first
    visible row's key keeps its offset when rows are inserted or removed above
    it (streaming, background releases).
  - If the anchor row itself was removed, the next surviving key becomes the
    anchor.
  - FLIP "before" positions are in viewport coordinates (virtual start −
    `scrollTop`) and are read *after* the anchor correction, so the two never
    add up.
  - If anchoring ever has to run during a drag (it shouldn't, since background
    updates are held), it calls dnd-kit's `measureDroppableContainers()` in the
    same frame, so the slot and overlay stay together.

| Interaction | Motion |
|---|---|
| Hover, selection, focus, pressed | `transition-colors` 120ms. `active:bg-accent`. No scale anywhere. |
| Reveals (row checkbox, lane `[+][⋯]`, pencil, roadmap handles) | opacity 120ms in a reserved slot |
| Tooltips | 500ms for the first, instant between neighbours (DESIGN.md) |
| Property value change | new value cross-fades in 120ms in a fixed-height slot. The status glyph's pie tweens `stroke-dashoffset` 120ms. |
| Your edit moves a row to another visible group | FLIP 200ms from the old position to the new. Group counts update in place. Focus stays on the row, which is scrolled `nearest` after the move commits. |
| Your edit moves a row to an off-screen group, or out of the filter | departure hold (above), then fade 120ms + close-up 160ms (translateY on the rows below) + notice. "Show" scrolls to the row's new place and focuses it. |
| Composer creates | the composer stays fixed. The new row enters directly below it with opacity and y 4px→0 over 160ms; the rows below reflow 160ms; bursts restart from their current positions. The pending spinner in the ID slot cross-fades to the ID in 120ms on confirm. |
| Archive / remove | fade 120ms + close-up 160ms. Undo re-inserts with the composer enter motion. |
| Group / lane collapse | instant. Only the chevron rotates (120ms). |
| **Pointer pickup** (List and Board) | 4px activation (touch: 200ms delay, 5px tolerance). The `DragOverlay` takes the origin's exact width and the pointer's grab offset, then scales 1→1.02 and gains `shadow-lg` + `ring-1 ring-foreground/10` over 120ms. The origin becomes a slot of the same height in `bg-foreground/[0.04]`. `body` cursor is `grabbing`. |
| Reflow | dnd-kit sortable transforms 160ms on EASE. Collision is `pointerWithin`, then `closestCorners`. A card switches lanes only after the pointer passes 50% of the target card (hysteresis). An empty lane has no card to measure, so it accepts on `pointerWithin` alone. |
| Valid target lane | tints to `bg-accent/60` in 120ms. Hovering a collapsed group or lane for 500ms expands it. |
| Invalid target lane | the droppable is disabled: no tint, `cursor-not-allowed`, and its header shows a `Lock` with the reason in a tooltip while you hover |
| Auto-scroll | inside the 48px edge zone, speed ramps 0→12px per frame. Applies to the canvas (both axes) and each lane's own scroller. |
| Drop | the overlay settles into the slot in 160ms (dnd-kit `dropAnimation` with EASE). Focus moves to the dropped card, and its ring marks where it landed. |
| Cancel (Esc, or drop outside) | overlay returns to the origin over 200ms on EASE; tint clears; live region: "Move cancelled" |
| Server rejects the move | the card FLIPs back to its old place over 200ms; notice with Retry. If that place is off-screen, the card fades out where it is (120ms) and the notice reads "Reverted · Show". When several moves are queued, only the rejected one reverts; the rest stay, in order. Undo replays a move in reverse with the same FLIP. |
| Keyboard moves (`⇧←/→`, `⌥↑/↓`, `m`) | no overlay. The card itself FLIPs 200ms (lanes) or 160ms (reorder). Live region: "Moved to In progress, 2 of 4". |
| Roadmap drag/resize | The grab offset is anchored to the day under the pointer at pickup. Week and Month zoom: the bar snaps live to the **nearest** day boundary, switching when the pointer crosses 50% of a column, with no tween, and the tooltip text updates in the same frame. Quarter: follows 1:1 and settles to the nearest day in 120ms on release. A dashed ghost marks the original position while dragging, and a tooltip shows "Nov 10 → Nov 21 · 9 days". Resizing stops at 1 day. Esc returns the bar over 160ms. Edge auto-scroll as above. |
| Roadmap hover ghost | appears after 150ms of hover intent, fades in 120ms, follows the cursor's day with no tween |
| Roadmap zoom | no cross-fade. The canvas re-renders and `scrollLeft` is corrected in a layout effect before paint, keeping the anchor date fixed. |
| Today | instant scroll |
| Item panel open (overlay mode) | opacity + x 8px→0, 160ms. `will-change: transform` only while animating. Only the frame and cached data mount during the animation; the description, sub-issues and activity mount in `startTransition` after `onAnimationComplete`. |
| Item panel close (overlay mode) | 120ms opacity + x 0→8px. Focus returns to the origin when the close *starts*. The exiting panel is `inert` and `pointer-events-none`. |
| Panel mode switch (docked ↔ overlay while open) | instant, no fade; the panel keeps its scroll position and focus |
| Docked panel open/close | the canvas width changes **instantly** (no width tween). The panel frame and its hairline land in place in the same frame (no slide, so the hairline never pulls away from the canvas edge), and only the panel's *content* fades in, 120ms. Close removes the frame instantly and focus returns to the origin. |
| Panel `j/k` | content swaps **instantly**, with the header in the same frame and the scroll reset to top. Content that wasn't prefetched shows its skeleton, which is replaced in place without a fade. Holding the key never shows half-faded content. |
| Popovers, menus, dialogs | Radix + `tw-animate-css` |
| Bar notice, floating bar | existing `FloatingActionBar` presence |
| View tab switch | instant |
| Optimistic value failure | the value cross-fades back in 120ms; notice with Retry |
| Skeleton → content | replaced in place (same geometry), no fade |
| Settings quiet check | fade in 120ms, hold 1.2s, fade out 120ms |

**Reduced motion** (`useReducedMotion` / `motion-reduce:`): no translate or
scale. FLIPs become instant. The panel and rows use opacity-only 120ms fades.
dnd-kit runs with `transition: null` and `dropAnimation: null`. The
pointer-following overlay counts as direct manipulation and is exempt; it
doesn't scale.

**Prefetch.** Row and card hover prefetches the item body, comments and
sub-issues after 100ms of intent, never while scrolling (an `isScrolling` flag
from the virtualizer).

## 12. Keyboard

Keys follow the app's existing conventions (lowercase, `g` chords, the list
scope). New keys are scoped to the project page and yield to inputs and
pickers.

| Key | Action |
|---|---|
| `j/k`, `↑/↓` | Move focus (List rows, Roadmap rows, cards within a lane) |
| `←/→` | Board: move between lanes · Roadmap: `→` enters the bar (or opens the date popover when unscheduled); on a bar `←/→` shift dates (`⇧` a week) and `Esc` returns to the row |
| `↵` | Open the item panel (focus moves into it) |
| `Space` | Peek: toggle the panel and keep focus on the row |
| `⇧↵` / `⌘↵` | Open the item page in a new island tab / a browser tab |
| `x`, `⇧x`, `⌘A`, `Esc` | Selection (existing) |
| `c` | New item: the composer in the focused group or lane |
| `s` `p` `i` `a` `l` | Status, Priority, Iteration, Assign, Labels pickers for the focused or selected items (`s` `l` `a` match the existing list scope). `p` and `i` bind to the detected priority field and the first iteration field, and are off when the project has none. |
| `d` | Dates: the start/target pair Display › Dates uses (a range popover); off when none is set |
| `e` | Edit the Display › Sum number field (e.g. Estimate) inline. The input replaces that chip in its own slot (`Input h-6 w-14 text-caption tabular-nums`), so neither the row nor the card changes height; with no chip yet, it opens at the end of the packed chips. ↵/blur saves, Esc reverts. Off when no Sum field is chosen. |
| `m` | Move to… (group or lane picker) |
| `⇧←/⇧→` | Board: move the card to the previous or next lane |
| `⌥↑/⌥↓` | Reorder (manual order) |
| `g 1`–`g 9`, `g 0` | Go to view n / Overview (follows the `g h`, `g i` chords, and avoids `Alt 1–9`, which is taken) |
| `/` | Focus search |
| `f` | Open filter |
| `⇧V` | Display menu (existing) |
| `t`, `Alt T` | Toggle the focused group / all groups (existing) |
| `⇧T` | Roadmap: scroll to today |
| `-` / `=` | Roadmap zoom |
| `⌘,` | Project settings |
| `?` | Keyboard help (Projects section) |

Every shortcut appears in its tooltip as `<Kbd>`, sets `aria-keyshortcuts`,
registers with `useKeybindings`, and is listed in `KeyboardHelp`.

## 13. Performance

| Budget | Target | How |
|---|---|---|
| Reopen | first frame < 100ms | The app has no persisted query cache today, so Projects adds one, scoped: `experimental_createQueryPersister` (from `@tanstack/query-persist-client-core`, already a dependency) on idb-keyval, keyed per account, applied only to the directory, project-meta and item-page queries. It invalidates on sign-out. The header comes from the directory cache. |
| Cold open | first 100 items < 1s | Items stream (`useInfiniteQuery`, auto-fetching the next page); fields and views load in parallel with page 1 |
| Interaction | picker < 50ms; `j/k` within a frame | Rows `memo`'d with stable props; selection and focus read through context selectors, so one change re-renders one row |
| Scroll | 60fps at 2,000 items | Virtualized List, lanes and Roadmap rows. No layout reads in FLIP loops. |
| Writes | never refetch the project | Optimistic `setQueryData` patch of one item, then a background re-read of that item |
| Bundle | project route ≤ 60KB gz beyond the shell | Roadmap, Settings, Overview and dnd-kit load as lazy chunks |
| Network | no prefetch storms | 100ms hover intent; no prefetch while scrolling |

GraphQL: items `first:100`, selecting only the fields the view shows, plus
`fieldValues(first:30)`. Follow-up pages only for the rare item with more
values.

## 14. API coverage (introspected 2026-12-01)

The writes Githut uses, all confirmed in the live GraphQL schema:

- **Items**: `addProjectV2DraftIssue`, `addProjectV2ItemById`,
  `updateProjectV2DraftIssue`, `convertProjectV2DraftIssueItemToIssue`,
  `updateProjectV2ItemFieldValue`, `clearProjectV2ItemFieldValue`,
  `updateProjectV2ItemPosition`, `archiveProjectV2Item`,
  `unarchiveProjectV2Item`, `deleteProjectV2Item`.
- **Views**: `createProjectV2View`, `updateProjectV2View` (name, layout,
  filter, visible fields), `deleteProjectV2View`.
- **Fields**: `createProjectV2Field`, `updateProjectV2Field` (options with
  colors and descriptions; iteration configuration), `deleteProjectV2Field`.
- **Project**: `createProjectV2`, `copyProjectV2`, `updateProjectV2`,
  `deleteProjectV2`, `markProjectV2AsTemplate` / `unmarkProjectV2AsTemplate`,
  `linkProjectV2ToRepository` / `unlinkProjectV2FromRepository`,
  `updateProjectV2Collaborators`, `deleteProjectV2Workflow`.
- **Status updates**: `createProjectV2StatusUpdate`,
  `updateProjectV2StatusUpdate`, `deleteProjectV2StatusUpdate`.
- **Issues**: `addSubIssue`, `removeSubIssue`, `reprioritizeSubIssue`,
  `addBlockedBy`, `removeBlockedBy`, plus the existing issue REST and GraphQL
  edits.

Not writable, so handled on the device or on GitHub: view grouping, sort,
column visibility and swimlanes (saved on this device), and workflow rules
(`Edit on GitHub ↗`).

## 15. DESIGN.md amendments (merged with the implementation)

1. **Board recipe.** Lane `bg-muted/60 rounded-lg p-1.5`; card `bg-background
   rounded-lg ring-1 ring-(--color-island-edge)` (hover `-focus`). This is the
   one in-flow surface that carries a hairline: a card on a raised lane needs an
   edge, and it reuses the island-edge recipe rather than `border-border`.
2. **Dense item row.** For collections of planning items, a single-line `h-10`
   row with fixed priority/status/ID/assignee slots (§5.1). Issue and PR lists
   keep the two-line row.
3. **Option colors.** `--color-option-*`, derived from status tokens (§4).
4. **Docked pane.** An in-island right pane (item panel) that docks beside the
   canvas at ≥ 1100px and overlays below it, same surface with an island-edge
   hairline and no shadow.
5. **SubTabs** becomes the shared sub-tab component (§10). Its recipe is
   already `PrSubTabs`': ghost button, active `bg-muted`, no indicator. The
   Brand table's "sub-tab indicator" entry is removed, since no sub-tab has one.
6. **Surface card and section header** (§6.2, §10): `Card variant="surface"`
   is a surface step without border or shadow, and `SectionHeader` uses
   `text-caption`. This fixes existing violations in the issue sidebar.
7. **Option colour test**: `optionColors.test.ts` is the gate for §4 in every
   palette.

File separately (existing violations exposed by this work, not caused by it):
`IssueDetail.tsx:148` uses `text-xl font-semibold`; comment cards (`Card
variant="muted"`) carry `border shadow-sm`, which DESIGN.md bans in flow.


## 16. Acceptance

The seven scenarios in #84, plus:

1. Every screen at 1440 and 390px, light and dark, next to `ref-issues-list`
   and `ref-issue-detail`: it reads as the same app.
2. No native `select`, date input or `details` in `features/projects` (CI grep).
3. Keyboard only: create, edit, move on Board, schedule on Roadmap, bulk edit,
   open and close the panel. Focus is always visible and restored.
4. Reduced motion: no translation or scale apart from the drag overlay.
5. 2,000-item fixture: 60fps scroll, `j/k` within a frame, no layout reads in
   FLIP loops (Performance panel).
6. `optionColors.test.ts` passes for every palette (§4).
