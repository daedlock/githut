import type { Annotation, Job, Step } from "../schemas";
import type { LogLine } from "./parseLog";
import type { StepLogs } from "./splitLogByStep";
import { isFailure, toUiStatus } from "./statusMap";

// What a failed job has to say for itself: which step, which lines, and which
// of GitHub's annotations add something.

const failed = (item: { status: string; conclusion: string | null }) =>
  isFailure(toUiStatus(item.status, item.conclusion));

export const failedJobs = (jobs: Job[]) => jobs.filter(failed);

export const failedStep = (job: Job): Step | undefined => job.steps.find(failed);

const GENERIC = /^(Process completed with exit code \d+\.?|The operation was canceled\.?)$/;
export const isGeneric = (message: string) => GENERIC.test(message.trim());

const isErrorLine = (line: LogLine) => line.kind === "command" && line.level === "error";
const isPlain = (line: LogLine) => line.kind === "normal" && !!line.text.trim();

export type Excerpt = {
  /** Lines of the whole log, [from, to). */
  from: number;
  to: number;
  /** The line to bring into view. */
  focus: number;
};

const EXCERPT = 10;
// Error lines closer together than this belong to the same report.
const CLUSTER_GAP = 4;

/** The lines that say why, within [from, to). Null when the log says nothing. */
export function failureExcerpt(lines: LogLine[], from: number, to: number): Excerpt | null {
  let last = -1;
  let specific = -1;
  for (let i = to - 1; i >= from; i--) {
    if (!isErrorLine(lines[i]!)) continue;
    if (last < 0) last = i;
    if (!isGeneric(lines[i]!.text)) {
      specific = i;
      break;
    }
  }
  if (specific >= 0) {
    // Several annotations in a row are one report: start at its first.
    let start = specific;
    for (let i = specific - 1; i >= from && specific - i < EXCERPT; i--) {
      if (isErrorLine(lines[i]!)) start = i;
      else if (start - i >= CLUSTER_GAP) break;
    }
    return { from: start, to: Math.min(to, start + EXCERPT, specific + 4), focus: start };
  }

  // Only "exit code 1": the tool's own output above it has the reason.
  const end = last >= 0 ? last + 1 : to;
  let start = -1;
  let stop = -1;
  for (let i = end - 1; i >= from; i--) {
    const line = lines[i]!;
    if (line.kind === "group-start" && start < 0 && last < 0) continue;
    if (line.kind === "normal" && line.severity === "error") {
      if (stop < 0) stop = i;
      else if (start - i > CLUSTER_GAP) break;
      start = i;
      if (stop - start >= EXCERPT) break;
    }
  }
  if (start >= 0) return { from: start, to: Math.min(end, start + EXCERPT), focus: start };

  let kept = 0;
  start = end;
  for (let i = end - 1; i >= from && kept < 8; i--) {
    if (lines[i]!.kind === "group-start" || lines[i]!.kind === "group-end") break;
    if (!isPlain(lines[i]!) && i !== last) continue;
    kept++;
    start = i;
  }
  return kept ? { from: start, to: end, focus: end - 1 } : null;
}

/** The failing step's excerpt, or the whole log's when the steps cannot be told apart. */
export function jobFailure(job: Job, lines: LogLine[], split: StepLogs): Excerpt | null {
  const step = failedStep(job);
  const range = step && split.reliable ? split.ranges.get(step.number) : undefined;
  if (step && split.reliable && !range) return null;
  const [from, to] = range ?? [0, lines.length];
  return failureExcerpt(lines, from, to);
}

const LEVELS = { failure: 0, warning: 1, notice: 2 } as const;

/** Failures first, without repeats, and without "exit code 1" when there is better. */
export function usefulAnnotations(annotations: Annotation[]): Annotation[] {
  const seen = new Set<string>();
  return annotations
    .filter((a) => {
      const key = `${a.path}:${a.start_line}:${a.message}`;
      if (seen.has(key) || isGeneric(a.message)) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) => LEVELS[a.annotation_level] - LEVELS[b.annotation_level]);
}

/** GitHub files annotations without a source file under the workflow folder. */
export const annotationFile = (a: Annotation) =>
  a.path && a.path !== ".github" ? { path: a.path, line: a.start_line } : null;
