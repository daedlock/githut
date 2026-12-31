import type { CheckRun } from "@/app/features/pulls/hooks";
import {
  type CheckBucket,
  checkRunBucket,
  dedupeLatestCheckRuns,
} from "@/app/features/pulls/lib/checkSummary";

export type CheckGroup = {
  key: string;
  /** The workflow, or the app when the check isn't from Actions. */
  name: string;
  /** What started the workflow, e.g. "pull_request". */
  event?: string;
  runId?: number;
  runs: CheckRun[];
  /** GitHub has jobs it can rerun as "failed" (cancelled ones count). */
  failed: boolean;
  running: boolean;
};

const ORDER: Record<CheckBucket, number> = {
  failing: 0,
  cancelled: 1,
  pending: 2,
  passing: 3,
  skipped: 4,
};
const rank = (run: CheckRun) => ORDER[checkRunBucket(run)];

/** The latest checks by the workflow or app they come from, what needs attention first. */
export function groupChecks(checkRuns: readonly CheckRun[]): CheckGroup[] {
  const groups = new Map<string, CheckGroup>();
  for (const run of dedupeLatestCheckRuns(checkRuns)) {
    const key = run.workflow ? `run:${run.workflow.runId}` : `app:${run.app?.slug ?? ""}`;
    let group = groups.get(key);
    if (!group) {
      group = {
        key,
        name: run.workflow?.name ?? run.app?.name ?? "Checks",
        event: run.workflow?.event,
        runId: run.workflow?.runId,
        runs: [],
        failed: false,
        running: false,
      };
      groups.set(key, group);
    }
    const bucket = checkRunBucket(run);
    group.runs.push(run);
    group.failed ||= bucket === "failing" || bucket === "cancelled";
    group.running ||= run.status !== "completed";
  }
  for (const { runs } of groups.values())
    runs.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
  return [...groups.values()].sort(
    (a, b) => rank(a.runs[0]!) - rank(b.runs[0]!) || a.name.localeCompare(b.name),
  );
}
