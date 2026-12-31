import type { DiffHunk, DiffLine } from "./parseDiff";

/**
 * Line diffs computed here, for what GitHub's `patch` cannot give us: files it
 * leaves out for size, whitespace-only changes, and where a line went between
 * two versions of a file.
 */

/** Past this many edits the two sides have little in common; show a full replace. */
const MAX_EDITS = 2000;
const CONTEXT = 3;

export type LineMatch = { oldIndex: number; newIndex: number };

/** Lines of a file, without the empty string a trailing newline leaves behind. */
export function splitLines(text: string): string[] {
  if (text === "") return [];
  const lines = text.split("\n");
  if (lines[lines.length - 1] === "") lines.pop();
  return lines;
}

/** Drop every space: what `git diff -w` compares. */
export function withoutWhitespace(line: string): string {
  return line.replace(/\s+/g, "");
}

/** The lines both sides keep, in order (Myers' O(ND), after trimming equal ends). */
export function matchLines(a: string[], b: string[]): LineMatch[] {
  const matches: LineMatch[] = [];
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) {
    matches.push({ oldIndex: start, newIndex: start });
    start++;
  }
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  matches.push(...matchMiddle(a, b, start, endA, endB));
  for (let i = 0; endA + i < a.length; i++) {
    matches.push({ oldIndex: endA + i, newIndex: endB + i });
  }
  return matches;
}

function matchMiddle(
  a: string[],
  b: string[],
  start: number,
  endA: number,
  endB: number,
): LineMatch[] {
  const n = endA - start;
  const m = endB - start;
  if (n === 0 || m === 0) return [];
  const max = Math.min(n + m, MAX_EDITS);
  const offset = max + 1;
  const v = new Int32Array(2 * max + 3);
  const trace: Int32Array[] = [];
  let found = -1;
  for (let d = 0; d <= max && found < 0; d++) {
    trace.push(v.slice(offset - d - 1, offset + d + 2));
    for (let k = -d; k <= d; k += 2) {
      const down = k === -d || (k !== d && v[offset + k - 1]! < v[offset + k + 1]!);
      let x = down ? v[offset + k + 1]! : v[offset + k - 1]! + 1;
      let y = x - k;
      while (x < n && y < m && a[start + x] === b[start + y]) {
        x++;
        y++;
      }
      v[offset + k] = x;
      if (x >= n && y >= m) {
        found = d;
        break;
      }
    }
  }
  if (found < 0) return [];

  const out: LineMatch[] = [];
  let x = n;
  let y = m;
  for (let d = found; d >= 0; d--) {
    // trace[d] holds diagonals -d-1..d+1, so diagonal k sits at k + d + 1.
    const row = trace[d]!;
    const at = (k: number) => row[k + d + 1]!;
    const k = x - y;
    const down = k === -d || (k !== d && at(k - 1) < at(k + 1));
    const prevK = down ? k + 1 : k - 1;
    const prevX = d === 0 ? 0 : at(prevK);
    const prevY = d === 0 ? 0 : prevX - prevK;
    while (x > prevX && y > prevY && x > 0 && y > 0) {
      x--;
      y--;
      out.push({ oldIndex: start + x, newIndex: start + y });
    }
    x = prevX;
    y = prevY;
  }
  return out.reverse();
}

function diffLines(oldLines: string[], newLines: string[]): DiffLine[] {
  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  const flush = (toOld: number, toNew: number) => {
    for (; i < toOld; i++) out.push({ kind: "del", oldNum: i + 1, content: oldLines[i]! });
    for (; j < toNew; j++) out.push({ kind: "add", newNum: j + 1, content: newLines[j]! });
  };
  for (const { oldIndex, newIndex } of matchLines(oldLines, newLines)) {
    flush(oldIndex, newIndex);
    out.push({ kind: "context", oldNum: i + 1, newNum: j + 1, content: newLines[j]! });
    i++;
    j++;
  }
  flush(oldLines.length, newLines.length);
  return out;
}

export type ComputedDiff = { patch: string; additions: number; deletions: number };

/** The unified patch between two versions of a file, in the form GitHub sends. */
export function computePatch(oldText: string, newText: string): ComputedDiff {
  const lines = diffLines(splitLines(oldText), splitLines(newText));
  let additions = 0;
  let deletions = 0;
  for (const l of lines) {
    if (l.kind === "add") additions++;
    else if (l.kind === "del") deletions++;
  }
  const out: string[] = [];
  let index = 0;
  while (index < lines.length) {
    while (index < lines.length && lines[index]!.kind === "context") index++;
    if (index >= lines.length) break;
    const from = Math.max(0, index - CONTEXT);
    // Changes closer than two contexts share a hunk.
    let to = index;
    for (let gap = 0; to < lines.length && gap <= CONTEXT * 2; to++) {
      gap = lines[to]!.kind === "context" ? gap + 1 : 0;
    }
    let lastChange = to - 1;
    while (lines[lastChange]!.kind === "context") lastChange--;
    to = Math.min(lines.length, lastChange + 1 + CONTEXT);
    out.push(formatHunk(lines, from, to));
    index = to;
  }
  return { patch: out.join("\n"), additions, deletions };
}

function formatHunk(lines: DiffLine[], from: number, to: number): string {
  const rows = lines.slice(from, to);
  const oldRows = rows.filter((l) => l.kind !== "add");
  const newRows = rows.filter((l) => l.kind !== "del");
  // An empty side is numbered by the line before it, as git does.
  const before = (side: "oldNum" | "newNum") => {
    for (let i = from - 1; i >= 0; i--) if (lines[i]![side] != null) return lines[i]![side]!;
    return 0;
  };
  const oldStart = oldRows[0]?.oldNum ?? before("oldNum");
  const newStart = newRows[0]?.newNum ?? before("newNum");
  const mark = { context: " ", add: "+", del: "-" } as const;
  return [
    `@@ -${oldStart},${oldRows.length} +${newStart},${newRows.length} @@`,
    ...rows.map((l) => mark[l.kind] + l.content),
  ].join("\n");
}

/**
 * Show lines whose only change is whitespace as unchanged, and drop hunks left
 * with no change. Line numbers stay true, so comments still land right.
 */
export function hideWhitespaceChanges(hunks: DiffHunk[]): DiffHunk[] {
  const out: DiffHunk[] = [];
  for (const hunk of hunks) {
    const lines: DiffLine[] = [];
    let i = 0;
    while (i < hunk.lines.length) {
      if (hunk.lines[i]!.kind === "context") {
        lines.push(hunk.lines[i]!);
        i++;
        continue;
      }
      const dels: DiffLine[] = [];
      const adds: DiffLine[] = [];
      for (; i < hunk.lines.length && hunk.lines[i]!.kind !== "context"; i++) {
        (hunk.lines[i]!.kind === "del" ? dels : adds).push(hunk.lines[i]!);
      }
      let d = 0;
      let a = 0;
      const matches = matchLines(
        dels.map((l) => withoutWhitespace(l.content)),
        adds.map((l) => withoutWhitespace(l.content)),
      );
      for (const m of matches) {
        lines.push(...dels.slice(d, m.oldIndex), ...adds.slice(a, m.newIndex));
        lines.push({
          kind: "context",
          oldNum: dels[m.oldIndex]!.oldNum,
          newNum: adds[m.newIndex]!.newNum,
          content: adds[m.newIndex]!.content,
        });
        d = m.oldIndex + 1;
        a = m.newIndex + 1;
      }
      lines.push(...dels.slice(d), ...adds.slice(a));
    }
    if (lines.some((l) => l.kind !== "context")) out.push({ ...hunk, lines });
  }
  return out;
}

/** Old line number to new line number, for every line both versions keep. */
export function mapLines(oldText: string, newText: string): Map<number, number> {
  const map = new Map<number, number>();
  for (const m of matchLines(splitLines(oldText), splitLines(newText))) {
    map.set(m.oldIndex + 1, m.newIndex + 1);
  }
  return map;
}
