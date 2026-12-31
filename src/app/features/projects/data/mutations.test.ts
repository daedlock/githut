import { expect, mock, test } from "bun:test";
import { QueryClient } from "@tanstack/react-query";
import type { Field, Item } from "./types";

// Each setItemField call resolves (or rejects) when the test says so; the
// re-read returns whatever the "server" holds at that moment.
let server: string | null = "todo";
const calls: { value: string | null; resolve: () => void; reject: () => void }[] = [];
const real = await import("./api");
/** Stand-ins for the other writes: each logs its arguments and fails when `fail` says so. */
const log: unknown[][] = [];
let fail: (name: string, args: unknown[]) => boolean = () => false;
const write =
  (name: string, result: (args: unknown[]) => unknown = () => undefined) =>
  async (...args: unknown[]) => {
    log.push([name, ...args]);
    if (fail(name, args)) throw new Error(`${name} rejected`);
    return result(args);
  };
const writes = {
  setLabels: write("setLabels", () => undefined),
  archiveItem: write("archive"),
  removeItem: write("remove"),
  addExisting: write("add", ([, contentId]) => `new-${contentId}`),
  moveItem: write("move"),
  updateIssue: write("updateIssue"),
};
mock.module("./api", () => ({
  ...real,
  setItemField: (_p: string, _i: string, _f: Field, v: { optionId: string } | null) =>
    new Promise<void>((resolve, reject) => {
      calls.push({
        value: v?.optionId ?? null,
        resolve: () => {
          server = v?.optionId ?? null;
          resolve();
        },
        reject: () => reject(new Error("rejected")),
      });
    }),
  fetchItem: async (id: string) => item(id, server),
  ...writes,
}));
const { archiveWrite, editLabels, putBack, removeWrite, setFieldWrite, updateContentWrite } =
  await import("./mutations");
const { projectKeys } = await import("./queries");

const field: Field = { id: "status", name: "Status", dataType: "SINGLE_SELECT" };
function item(id: string, optionId: string | null): Item {
  return {
    id,
    key: 1,
    values: optionId ? { status: { kind: "option", optionId } } : {},
    content: { type: "DraftIssue", id: "c1", title: "t" },
  } as unknown as Item;
}
const status = (qc: QueryClient) => {
  const v = qc.getQueryData<{ items: Item[] }>(projectKeys.items("P"))?.items[0]?.values.status;
  return v?.kind === "option" ? v.optionId : null;
};
const tick = () => new Promise((r) => setTimeout(r, 0));

test("an earlier write's re-read never lands over a newer optimistic value", async () => {
  server = "todo";
  calls.length = 0;
  const qc = new QueryClient();
  qc.setQueryData(projectKeys.items("P"), {
    items: [item("I1", "todo")],
    totalCount: 1,
    complete: true,
  });
  const first = setFieldWrite(qc, "P", ["I1"], field, { kind: "option", optionId: "review" });
  const second = setFieldWrite(qc, "P", ["I1"], field, { kind: "option", optionId: "done" });
  expect(status(qc)).toBe("done");
  calls[0]!.resolve(); // the first write lands; its re-read sees "review"
  await first;
  await tick();
  expect(status(qc)).toBe("done");
  calls[1]!.resolve();
  await second;
  await tick();
  expect(status(qc)).toBe("done");
});

test("a failed earlier write doesn't revert a newer one", async () => {
  server = "todo";
  calls.length = 0;
  const qc = new QueryClient();
  qc.setQueryData(projectKeys.items("P"), {
    items: [item("I1", "todo")],
    totalCount: 1,
    complete: true,
  });
  const first = setFieldWrite(qc, "P", ["I1"], field, { kind: "option", optionId: "review" });
  const second = setFieldWrite(qc, "P", ["I1"], field, { kind: "option", optionId: "done" });
  calls[0]!.reject();
  await expect(first).rejects.toThrow();
  expect(status(qc)).toBe("done");
  calls[1]!.resolve();
  await second;
  await tick();
  expect(status(qc)).toBe("done");
});

test("a lone failed write reverts", async () => {
  server = "todo";
  calls.length = 0;
  const qc = new QueryClient();
  qc.setQueryData(projectKeys.items("P"), {
    items: [item("I2", "todo")],
    totalCount: 1,
    complete: true,
  });
  const only = setFieldWrite(qc, "P", ["I2"], field, { kind: "option", optionId: "review" });
  calls[0]!.reject();
  await expect(only).rejects.toThrow();
  expect(status(qc)).toBe("todo");
});

// ─── Sets, membership, content ──────────────────────────────────────────────

const label = (name: string) => ({ id: name, name, color: "ededed" });
function issue(id: string, over: object = {}, values: Item["values"] = {}): Item {
  return {
    id,
    values,
    content: {
      type: "Issue",
      id: `c-${id}`,
      number: 1,
      title: "t",
      state: "OPEN",
      stateReason: null,
      labels: [],
      moreLabels: 0,
      assignees: [],
      ...over,
    },
  } as unknown as Item;
}
function seed(items: Item[]) {
  log.length = 0;
  fail = () => false;
  const qc = new QueryClient();
  qc.setQueryData(projectKeys.items("P"), { items, totalCount: items.length, complete: true });
  return qc;
}
const list = (qc: QueryClient) =>
  qc.getQueryData<{ items: Item[] }>(projectKeys.items("P"))?.items ?? [];
const names = (qc: QueryClient) => list(qc)[0]!.content.labels.map((l) => l.name);

test("label edits send only the difference, so labels we hadn't loaded survive", async () => {
  const it = issue("I", { labels: [label("a"), label("b")], moreLabels: 12 });
  const qc = seed([it]);
  await editLabels(qc, it.content, [label("c")], [label("a")]);
  expect(log).toEqual([["setLabels", it.content, ["c"], ["a"]]]);
  expect(names(qc)).toEqual(["b", "c"]);
});

test("a failed label edit rolls back only what it changed", async () => {
  const it = issue("I", { labels: [label("a")] });
  const qc = seed([it]);
  fail = (n) => n === "setLabels";
  // "a" was already there: rolling back must not take it away.
  await expect(editLabels(qc, it.content, [label("a"), label("b")], [])).rejects.toThrow();
  expect(names(qc)).toEqual(["a"]);
});

test("undoing a label edit keeps labels the issue already had", async () => {
  const it = issue("I", { labels: [label("a")] });
  const qc = seed([it]);
  const undo = await editLabels(qc, it.content, [label("a"), label("b")], []);
  await undo();
  expect(log[1]!.slice(2)).toEqual([[], ["b"]]);
  expect(names(qc)).toEqual(["a"]);
});

test("putBack returns items next to their old neighbours", () => {
  const [a, b, c, d] = ["a", "b", "c", "d"].map((x) => issue(x)) as [Item, Item, Item, Item];
  const back = putBack([d, a], [a, b, c, d], new Set(["b", "c"]));
  expect(back.map((i) => i.id)).toEqual(["d", "a", "b", "c"]);
});

test("archiving some of a batch keeps the refused ones in place", async () => {
  const qc = seed([issue("a"), issue("b"), issue("c")]);
  fail = (_, args) => args[1] === "b";
  await expect(archiveWrite(qc, "P", ["a", "b"])).rejects.toMatchObject({ failed: ["b"] });
  expect(list(qc).map((i) => i.id)).toEqual(["b", "c"]);
});

test("a failed remove puts the item back where it was", async () => {
  const qc = seed([issue("a"), issue("b"), issue("c")]);
  fail = () => true;
  await expect(removeWrite(qc, "P", ["b"])).rejects.toThrow();
  expect(list(qc).map((i) => i.id)).toEqual(["a", "b", "c"]);
});

test("undoing a remove restores field values and position", async () => {
  const qc = seed([issue("a"), issue("b", {}, { status: { kind: "option", optionId: "todo" } })]);
  qc.setQueryData(projectKeys.meta("users", "x", 1), { id: "P", fields: [field] });
  calls.length = 0;
  const undo = await removeWrite(qc, "P", ["b"]);
  const undone = undo!();
  await tick();
  expect(calls.map((c) => c.value)).toEqual(["todo"]);
  calls[0]!.resolve();
  await undone;
  expect(log).toContainEqual(["add", "P", "c-b"]);
  expect(log).toContainEqual(["move", "P", "new-c-b", "a"]);
});

test("undoing a remove says which values didn't come back", async () => {
  const qc = seed([issue("b", {}, { status: { kind: "option", optionId: "todo" } })]);
  qc.setQueryData(projectKeys.meta("users", "x", 1), { id: "P", fields: [field] });
  calls.length = 0;
  const undone = (await removeWrite(qc, "P", ["b"]))!();
  await tick();
  calls[0]!.reject();
  await expect(undone).rejects.toThrow(/without Status/);
});

test("removed drafts offer no undo: GitHub deletes them", async () => {
  const qc = seed([issue("d", { type: "DraftIssue" })]);
  expect(await removeWrite(qc, "P", ["d"])).toBeUndefined();
});

test("a failed close reopens the issue in the cache", async () => {
  const it = issue("I");
  const qc = seed([it]);
  fail = (n) => n === "updateIssue";
  const done = updateContentWrite(qc, it.content, { state: "closed", stateReason: "not_planned" });
  expect(list(qc)[0]!.content).toMatchObject({ state: "CLOSED", stateReason: "NOT_PLANNED" });
  await expect(done).rejects.toThrow();
  expect(list(qc)[0]!.content).toMatchObject({ state: "OPEN", stateReason: null });
});
