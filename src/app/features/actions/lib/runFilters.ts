import { z } from "zod";
import { RUN_STATUSES, type RunsFilters } from "../hooks";
import type { WorkflowRun } from "../schemas";

export const CACHE_SORTS = {
  last_accessed_at: "Last used",
  size_in_bytes: "Largest",
  created_at: "Newest",
} as const;
export type CacheSort = keyof typeof CACHE_SORTS;

export const runsSearchSchema = z.object({
  workflow: z.coerce.number().int().positive().optional().catch(undefined),
  status: z.enum(RUN_STATUSES).optional().catch(undefined),
  branch: z.string().optional().catch(undefined),
  event: z.string().optional().catch(undefined),
  actor: z.string().optional().catch(undefined),
  /** Show skipped runs, which are hidden unless asked for. */
  skipped: z.boolean().optional().catch(undefined),
  view: z.enum(["caches"]).optional().catch(undefined),
  sort: z.enum(["last_accessed_at", "size_in_bytes", "created_at"]).optional().catch(undefined),
  key: z.string().optional().catch(undefined),
});
export type RunsSearch = z.infer<typeof runsSearchSchema>;

export function toFilters(search: RunsSearch): RunsFilters {
  return {
    workflowId: search.workflow,
    status: search.status,
    branch: search.branch,
    event: search.event,
    actor: search.actor,
  };
}

/** The filters in the toolbar. The workflow is where you are, not a filter. */
export const hasFilters = (search: RunsSearch) =>
  !!(search.status || search.branch || search.event || search.actor);

export const hidesSkipped = (search: RunsSearch) => !search.status && !search.skipped;

/** One list from the loaded pages, which overlap when new runs push old ones down. */
export function listRuns(pages: WorkflowRun[][], hideSkipped: boolean) {
  const all = [...new Map(pages.flat().map((run) => [run.id, run])).values()];
  const runs = hideSkipped ? all.filter((run) => run.conclusion !== "skipped") : all;
  return { runs, hidden: all.length - runs.length };
}

/** Pages at the end that added nothing to the list: a reason to stop loading by itself. */
export function emptyTailPages(pages: WorkflowRun[][], hideSkipped: boolean): number {
  if (!hideSkipped) return 0;
  let empty = 0;
  for (const page of pages.toReversed()) {
    if (page.some((run) => run.conclusion !== "skipped")) break;
    empty++;
  }
  return empty;
}

/** Pass rate and median duration of the finished runs that are loaded. */
export function runStats(runs: WorkflowRun[]) {
  const finished = runs.filter((r) => r.conclusion === "success" || r.conclusion === "failure");
  if (finished.length < 5) return null;
  const times = finished
    .filter((r) => r.run_started_at)
    .map((r) => Date.parse(r.updated_at) - Date.parse(r.run_started_at ?? ""))
    .filter((ms) => ms >= 0)
    .sort((a, b) => a - b);
  return {
    count: finished.length,
    passRate: finished.filter((r) => r.conclusion === "success").length / finished.length,
    medianMs: times[Math.floor(times.length / 2)] ?? null,
  };
}

const EVENTS: Record<string, string> = {
  push: "Push",
  pull_request: "Pull request",
  pull_request_target: "Pull request target",
  pull_request_review: "Pull request review",
  workflow_dispatch: "Run by hand",
  schedule: "Schedule",
  workflow_run: "After another workflow",
  workflow_call: "Called by a workflow",
  release: "Release",
  issues: "Issue",
  issue_comment: "Comment",
  merge_group: "Merge queue",
  repository_dispatch: "API call",
  deployment: "Deployment",
  deployment_status: "Deployment status",
  dynamic: "GitHub",
};
export const EVENT_NAMES = Object.keys(EVENTS);
export function eventLabel(event: string): string {
  const known = EVENTS[event];
  if (known) return known;
  const words = event.replaceAll("_", " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export const STATUS_LABELS: Record<NonNullable<RunsSearch["status"]>, string> = {
  success: "Succeeded",
  failure: "Failed",
  cancelled: "Cancelled",
  in_progress: "Running",
  queued: "Queued",
  waiting: "Waiting for review",
  action_required: "Needs approval",
  timed_out: "Timed out",
  skipped: "Skipped",
  neutral: "Neutral",
  stale: "Stale",
  pending: "Pending",
  requested: "Requested",
  completed: "Finished",
};

/** `refs/pull/12/merge` → "#12", `refs/heads/main` → "main". */
export function shortRef(ref: string): string {
  const pull = /^refs\/pull\/(\d+)\//.exec(ref);
  return pull ? `#${pull[1]}` : ref.replace(/^refs\/(heads|tags)\//, "");
}

/** Why a workflow doesn't start by itself any more, or null while it does. */
export function disabledReason(state: string): string | null {
  switch (state) {
    case "active":
      return null;
    case "disabled_inactivity":
      return "GitHub disabled this workflow because the repository had no activity for 60 days.";
    case "disabled_fork":
      return "GitHub disables scheduled workflows in forks until someone enables them.";
    case "deleted":
      return "The workflow file no longer exists on the default branch. Its past runs are kept.";
    default:
      return "Someone disabled this workflow. Nothing starts it until it is enabled again.";
  }
}
