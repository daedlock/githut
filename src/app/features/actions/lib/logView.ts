import type { Step } from "../schemas";
import type { LogLine, LogToken } from "./parseLog";
import type { StepLogs } from "./splitLogByStep";

// ─── The log as a list of rows ─────────────────────────────────────────────
//
// One virtual list holds the step headers and the lines of the open steps, so
// search, selection and scrolling work across the whole job.

export type LogRow =
  | { type: "step"; step: Step; expandable: boolean; open: boolean }
  | { type: "full"; lines: number }
  | { type: "note"; id: string; text: string }
  | { type: "line"; index: number; inGroup: boolean; group?: { open: boolean; size: number } };

/** More rows than this and browsers run out of page height. */
export const MAX_ROWS = 400_000;

/** Start line of each group → the line after its last one. */
export function groupRanges(lines: LogLine[], from = 0, to = lines.length): Map<number, number> {
  const groups = new Map<number, number>();
  let start = -1;
  const close = (end: number) => {
    // A group nobody closed, right before the next one, still ends there.
    if (start >= 0 && end > start + 1) groups.set(start, end);
    start = -1;
  };
  for (let i = from; i < to; i++) {
    const kind = lines[i]!.kind;
    if (kind === "group-start") {
      close(i);
      start = i;
    } else if (kind === "group-end") close(i);
  }
  close(to);
  return groups;
}

export function buildRows({
  lines,
  steps,
  split,
  openSteps,
  openGroups,
}: {
  lines: LogLine[];
  steps: Step[];
  split: StepLogs;
  openSteps: ReadonlySet<number>;
  openGroups: ReadonlySet<number>;
}): LogRow[] {
  const rows: LogRow[] = [];
  const pushLines = (from: number, to: number) => {
    const groups = groupRanges(lines, from, to);
    let groupEnd = -1;
    for (let i = from; i < to; i++) {
      const end = groups.get(i);
      if (end !== undefined) {
        const open = openGroups.has(i);
        rows.push({ type: "line", index: i, inGroup: false, group: { open, size: end - i - 1 } });
        if (open) groupEnd = end;
        else i = end - 1;
        continue;
      }
      // The end marker is the runner's, not output.
      if (lines[i]!.kind === "group-end") continue;
      rows.push({ type: "line", index: i, inGroup: i < groupEnd });
    }
  };

  const whole = lines.length > 0 && !split.reliable;
  for (const step of steps) {
    const range = split.reliable ? split.ranges.get(step.number) : undefined;
    const open = !!range && openSteps.has(step.number);
    rows.push({ type: "step", step, expandable: !!range, open });
    if (!range || !open) continue;
    if (split.uncertain.has(step.number))
      rows.push({
        type: "note",
        id: `uncertain-${step.number}`,
        text: "GitHub's log doesn't mark where this step starts or ends, so a few lines at its edges may belong to the step next to it.",
      });
    pushLines(...range);
  }
  if (whole) {
    const from = Math.max(0, lines.length - MAX_ROWS);
    rows.push({ type: "full", lines: lines.length });
    if (from > 0)
      rows.push({
        type: "note",
        id: "cut",
        text: `This log is too long to show whole. These are its last ${MAX_ROWS.toLocaleString("en-US")} lines; download it for the rest.`,
      });
    pushLines(from, lines.length);
  }
  return rows;
}

/** The step and the group a line is in, to open before scrolling to it. */
export function locate(lines: LogLine[], split: StepLogs, index: number) {
  let step: number | undefined;
  let from = Math.max(0, lines.length - MAX_ROWS);
  if (split.reliable)
    for (const [number, range] of split.ranges)
      if (index >= range[0] && index < range[1]) {
        step = number;
        from = range[0];
      }
  let group: number | undefined;
  for (let i = index; i >= from; i--) {
    if (lines[i]!.kind === "group-end") break;
    if (lines[i]!.kind !== "group-start") continue;
    group = i;
    break;
  }
  return { step, group };
}

export const rowOfLine = (rows: LogRow[], index: number) =>
  rows.findIndex((row) => row.type === "line" && row.index === index);

/** The lines that contain the text, whatever its case. */
export function findMatches(lines: LogLine[], query: string): number[] {
  const needle = query.toLowerCase();
  if (!needle.trim()) return [];
  const found: number[] = [];
  for (let i = 0; i < lines.length; i++)
    if (lines[i]!.text.toLowerCase().includes(needle)) found.push(i);
  return found;
}

/** The match to go to from a line, wrapping around at the ends. */
export function stepMatch(matches: number[], current: number | null, by: 1 | -1): number | null {
  if (!matches.length) return null;
  if (current === null) return by === 1 ? matches[0]! : matches.at(-1)!;
  if (by === 1) return matches.find((m) => m > current) ?? matches[0]!;
  return matches.findLast((m) => m < current) ?? matches.at(-1)!;
}

export type Segment = LogToken & { href?: string; mark?: boolean };

const URL_PATTERN = /https?:\/\/[^\s"'<>`\\]+/g;

/** Cut a line's tokens where links and search matches start and end. */
export function segments(tokens: readonly LogToken[], query = ""): Segment[] {
  const text = tokens.map((t) => t.content).join("");
  const ranges: { from: number; to: number; href?: string; mark?: boolean }[] = [];
  if (text.includes("://"))
    for (const match of text.matchAll(URL_PATTERN)) {
      // Punctuation after a link belongs to the sentence.
      let href = match[0].replace(/[.,;:!?'")\]}]+$/, "");
      if (href.includes("(") && match[0][href.length] === ")") href += ")";
      ranges.push({ from: match.index, to: match.index + href.length, href });
    }
  const needle = query.toLowerCase();
  if (needle.trim()) {
    const lower = text.toLowerCase();
    for (let at = lower.indexOf(needle); at >= 0; at = lower.indexOf(needle, at + needle.length))
      ranges.push({ from: at, to: at + needle.length, mark: true });
  }
  if (!ranges.length) return [...tokens];

  const out: Segment[] = [];
  let offset = 0;
  for (const token of tokens) {
    const end = offset + token.content.length;
    const cuts = new Set([offset, end]);
    for (const r of ranges) {
      if (r.from > offset && r.from < end) cuts.add(r.from);
      if (r.to > offset && r.to < end) cuts.add(r.to);
    }
    const points = [...cuts].sort((a, b) => a - b);
    for (let i = 0; i + 1 < points.length; i++) {
      const from = points[i]!;
      const segment: Segment = { ...token, content: text.slice(from, points[i + 1]) };
      for (const r of ranges) {
        if (from < r.from || from >= r.to) continue;
        if (r.href) segment.href = r.href;
        if (r.mark) segment.mark = true;
      }
      out.push(segment);
    }
    offset = end;
  }
  return out;
}

export const plainText = (lines: LogLine[], from = 0, to = lines.length) =>
  lines
    .slice(from, to)
    .filter((line) => line.kind !== "group-end")
    .map((line) => line.text)
    .join("\n");
