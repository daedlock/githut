import { beforeEach, describe, expect, test } from "bun:test";
import { QueryClient } from "@tanstack/react-query";
import { useAuthStore } from "@/app/stores/auth";
import { issueKeys } from "./keys";
import type { RepoIssue } from "./schemas";
import { issueSearchSchema, resolveListFilters } from "./search";
import { testIssue } from "./testIssue";
import {
  applyWrites,
  beginWrite,
  COUNT_LAG_MS,
  countDelta,
  type RecentWrite,
  readIssue,
  SEARCH_LAG_MS,
  takeTurn,
  useRecentWrites,
} from "./writes";

const open = resolveListFilters(issueSearchSchema.parse({}));
const closed = resolveListFilters(issueSearchSchema.parse({ state: "closed" }));
const numbers = (rows: RepoIssue[]) => rows.map((i) => i.number);
const writes = (...list: Omit<RecentWrite, "at">[]) =>
  new Map(list.map((w) => [w.issue.number, { ...w, at: 1000 }]));
const at = { fetchedAt: 1000, complete: true };

const KEY = issueKeys.detail("o", "r", 1);
const label = (name: string) => ({ id: name.length, name, color: "f00" });
const addLabel = (name: string) => (i: RepoIssue) =>
  ({ ...i, labels: [...i.labels.filter((l) => l.name !== name), label(name)] }) as RepoIssue;

describe("writes in flight", () => {
  let qc: QueryClient;
  const shown = () => qc.getQueryData<RepoIssue>(KEY)!;
  const names = () => shown().labels.map((l) => l.name);
  const begin = (change: (i: RepoIssue) => RepoIssue) => beginWrite(qc, "o", "r", 1, change);
  beforeEach(() => {
    useRecentWrites.setState({ repos: {} });
    qc = new QueryClient();
    qc.setQueryData(KEY, testIssue(1));
  });

  test("a failure puts back its own fields and keeps a later write's", () => {
    const title = begin((i) => ({ ...i, title: "New" }));
    const state = begin((i) => ({ ...i, state: "closed" }));
    expect(shown()).toMatchObject({ title: "New", state: "closed" });
    title.revert();
    expect(shown()).toMatchObject({ title: "Issue 1", state: "closed" });
    state.commit();
    expect(shown()).toMatchObject({ title: "Issue 1", state: "closed" });
  });
  test("an answer doesn't hide another write still in flight", () => {
    const title = begin((i) => ({ ...i, title: "New" }));
    const labels = begin(addLabel("bug"));
    // GitHub answers the first before it has heard of the second.
    title.commit(testIssue(1, { title: "New (tidied)" }));
    expect(shown().title).toBe("New (tidied)");
    expect(names()).toEqual(["bug"]);
    labels.revert();
    expect(shown().title).toBe("New (tidied)");
    expect(names()).toEqual([]);
  });
  test("an answer to a later write doesn't undo an earlier one", () => {
    const labels = begin(addLabel("bug"));
    begin((i) => ({ ...i, title: "New" })).commit(testIssue(1, { title: "New" }));
    expect(names()).toEqual(["bug"]);
    labels.commit();
    expect(names()).toEqual(["bug"]);
  });
  test("failures of the same field undo only themselves, in any order", () => {
    const one = begin(addLabel("one"));
    const two = begin(addLabel("two"));
    const three = begin(addLabel("three"));
    two.revert();
    expect(names()).toEqual(["one", "three"]);
    one.revert();
    expect(names()).toEqual(["three"]);
    three.revert();
    expect(names()).toEqual([]);
  });
  test("a failure leaves alone what a refetch has since brought", () => {
    const title = begin((i) => ({ ...i, title: "New" }));
    qc.setQueryData(KEY, testIssue(1, { title: "Someone else's" }));
    title.revert();
    expect(shown().title).toBe("Someone else's");
  });
  test("an issue it has never seen changes nothing until GitHub answers", () => {
    const empty = new QueryClient();
    const write = beginWrite(empty, "o", "r", 9, (i) => ({ ...i, title: "New" }));
    write.revert();
    expect(readIssue(empty, "o", "r", 9)).toBeUndefined();
    beginWrite(empty, "o", "r", 9, (i) => i).commit(testIssue(9));
    expect(readIssue(empty, "o", "r", 9)?.number).toBe(9);
  });
});

describe("takeTurn", () => {
  const deferred = () => Promise.withResolvers<void>();

  test("sends writes to one issue in the order they were made", async () => {
    const sent: string[] = [];
    const first = deferred();
    const a = takeTurn("o", "r", 1);
    const b = takeTurn("O", "R", 1);
    const other = takeTurn("o", "r", 2);
    const second = b(async () => void sent.push("b"));
    const firstDone = a(async () => {
      sent.push("a");
      await first.promise;
    });
    await other(async () => void sent.push("other"));
    expect(sent.toSorted()).toEqual(["a", "other"]);
    first.resolve();
    await Promise.all([firstDone, second]);
    expect(sent).toHaveLength(3);
    expect(sent.at(-1)).toBe("b");
  });
  test("a failure lets the next one through", async () => {
    const a = takeTurn("o", "r", 1);
    const b = takeTurn("o", "r", 1);
    const failed = a(() => Promise.reject(new Error("no")));
    expect(failed).rejects.toThrow("no");
    expect(await b(async () => "sent")).toBe("sent");
  });
  test("nothing queued by one account is sent by another", async () => {
    const turn = takeTurn("o", "r", 1);
    useAuthStore.setState({ token: "someone-else" });
    let sent = false;
    try {
      await turn(async () => {
        sent = true;
      });
    } catch (error) {
      expect(String(error)).toContain("sign-in changed");
    } finally {
      useAuthStore.setState({ token: null });
    }
    expect(sent).toBe(false);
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
