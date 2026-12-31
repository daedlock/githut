import {
  commentableLines,
  type DiffSide,
  type LineAnchor,
  lineKey,
} from "@/app/components/code/diffLines";
import type { DiffHunk } from "@/app/components/code/parseDiff";
import type { ReviewComment } from "@/app/features/pulls/schemas";
import type { PendingComment } from "@/app/features/pulls/stores/review";

/**
 * Where review threads belong on the diff. REST gives the comments and their
 * lines; GraphQL adds what REST leaves out (outdated, file-level, who resolved).
 */

export { commentableLines, type DiffSide, type LineAnchor, lineKey };

export type ThreadMeta = {
  threadId: string;
  isOutdated: boolean;
  isFile: boolean;
  resolvedBy: string | null;
  canReply: boolean;
  canResolve: boolean;
  originalLine: number | null;
  originalStartLine: number | null;
};

export type ThreadAnchor =
  | ({ kind: "line" } & LineAnchor)
  | { kind: "file" }
  /** The lines changed since; the numbers are those of the original diff. */
  | ({ kind: "outdated" } & LineAnchor);

export type ReviewThread = {
  root: ReviewComment;
  replies: ReviewComment[];
  path: string;
  anchor: ThreadAnchor;
  meta?: ThreadMeta;
};

/** Walk replies up to the oldest comment still there (GitHub keeps orphans). */
function rootOf(comment: ReviewComment, byId: Map<number, ReviewComment>): ReviewComment {
  const seen = new Set<number>();
  let current = comment;
  while (current.in_reply_to_id && !seen.has(current.id)) {
    seen.add(current.id);
    const parent = byId.get(current.in_reply_to_id);
    if (!parent) break;
    current = parent;
  }
  return current;
}

function anchorOf(c: ReviewComment, meta: ThreadMeta | undefined): ThreadAnchor {
  if (meta?.isFile) return { kind: "file" };
  const side = c.side ?? "RIGHT";
  if (c.line != null && !meta?.isOutdated) {
    const start = c.start_line != null && c.start_line !== c.line;
    return {
      kind: "line",
      side,
      line: c.line,
      ...(start && { startLine: c.start_line!, startSide: c.start_side ?? side }),
    };
  }
  const line = meta?.originalLine ?? c.original_line;
  // No line at all: a comment on the whole file.
  if (line == null) return { kind: "file" };
  const startLine = meta?.originalStartLine ?? undefined;
  return {
    kind: "outdated",
    side,
    line,
    ...(startLine != null && startLine !== line && { startLine, startSide: c.start_side ?? side }),
  };
}

/** Threads by file path, oldest first. */
export function groupThreads(
  comments: ReviewComment[],
  metaByRoot: Map<number, ThreadMeta> | undefined,
): Map<string, ReviewThread[]> {
  const byId = new Map(comments.map((c) => [c.id, c]));
  const replies = new Map<number, ReviewComment[]>();
  const roots: ReviewComment[] = [];
  // Replies to a comment that is gone all name the same missing parent.
  const orphanRoot = new Map<number, ReviewComment>();
  const byAge = [...comments].sort((a, b) => a.created_at.localeCompare(b.created_at));
  for (const c of byAge) {
    let root = rootOf(c, byId);
    if (root.in_reply_to_id) {
      const first = orphanRoot.get(root.in_reply_to_id);
      if (first) root = first;
      else orphanRoot.set(root.in_reply_to_id, root);
    }
    if (root.id === c.id) roots.push(c);
    else replies.set(root.id, [...(replies.get(root.id) ?? []), c]);
  }
  const out = new Map<string, ReviewThread[]>();
  for (const root of roots) {
    const meta = metaByRoot?.get(root.id);
    const thread = {
      root,
      replies: replies.get(root.id) ?? [],
      path: root.path,
      anchor: anchorOf(root, meta),
      meta,
    };
    out.set(root.path, [...(out.get(root.path) ?? []), thread]);
  }
  return out;
}

/** Whether GitHub would take a comment here: the whole range in one hunk. */
export function canCommentOn(lines: ReadonlyMap<string, number>, a: LineAnchor): boolean {
  const end = lines.get(lineKey(a.side, a.line));
  if (end === undefined) return false;
  if (a.startLine == null) return true;
  return lines.get(lineKey(a.startSide ?? a.side, a.startLine)) === end;
}

export type PlacedThreads = {
  /** Threads that show under a line of the diff, by `lineKey`. */
  byLine: Map<string, ReviewThread[]>;
  /** Everything else, listed at the top of the file. */
  onFile: ReviewThread[];
};

/**
 * Split a file's threads between the lines on screen and the top of the file.
 * `sides` says which line numbers of the full diff the shown diff shares: a
 * commit range has its own base, so its left side means other lines.
 */
export function placeThreads(
  threads: ReviewThread[],
  shown: ReadonlyMap<string, number>,
  sides: { LEFT: boolean; RIGHT: boolean },
): PlacedThreads {
  const byLine = new Map<string, ReviewThread[]>();
  const onFile: ReviewThread[] = [];
  for (const t of threads) {
    const a = t.anchor;
    const key = a.kind === "line" && sides[a.side] ? lineKey(a.side, a.line) : null;
    if (key && shown.has(key)) byLine.set(key, [...(byLine.get(key) ?? []), t]);
    else onFile.push(t);
  }
  return { byLine, onFile };
}

/** "line 12" or "lines 9–12", with the side named when it is the old file. */
export function describeLines(a: LineAnchor): string {
  const range = a.startLine != null && a.startLine !== a.line;
  const lines = range ? `lines ${a.startLine}–${a.line}` : `line ${a.line}`;
  return a.side === "LEFT" ? `old ${lines}` : lines;
}

/** Comments per file, pending ones included, for the file tree. */
export function countComments(
  threads: Map<string, ReviewThread[]>,
  pending: PendingComment[],
): Map<string, number> {
  const out = new Map<string, number>();
  for (const [path, list] of threads) {
    out.set(
      path,
      list.reduce((n, t) => n + 1 + t.replies.length, 0),
    );
  }
  for (const p of pending) out.set(p.path, (out.get(p.path) ?? 0) + 1);
  return out;
}

/** The commented lines of a diff, as text: a suggestion starts from these. */
export function linesInAnchor(hunks: DiffHunk[], a: LineAnchor): string[] {
  const hunk = hunks.find((h) => canCommentOn(commentableLines([h]), a));
  if (!hunk) return [];
  const at = (side: DiffSide, line: number) =>
    hunk.lines.findIndex((l) => (side === "LEFT" ? l.oldNum : l.newNum) === line);
  const end = at(a.side, a.line);
  const start = a.startLine == null ? end : at(a.startSide ?? a.side, a.startLine);
  return hunk.lines
    .slice(Math.min(start, end), Math.max(start, end) + 1)
    .filter((l) => (a.side === "LEFT" ? l.kind !== "add" : l.kind !== "del"))
    .map((l) => l.content);
}
