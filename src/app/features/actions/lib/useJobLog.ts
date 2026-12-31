import { useMemo } from "react";
import { errorStatus } from "@/app/lib/github/errors";
import { useJobLogs } from "../hooks";
import type { Job } from "../schemas";
import { MAX_ROWS } from "./logView";
import { parseLog } from "./parseLog";
import { splitJobLog } from "./splitLogByStep";

/** GitHub marks a job done before its log can be downloaded. */
const GRACE_MS = 5 * 60_000;

export type LogState =
  | "ready"
  | "loading"
  /** No step has run, so there is nothing to read. */
  | "none"
  /** GitHub publishes the text when the job ends. */
  | "live"
  | "preparing"
  | "gone"
  | "denied"
  | "error";

/** A job's log, parsed and split by step, and what to say while there is none. */
export function useJobLog(owner: string, repo: string, job: Job, enabled = true) {
  const live = job.status !== "completed";
  const started = job.steps.some((s) => !!s.started_at);
  const doneAt = Date.parse(job.completed_at ?? "");
  const pollUntil = !live && doneAt ? doneAt + GRACE_MS : undefined;
  const query = useJobLogs(owner, repo, job.id, {
    enabled: enabled && started,
    isLive: live,
    pollUntil,
  });
  const lines = useMemo(() => (query.data ? parseLog(query.data) : []), [query.data]);
  const split = useMemo(() => {
    const split = splitJobLog(lines, job.steps);
    // Too many rows to lay out: the whole log is shown from its end instead.
    return lines.length > MAX_ROWS ? { ...split, reliable: false } : split;
  }, [lines, job.steps]);

  const status = errorStatus(query.error);
  const state: LogState = lines.length
    ? "ready"
    : !started
      ? "none"
      : live
        ? "live"
        : query.isPending && !query.isError
          ? "loading"
          : pollUntil && Date.now() < pollUntil
            ? "preparing"
            : status === 404 || status === 410 || query.isSuccess
              ? "gone"
              : status === 401 || status === 403
                ? "denied"
                : "error";
  return { query, lines, split, state, live };
}
