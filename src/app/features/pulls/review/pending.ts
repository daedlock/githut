import { mapLines } from "@/app/components/code/lineDiff";
import type { PendingComment, PendingPatch } from "@/app/features/pulls/stores/review";
import { canCommentOn, describeLines } from "./threads";

/**
 * Pending comments against a branch that moves. Each remembers the head commit
 * its line numbers belong to; when the head moves they are carried to the new
 * one, or marked stale when their lines are gone, for good: a stale comment
 * keeps the commit it was written on. A review never loses one.
 */

const onOldSide = (c: PendingComment) =>
  c.subjectType !== "file" && (c.side === "LEFT" || c.startSide === "LEFT");

/** Comments written against another head, or on the old side of another base. */
export function outOfDate(
  pending: PendingComment[],
  headSha: string,
  baseSha?: string,
): PendingComment[] {
  return pending.filter(
    (c) =>
      !c.stale &&
      (c.commitId !== headSha ||
        (!!baseSha && !!c.baseSha && c.baseSha !== baseSha && onOldSide(c))),
  );
}

/**
 * Where a pending comment goes on the new head. `oldText`/`newText` are the
 * file at both heads (null when missing there); `lines` are the lines the new
 * diff accepts comments on. `base` is the file at both merge bases, when the
 * old side of the diff changed too.
 */
export function remapPending(
  c: PendingComment,
  headSha: string,
  oldText: string | null,
  newText: string | null,
  lines: Map<string, number>,
  base?: { oldText: string | null; newText: string | null },
): PendingPatch {
  if (c.subjectType === "file") return { commitId: headSha, stale: false };
  const between = (from: string | null, to: string | null) =>
    from != null && to != null ? mapLines(from, to) : new Map<number, number>();
  const right =
    c.side === "RIGHT" || c.startSide === "RIGHT" ? between(oldText, newText) : undefined;
  const left = base && onOldSide(c) ? between(base.oldText, base.newText) : undefined;
  const move = (side: "LEFT" | "RIGHT", line: number) =>
    side === "RIGHT" ? right?.get(line) : left ? left.get(line) : line;
  const line = move(c.side, c.line);
  const startLine = c.startLine == null ? undefined : move(c.startSide ?? c.side, c.startLine);
  const rangeKept = c.startLine == null || startLine != null;
  if (
    line != null &&
    rangeKept &&
    canCommentOn(lines, { side: c.side, line, startSide: c.startSide, startLine })
  ) {
    return { commitId: headSha, line, startLine, stale: false };
  }
  return { stale: true };
}

export type ReviewThreadInput = {
  path: string;
  body: string;
  line?: number;
  side?: "LEFT" | "RIGHT";
  start_line?: number;
  start_side?: "LEFT" | "RIGHT";
};

/** A stale comment can only go on the file, so it quotes the lines it was about. */
export function staleBody(c: PendingComment): string {
  const quote = c.excerpt ? `\n\`\`\`\`\n${c.excerpt.replace(/`{4,}/g, "```")}\n\`\`\`\`` : "";
  const where = describeLines(c);
  return `${where[0]!.toUpperCase()}${where.slice(1)}, before the latest push:${quote}\n\n${c.body}`;
}

/** Split pending comments into what a review can carry inline and what it can't. */
export function reviewPayload(pending: PendingComment[]): {
  lines: ReviewThreadInput[];
  files: { path: string; body: string }[];
} {
  const lines: ReviewThreadInput[] = [];
  const files: { path: string; body: string }[] = [];
  for (const c of pending) {
    if (c.subjectType === "file") files.push({ path: c.path, body: c.body });
    else if (c.stale) files.push({ path: c.path, body: staleBody(c) });
    else {
      const range = c.startLine != null && c.startLine !== c.line;
      lines.push({
        path: c.path,
        body: c.body,
        line: c.line,
        side: c.side,
        ...(range && { start_line: c.startLine, start_side: c.startSide ?? c.side }),
      });
    }
  }
  return { lines, files };
}
