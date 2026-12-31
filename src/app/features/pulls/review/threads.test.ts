import { describe, expect, test } from "bun:test";
import { parseUnifiedDiff } from "@/app/components/code/parseDiff";
import type { ReviewComment } from "@/app/features/pulls/schemas";
import type { PendingComment } from "@/app/features/pulls/stores/review";
import { outOfDate, remapPending, reviewPayload } from "./pending";
import {
  canCommentOn,
  commentableLines,
  describeLines,
  groupThreads,
  linesInAnchor,
  placeThreads,
  type ThreadMeta,
} from "./threads";

const comment = (id: number, over: Partial<ReviewComment> = {}) =>
  ({
    id,
    path: "a.ts",
    body: "",
    created_at: `2026-01-01T00:00:${String(id).padStart(2, "0")}Z`,
    line: 5,
    original_line: 5,
    side: "RIGHT",
    ...over,
  }) as ReviewComment;

const meta = (over: Partial<ThreadMeta>): ThreadMeta => ({
  threadId: "t",
  isOutdated: false,
  isFile: false,
  resolvedBy: null,
  canReply: true,
  canResolve: true,
  originalLine: null,
  originalStartLine: null,
  ...over,
});

const PATCH = "@@ -1,3 +1,4 @@\n a\n-b\n+B\n+B2\n c\n@@ -20,2 +21,2 @@\n x\n-y\n+Y";
const hunks = parseUnifiedDiff(PATCH);
const lines = commentableLines(hunks);

describe("groupThreads", () => {
  test("nested and orphaned replies land in one thread each", () => {
    const threads = groupThreads(
      [
        comment(1),
        comment(2, { in_reply_to_id: 1 }),
        comment(3, { in_reply_to_id: 2 }),
        comment(5, { in_reply_to_id: 99 }),
        comment(6, { in_reply_to_id: 99 }),
      ],
      undefined,
    ).get("a.ts")!;
    expect(threads.map((t) => [t.root.id, t.replies.map((r) => r.id)])).toEqual([
      [1, [2, 3]],
      [5, [6]],
    ]);
  });

  test("a reply cycle does not hang", () => {
    expect(
      groupThreads(
        [comment(1, { in_reply_to_id: 2 }), comment(2, { in_reply_to_id: 1 })],
        undefined,
      ).size,
    ).toBe(1);
  });

  test("anchors: line, range, outdated and file", () => {
    const at = (c: ReviewComment, m?: ThreadMeta) =>
      groupThreads([c], m && new Map([[c.id, m]])).get("a.ts")![0]!.anchor;
    expect(at(comment(1))).toEqual({ kind: "line", side: "RIGHT", line: 5 });
    expect(at(comment(1, { start_line: 3, start_side: "RIGHT" }))).toMatchObject({ startLine: 3 });
    expect(at(comment(1, { line: null }))).toMatchObject({ kind: "outdated", line: 5 });
    expect(at(comment(1), meta({ isOutdated: true, originalLine: 4 }))).toMatchObject({
      kind: "outdated",
      line: 4,
    });
    expect(at(comment(1, { line: null }), meta({ isFile: true }))).toEqual({ kind: "file" });
    expect(at(comment(1, { line: null, original_line: null }))).toEqual({ kind: "file" });
  });
});

test("placeThreads lists what the shown diff cannot place", () => {
  const threads = groupThreads(
    [
      comment(1, { line: 2 }),
      comment(2, { line: 12 }),
      comment(3, { line: 2, side: "LEFT" }),
      comment(4, { line: null }),
    ],
    undefined,
  ).get("a.ts")!;
  const all = placeThreads(threads, lines, { LEFT: true, RIGHT: true });
  expect([...all.byLine.keys()]).toEqual(["RIGHT:2", "LEFT:2"]);
  expect(all.onFile.map((t) => t.root.id)).toEqual([2, 4]);
  const range = placeThreads(threads, lines, { LEFT: false, RIGHT: true });
  expect(range.onFile.map((t) => t.root.id)).toEqual([2, 3, 4]);
});

test("a range must stay in one hunk", () => {
  expect(canCommentOn(lines, { side: "RIGHT", line: 3, startLine: 1 })).toBe(true);
  expect(canCommentOn(lines, { side: "RIGHT", line: 3, startLine: 2, startSide: "LEFT" })).toBe(
    true,
  );
  expect(canCommentOn(lines, { side: "RIGHT", line: 21, startLine: 1 })).toBe(false);
  expect(canCommentOn(lines, { side: "RIGHT", line: 12 })).toBe(false);
});

test("linesInAnchor takes only the commented side", () => {
  expect(linesInAnchor(hunks, { side: "RIGHT", line: 4, startLine: 1 })).toEqual([
    "a",
    "B",
    "B2",
    "c",
  ]);
  expect(linesInAnchor(hunks, { side: "LEFT", line: 2 })).toEqual(["b"]);
});

test("describeLines", () => {
  expect(describeLines({ side: "RIGHT", line: 4, startLine: 1 })).toBe("lines 1–4");
  expect(describeLines({ side: "LEFT", line: 2 })).toBe("old line 2");
});

describe("pending comments", () => {
  const pending = (over: Partial<PendingComment> = {}): PendingComment => ({
    id: -1,
    path: "a.ts",
    side: "RIGHT",
    line: 2,
    body: "hm",
    commitId: "old",
    ...over,
  });

  test("follow their line to the new head", () => {
    expect(remapPending(pending(), "new", "a\nB\n", "a\nx\nB\n", lines)).toEqual({
      commitId: "new",
      line: 3,
      startLine: undefined,
      stale: false,
    });
  });

  test("go stale when the line changed, left the diff, or the file is gone", () => {
    const stale = { commitId: "new", stale: true };
    expect(remapPending(pending(), "new", "a\nB\n", "a\nC\n", lines)).toEqual(stale);
    const pushedDown = `${"z\n".repeat(8)}a\nB\n`;
    expect(remapPending(pending(), "new", "a\nB\n", pushedDown, lines)).toEqual(stale);
    expect(remapPending(pending(), "new", "a\nB\n", null, lines)).toEqual(stale);
  });

  test("left-side and file comments stay put", () => {
    expect(remapPending(pending({ side: "LEFT" }), "new", null, null, lines)).toMatchObject({
      line: 2,
      stale: false,
    });
    expect(
      remapPending(pending({ subjectType: "file", line: 0 }), "new", null, null, lines),
    ).toMatchObject({ stale: false });
  });

  test("outOfDate finds comments from another head", () => {
    expect(outOfDate([pending(), pending({ commitId: "new" })], "new")).toHaveLength(1);
  });

  test("payload keeps every comment, stale ones on the file with their quote", () => {
    const { lines: inline, files } = reviewPayload([
      pending(),
      pending({ startLine: 1, startSide: "RIGHT" }),
      pending({ subjectType: "file", line: 0, body: "whole file" }),
      pending({ stale: true, excerpt: "B" }),
    ]);
    expect(inline).toEqual([
      { path: "a.ts", body: "hm", line: 2, side: "RIGHT" },
      { path: "a.ts", body: "hm", line: 2, side: "RIGHT", start_line: 1, start_side: "RIGHT" },
    ]);
    expect(files[0]).toEqual({ path: "a.ts", body: "whole file" });
    expect(files[1]!.body).toBe("Line 2, before the latest push:\n````\nB\n````\n\nhm");
  });
});
