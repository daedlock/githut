import type { WorkflowRun } from "../schemas";

// GitHub accepts a re-run or a cancel before the run itself shows it. Until it
// does, the run is polled as a live one.
const WATCH_MS = 60_000;
const watched = new Map<number, number>();

export function watchRun(runId: number, now = Date.now()) {
  watched.set(runId, now + WATCH_MS);
}

export function isWatched(runId: number, now = Date.now()): boolean {
  const until = watched.get(runId);
  if (until === undefined) return false;
  if (now < until) return true;
  watched.delete(runId);
  return false;
}

export type RunState = Pick<WorkflowRun, "status" | "conclusion" | "run_attempt">;

/** Whether GitHub shows the run differently from when a command was sent. */
export const runMoved = (sent: RunState, run: RunState) =>
  sent.status !== run.status ||
  sent.conclusion !== run.conclusion ||
  sent.run_attempt !== run.run_attempt;
