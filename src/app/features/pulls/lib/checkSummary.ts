import type { CheckRun, CombinedStatus } from "@/app/features/pulls/hooks";

// ─── Check summary ─────────────────────────────────────────────────────────
//
// The one place that decides what a check result means. The list row, the
// header, the merge box and the Checks tab all count with it, so they can
// never disagree. Skipped and neutral checks are not passes: they satisfy a
// requirement but are counted and named separately.

export type CheckBucket = "failing" | "cancelled" | "pending" | "passing" | "skipped";

export type CheckSummary = Record<CheckBucket, number> & { total: number };

export const emptyCheckSummary = (): CheckSummary => ({
  failing: 0,
  cancelled: 0,
  pending: 0,
  passing: 0,
  skipped: 0,
  total: 0,
});

/** Accepts REST (`timed_out`) and GraphQL (`TIMED_OUT`) spellings. */
export function checkRunBucket(run: {
  status?: string | null;
  conclusion?: string | null;
}): CheckBucket {
  if (run.status?.toLowerCase() !== "completed") return "pending";
  switch (run.conclusion?.toLowerCase()) {
    case "success":
      return "passing";
    case "skipped":
    case "neutral":
      return "skipped";
    // GitHub marks a run stale when it never finished within 14 days.
    case "cancelled":
    case "stale":
      return "cancelled";
    case "failure":
    case "timed_out":
    case "action_required":
    case "startup_failure":
      return "failing";
    default:
      return "pending";
  }
}

export function statusBucket(state: string | null | undefined): CheckBucket {
  switch (state?.toLowerCase()) {
    case "success":
      return "passing";
    case "failure":
    case "error":
      return "failing";
    default:
      return "pending";
  }
}

/** What a finished check means for a merge requirement: skipped satisfies it, cancelled doesn't. */
export function requirementState(bucket: CheckBucket): "passing" | "failing" | "pending" {
  if (bucket === "passing" || bucket === "skipped") return "passing";
  return bucket === "pending" ? "pending" : "failing";
}

export function countBuckets(buckets: Iterable<CheckBucket>): CheckSummary {
  const summary = emptyCheckSummary();
  for (const bucket of buckets) {
    summary[bucket]++;
    summary.total++;
  }
  return summary;
}

/** The single state a badge shows; null when nothing ran. */
export function summaryState(summary: CheckSummary): CheckBucket | null {
  if (summary.total === 0) return null;
  if (summary.failing) return "failing";
  if (summary.cancelled) return "cancelled";
  if (summary.pending) return "pending";
  return summary.passing ? "passing" : "skipped";
}

const WORDS: [CheckBucket, string][] = [
  ["failing", "failing"],
  ["cancelled", "cancelled"],
  ["pending", "running"],
  ["passing", "passed"],
  ["skipped", "skipped"],
];

/** "2 failing, 1 cancelled, 14 passed, 3 skipped". */
export function summaryCounts(summary: CheckSummary): string {
  return WORDS.filter(([bucket]) => summary[bucket] > 0)
    .map(([bucket, word]) => `${summary[bucket]} ${word}`)
    .join(", ");
}

export function summaryTitle(summary: CheckSummary): string {
  const checks = (n: number) => `${n} ${n === 1 ? "check" : "checks"}`;
  switch (summaryState(summary)) {
    case null:
      return "No checks";
    case "failing":
      return `${checks(summary.failing)} failing`;
    case "cancelled":
      return `${checks(summary.cancelled)} cancelled`;
    case "pending":
      return `${checks(summary.pending)} running`;
    case "skipped":
      return summary.total === 1 ? "Check skipped" : "All checks skipped";
    default:
      return summary.skipped === 0
        ? summary.total === 1
          ? "Check passed"
          : `All ${checks(summary.total)} passed`
        : `${checks(summary.passing)} passed, ${summary.skipped} skipped`;
  }
}

function checkRunTime(run: CheckRun): number {
  const parsed = Date.parse(run.completed_at ?? run.started_at ?? "");
  return Number.isFinite(parsed) ? parsed : 0;
}

/**
 * The latest run of each check. Two workflows (or a push and a pull request
 * run of one workflow) can both have a "build" job; those are separate checks,
 * and folding them together could hide a failure.
 */
export function dedupeLatestCheckRuns(checkRuns: readonly CheckRun[]): CheckRun[] {
  const latest = new Map<string, CheckRun>();
  for (const run of checkRuns) {
    const source = run.workflow
      ? `${run.workflow.id}:${run.workflow.event}`
      : (run.app?.slug ?? "");
    const key = `${source}\n${run.name}`;
    const prev = latest.get(key);
    const newer =
      !prev ||
      checkRunTime(run) > checkRunTime(prev) ||
      (checkRunTime(run) === checkRunTime(prev) && run.id > prev.id);
    if (newer) latest.set(key, run);
  }
  return [...latest.values()];
}

export function summarizeChecks(data: {
  checkRuns: readonly CheckRun[];
  combined: Pick<CombinedStatus, "statuses">;
}): CheckSummary {
  return countBuckets([
    ...dedupeLatestCheckRuns(data.checkRuns).map(checkRunBucket),
    ...data.combined.statuses.map((status) => statusBucket(status.state)),
  ]);
}

type StateCount = { state: string; count: number };

/** GraphQL's per-state counts for a commit's rollup (`checkRunCountsByState`). */
export function summarizeStateCounts(
  checkRuns: readonly StateCount[],
  statuses: readonly StateCount[],
): CheckSummary {
  const summary = emptyCheckSummary();
  const add = (bucket: CheckBucket, count: number) => {
    summary[bucket] += count;
    summary.total += count;
  };
  // CheckRunState folds status and conclusion into one enum.
  const live = new Set(["IN_PROGRESS", "PENDING", "QUEUED", "WAITING", "COMPLETED"]);
  for (const { state, count } of checkRuns)
    add(
      live.has(state) ? "pending" : checkRunBucket({ status: "completed", conclusion: state }),
      count,
    );
  for (const { state, count } of statuses) add(statusBucket(state), count);
  return summary;
}
