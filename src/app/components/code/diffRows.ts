import type { DiffHunk, DiffLine } from "./parseDiff";

/** A diff as the flat list of rows on screen: changed lines, context and gaps. */

/** The unchanged lines a diff leaves out, before hunk `index` or after the last. */
export type HunkGap = {
  index: number;
  /** First line of the gap in the new file. */
  start: number;
  /** Last line, or undefined while the length of the file is unknown. */
  end: number | undefined;
  /** What to take from a new line number to get the old one. */
  offset: number;
  /** There is a hunk before / after it to continue from. */
  hasAbove: boolean;
  hasBelow: boolean;
  expandable: boolean;
};

/** Lines revealed at the top and the bottom of a gap. */
export type Revealed = { above: number; below: number };
export type Expansion = Record<number, Revealed>;

export type LineCell = {
  line: DiffLine;
  num: number | undefined;
  /** Outside the hunks: read from the file, and not open to comments. */
  expanded?: boolean;
};

export type DiffRowModel =
  | {
      type: "gap";
      key: string;
      gap: HunkGap;
      hidden: number | undefined;
      /** The hunk that follows. */
      hunk: DiffHunk | undefined;
    }
  | { type: "line"; key: string; hunk: number; left?: LineCell; right?: LineCell };

/** First line of a hunk and the first one after it. An empty side names the line before. */
function span(start: number, lines: number): [number, number] {
  const first = lines === 0 ? start + 1 : start;
  return [first, first + lines];
}

/** Git gives three lines of context, so fewer at the end means the file ended. */
const CONTEXT = 3;

export function gapsOf(hunks: DiffHunk[], expandable: boolean, fileLines?: number): HunkGap[] {
  if (hunks.length === 0) return [];
  const gaps: HunkGap[] = [];
  for (let i = 0; i <= hunks.length; i++) {
    const prev = hunks[i - 1];
    const next = hunks[i];
    const start = prev ? span(prev.newStart, prev.newLines)[1] : 1;
    const end = next ? span(next.newStart, next.newLines)[0] - 1 : fileLines;
    const offset = prev ? start - span(prev.oldStart, prev.oldLines)[1] : 0;
    if (!next) {
      const lastChange = prev!.lines.findLastIndex((l) => l.kind !== "context");
      if (!expandable || prev!.lines.length - 1 - lastChange < CONTEXT) continue;
    }
    if (end !== undefined && end < start) continue;
    gaps.push({ index: i, start, end, offset, hasAbove: !!prev, hasBelow: !!next, expandable });
  }
  return gaps;
}

/** The state of a gap after one press of a button on it. */
export function revealGap(
  gap: HunkGap,
  current: Revealed = { above: 0, below: 0 },
  from: "above" | "below" | "all",
  step: number,
): Revealed {
  if (from === "all") return { ...current, above: Number.MAX_SAFE_INTEGER };
  const size = gap.end === undefined ? Number.POSITIVE_INFINITY : gap.end - gap.start + 1;
  return { ...current, [from]: Math.min(size, current[from] + step) };
}

export function buildDiffRows({
  hunks,
  gaps,
  expansion,
  fileLines,
  split,
}: {
  hunks: DiffHunk[];
  gaps: HunkGap[];
  expansion: Expansion;
  fileLines: string[] | null;
  split: boolean;
}): DiffRowModel[] {
  const rows: DiffRowModel[] = [];
  const byIndex = new Map(gaps.map((g) => [g.index, g]));

  const context = (gap: HunkGap, from: number, to: number) => {
    for (let num = from; num <= to; num++) {
      const line: DiffLine = {
        kind: "context",
        oldNum: num - gap.offset,
        newNum: num,
        content: fileLines![num - 1] ?? "",
      };
      // The left cell also carries the new number's text: context is the same.
      rows.push({
        type: "line",
        key: `x${num}`,
        hunk: -1,
        left: { line, num: line.oldNum, expanded: true },
        right: { line, num, expanded: true },
      });
    }
  };

  for (let i = 0; i <= hunks.length; i++) {
    const gap = byIndex.get(i);
    const hunk = hunks[i];
    if (gap) {
      const open = fileLines ? expansion[i] : undefined;
      const size = gap.end === undefined ? undefined : gap.end - gap.start + 1;
      const above = Math.min(size ?? 0, open?.above ?? 0);
      const below = Math.min((size ?? 0) - above, open?.below ?? 0);
      if (above) context(gap, gap.start, gap.start + above - 1);
      const hidden = size === undefined ? undefined : size - above - below;
      if (hidden !== 0) rows.push({ type: "gap", key: `g${i}`, gap, hidden, hunk });
      if (below) context(gap, gap.end! - below + 1, gap.end!);
    }
    if (hunk) pushHunk(rows, hunk, i, split);
  }
  return rows;
}

function pushHunk(rows: DiffRowModel[], hunk: DiffHunk, index: number, split: boolean) {
  const old = (line: DiffLine): LineCell => ({ line, num: line.oldNum });
  const next = (line: DiffLine): LineCell => ({ line, num: line.newNum });
  let i = 0;
  while (i < hunk.lines.length) {
    const line = hunk.lines[i]!;
    const key = `${index}:${i}`;
    if (line.kind === "context") {
      rows.push({ type: "line", key, hunk: index, left: old(line), right: next(line) });
      i++;
      continue;
    }
    if (!split) {
      rows.push({
        type: "line",
        key,
        hunk: index,
        ...(line.kind === "del" ? { left: old(line) } : { right: next(line) }),
      });
      i++;
      continue;
    }
    // Deletes and the adds that follow them share rows.
    const dels: DiffLine[] = [];
    const adds: DiffLine[] = [];
    while (hunk.lines[i]?.kind === "del") dels.push(hunk.lines[i++]!);
    while (hunk.lines[i]?.kind === "add") adds.push(hunk.lines[i++]!);
    for (let k = 0; k < Math.max(dels.length, adds.length); k++) {
      rows.push({
        type: "line",
        key: `${key}+${k}`,
        hunk: index,
        left: dels[k] && old(dels[k]!),
        right: adds[k] && next(adds[k]!),
      });
    }
  }
}
