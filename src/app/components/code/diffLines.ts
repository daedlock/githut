import type { DiffHunk } from "./parseDiff";

/** How the review code and the diff view name lines of a diff. */

export type DiffSide = "LEFT" | "RIGHT";

/** One line of the diff, or the range that ends on it. */
export type LineAnchor = {
  side: DiffSide;
  line: number;
  startSide?: DiffSide;
  startLine?: number;
};

export function lineKey(side: DiffSide, line: number): string {
  return `${side}:${line}`;
}

/** The lines of a diff GitHub accepts comments on: hunk index by side and line. */
export function commentableLines(hunks: DiffHunk[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const [i, h] of hunks.entries()) {
    for (const l of h.lines) {
      if (l.oldNum != null) out.set(lineKey("LEFT", l.oldNum), i);
      if (l.newNum != null) out.set(lineKey("RIGHT", l.newNum), i);
    }
  }
  return out;
}
