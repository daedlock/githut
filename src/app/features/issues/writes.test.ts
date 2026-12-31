import { beforeEach, describe, expect, test } from "bun:test";
import { QueryClient } from "@tanstack/react-query";
import { issueKeys } from "./keys";
import type { RepoIssue } from "./schemas";
import { issueSearchSchema, resolveListFilters } from "./search";
import { testIssue } from "./testIssue";
import {
  applyWrites,
  COUNT_LAG_MS,
  countDelta,
  patchIssue,
  type RecentWrite,
  SEARCH_LAG_MS,
  useRecentWrites,
} from "./writes";

const open = resolveListFilters(issueSearchSchema.parse({}));
const closed = resolveListFilters(issueSearchSchema.parse({ state: "closed" }));
const numbers = (rows: RepoIssue[]) => rows.map((i) => i.number);
const writes = (...list: Omit<RecentWrite, "at">[]) =>
  new Map(list.map((w) => [w.issue.number, { ...w, at: 1000 }]));
const at = { fetchedAt: 1000, complete: true };

describe("patchIssue", () => {
  beforeEach(() => useRecentWrites.setState({ repos: {} }));

  test("rolls back its own fields and keeps a later write's", () => {
    const qc = new QueryClient();
    const key = issueKeys.detail("o", "r", 1);
    qc.setQueryData(key, testIssue(1));
    const undoTitle = patchIssue(qc, "o", "r", 1, (i) => ({ ...i, title: "New" }));
    patchIssue(qc, "o", "r", 1, (i) => ({ ...i, state: "closed" }));
    expect(qc.getQueryData<RepoIssue>(key)).toMatchObject({ title: "New", state: "closed" });
    undoTitle();
    expect(qc.getQueryData<RepoIssue>(key)).toMatchObject({ title: "Issue 1", state: "closed" });
  });
  test("rolls back lists too, which the cache copies on the way in", () => {
    const qc = new QueryClient();
    const key = issueKeys.detail("o", "r", 1);
    qc.setQueryData(key, testIssue(1));
    const labels = [{ id: 1, name: "bug", color: "f00" }] as RepoIssue["labels"];
    const undo = patchIssue(qc, "o", "r", 1, (i) => ({ ...i, labels }));
    expect(qc.getQueryData<RepoIssue>(key)?.labels).toHaveLength(1);
    undo();
    expect(qc.getQueryData<RepoIssue>(key)?.labels).toEqual([]);
  });
  test("does nothing for an issue it has never seen", () => {
    expect(() => patchIssue(new QueryClient(), "o", "r", 9, (i) => i)()).not.toThrow();
  });
});

describe("applyWrites", () => {
  const rows = [testIssue(3), testIssue(2), testIssue(1)];

  test("a closed issue leaves the open list and joins the closed one", () => {
    const write = writes({ issue: testIssue(2, { state: "closed" }), before: testIssue(2) });
    expect(numbers(applyWrites(rows, write, open, at))).toEqual([3, 1]);
    expect(numbers(applyWrites([testIssue(4)], write, closed, at))).toEqual([4, 2]);
  });
  test("a new issue shows in order, or not at all past the loaded rows", () => {
    expect(
      numbers(applyWrites(rows, writes({ issue: testIssue(4), before: null }), open, at)),
    ).toEqual([4, 3, 2, 1]);
    const old = writes({ issue: testIssue(0), before: null });
    expect(numbers(applyWrites(rows, old, open, { ...at, complete: false }))).toEqual([3, 2, 1]);
  });
  test("steps aside once search has caught up, or has something newer", () => {
    const write = writes({ issue: testIssue(2, { state: "closed" }), before: testIssue(2) });
    expect(applyWrites(rows, write, open, { ...at, fetchedAt: 1000 + SEARCH_LAG_MS })).toBe(rows);
    const newer = [testIssue(2, { updated_at: "2027-01-01T00:00:00Z" })];
    expect(applyWrites(newer, write, open, at)).toEqual(newer);
  });
});

test("counts move with writes until search counts them itself", () => {
  const write = writes({ issue: testIssue(2, { state: "closed" }), before: testIssue(2) });
  const early = { fetchedAt: 1000 };
  expect(countDelta(write, open, "open", early)).toBe(-1);
  expect(countDelta(write, open, "closed", early)).toBe(1);
  expect(countDelta(write, open, "open", { fetchedAt: 1000 + COUNT_LAG_MS })).toBe(0);
});
