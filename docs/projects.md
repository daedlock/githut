# GitHub Projects in Githut

Open **Projects** in the workspace sidebar for every project you can see, grouped by owner. In a repository, choose **Projects** in the section menu for the projects linked to it. Issue and pull request sidebars list each project an item belongs to, with its Status.

The design and its rationale are in [`docs/design/projects.md`](design/projects.md) (council-approved). This page covers how it's built.

## Structure

| Path | Role |
| --- | --- |
| `features/projects/data/graphql.ts` | Named GraphQL operations (the screenshot harness routes on the names) |
| `features/projects/data/api.ts` | Fetchers, normalizers and writes |
| `features/projects/data/queries.ts` | Query hooks. Items stream by 100: a cold load publishes each page, a refresh swaps in once complete |
| `features/projects/data/persist.ts` | Per-account IndexedDB snapshots of the directory, project meta and item lists |
| `features/projects/data/mutations.ts` | Optimistic writes with revert and Undo; the composer's create with resumable partial failure |
| `features/projects/model/` | Field meaning (Status, Priority, dates, sum), the GitHub filter syntax (parse, format, evaluate), grouping and sort |
| `features/projects/useProjectView.ts` | The current view: GitHub's saved view, device-only overrides and temporary URL overrides |
| `features/projects/ProjectPage.tsx` | The container: data, view state, keyboard, editing, departure hold, composer, panel |
| `features/projects/components/` | List, Board, Roadmap, Overview, item panel, settings, toolbar, glyphs |
| `stores/projectViewPrefs.ts` | Device-only view preferences (grouping, sort, zoom, collapsed lanes) and the last view per project |

## What saves where

| Change | Saved to |
| --- | --- |
| Item fields, position, archive, remove, drafts, conversion | GitHub (`updateProjectV2ItemFieldValue`, `updateProjectV2ItemPosition`, …) |
| Issue title, body, state, assignees, labels, milestone, sub-issues, blocked-by | GitHub (REST and GraphQL), shared by every project the issue is in |
| View name, layout, filter, visible fields; new and deleted views | GitHub (`createProjectV2View`, `updateProjectV2View`, `deleteProjectV2View`) |
| Fields, options and colours, iterations | GitHub (`createProjectV2Field`, `updateProjectV2Field`) |
| Project settings, README, linked repositories, status updates | GitHub |
| View grouping, swimlanes, sort, sum field, zoom, collapsed or hidden lanes | This device, per view, starting from GitHub's values (no write API) |
| Temporary filter and visible fields | The URL (`?f=`, `?fields=`) until saved |

Not available through GitHub's API, so the UI links to GitHub instead: listing project collaborators, and editing workflow rules.

## Saved filters

Local evaluation covers Status and other single selects, iterations (`@current`, `@next`, `@previous`), assignee (`@me`), label, repository, milestone, `is:`, `no:` and `has:`. For anything else, GitHub evaluates the view's filter through `items(query:)`, and the toolbar notes "Also filtered by GitHub".

## Verification

- `bun test` covers the model (filters, status classification, grouping, ordering), the grouped hold, and option colours in every palette.
- `bunx tsc --noEmit` and `bunx biome check`.
- With a dev server running: `UI_BASE_URL=http://127.0.0.1:5173 node scripts/shoot-projects.mjs --round=<name>`. It screenshots every Projects screen (1440 and 390 px, light and dark) against stateful fixtures and runs interaction checks: status edit, composer create, Board keyboard move, List drag, Roadmap drag, and a 2,000-item performance pass. It exits non-zero on a failed check or page error. `ONLY=x-` runs just the interaction checks.
- `LIVE=1` runs a read-only pass against the signed-in `gh` account's real projects. Reads pass through; every write is refused before it reaches GitHub.
- After editing a palette, run `bun scripts/option-colors.ts`, then the option-colour test.
