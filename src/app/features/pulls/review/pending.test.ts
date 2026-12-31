import { expect, test } from "bun:test";
import type { PendingComment } from "@/app/features/pulls/stores/review";
import { formatRange, parseRange } from "./data";
import { outOfDate, remapPending, reviewPayload } from "./pending";
import { commitSpan, rangeOf } from "./RangePicker";

const c: PendingComment = {
  id: -1,
  path: "a.ts",
  side: "RIGHT",
  line: 2,
  body: "Why?",
  commitId: "old",
  excerpt: "two",
};
const lines = new Map([1, 2, 3, 4].map((n) => [`RIGHT:${n}`, 0]));

test("a comment follows its line to the new head", () => {
  expect(remapPending(c, "new", "one\ntwo\n", "zero\none\ntwo\n", lines)).toEqual({
    commitId: "new",
    line: 3,
    startLine: undefined,
    stale: false,
  });
});

test("a comment whose line is gone, or left the diff, is kept as stale", () => {
  expect(remapPending(c, "new", "one\ntwo\n", "one\n2\n", lines).stale).toBe(true);
  expect(remapPending(c, "new", "one\ntwo\n", null, lines).stale).toBe(true);
  expect(remapPending(c, "new", "one\ntwo\n", "one\ntwo\n", new Map()).stale).toBe(true);
});

test("a stale comment is posted on the file and quotes its lines", () => {
  const { lines, files } = reviewPayload([{ ...c, stale: true }]);
  expect(lines).toEqual([]);
  expect(files[0]!.body).toContain("two");
  expect(files[0]!.body).toEndWith("Why?");
});

test("only comments from another head are out of date", () => {
  expect(outOfDate([c, { ...c, id: -2, commitId: "new" }], "new").map((x) => x.id)).toEqual([-1]);
});

test("a stale comment stays stale and keeps the commit it was written on", () => {
  const stale = { ...c, ...remapPending(c, "new", "one\ntwo\n", "one\n2\n", lines) };
  expect(stale).toMatchObject({ commitId: "old", line: 2, stale: true });
  expect(outOfDate([stale], "newer", "base")).toEqual([]);
});

test("a new base puts only old-side comments out of date", () => {
  const right = { ...c, commitId: "new", baseSha: "b1" };
  const left = { ...right, id: -2, side: "LEFT" as const };
  const file = { ...left, id: -3, subjectType: "file" as const };
  const range = { ...right, id: -4, startLine: 1, startSide: "LEFT" as const };
  const all = [right, left, file, range];
  expect(outOfDate(all, "new", "b2").map((x) => x.id)).toEqual([-2, -4]);
  expect(outOfDate(all, "new", "b1")).toEqual([]);
});

test("an old-side comment follows its line to the new merge base, or goes stale", () => {
  const left = { ...c, side: "LEFT" as const };
  const lines = new Map([1, 2, 3, 4].map((n) => [`LEFT:${n}`, 0]));
  const move = (oldText: string | null, newText: string | null) =>
    remapPending(left, "new", null, null, lines, { oldText, newText });
  expect(move("one\ntwo\n", "zero\none\ntwo\n")).toMatchObject({ line: 3, stale: false });
  expect(move("one\ntwo\n", "one\n2\n")).toEqual({ stale: true });
  expect(move(null, "one\ntwo\n")).toEqual({ stale: true });
});

test("ranges round-trip through the URL, and nonsense is no range", () => {
  const range = { base: "a".repeat(40), head: "b".repeat(40) };
  expect(parseRange(formatRange(range))).toEqual(range);
  expect(parseRange("main..HEAD")).toBeNull();
  expect(parseRange(undefined)).toBeNull();
});

test("picking commits starts the diff at the first one's parent, in either order", () => {
  const commits = ["1", "2", "3"].map((sha, i) => ({
    sha,
    parents: [{ sha: String(i) }],
  })) as unknown as Parameters<typeof rangeOf>[0];
  expect(rangeOf(commits, 1, 2)).toEqual({ base: "1", head: "3" });
  expect(rangeOf(commits, 2, 1)).toEqual({ base: "1", head: "3" });
  expect(commitSpan(commits, { base: "1", head: "3" })).toEqual({ from: 1, to: 2 });
  expect(commitSpan(commits, { base: "x", head: "3" })).toBeNull();
});
