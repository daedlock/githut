import { expect, mock, test } from "bun:test";
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import type { Field, Item, ProjectMeta, View } from "./types";

// Each setItemField call resolves (or rejects) when the test says so; the
// re-read returns whatever the "server" holds at that moment.
let server: string | null = "todo";
const calls: {
  id: string;
  field: string;
  value: string | null;
  resolve: () => void;
  reject: () => void;
}[] = [];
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
  addDraft: write("addDraft", () => item("draft", null)),
  createIssue: write("createIssue", () => "c-new"),
  updateView: write("updateView"),
  deleteView: write("deleteView"),
  updateProject: write("updateProject"),
};
/** Pages of the item list, answered when the test says so. */
const pages: ((items: Item[], hasNextPage?: boolean) => void)[] = [];
let rereadFails = false;
mock.module("./api", () => ({
  ...real,
  setItemField: (_p: string, id: string, f: Field, v: { optionId: string } | null) =>
    new Promise<void>((resolve, reject) => {
      calls.push({
        id,
        field: f.id,
        value: v?.optionId ?? null,
        resolve: () => {
          server = v?.optionId ?? null;
          resolve();
        },
        reject: () => reject(new Error("rejected")),
      });
    }),
  fetchItem: async (id: string) => {
    if (rereadFails) throw new Error("offline");
    return item(id, server);
  },
  fetchItemsPage: () =>
    new Promise((resolve) =>
      pages.push((items, hasNextPage = false) =>
        resolve({ items, totalCount: items.length, hasNextPage, endCursor: "next" }),
      ),
    ),
  ...writes,
}));
const {
  archiveWrite,
  createItem,
  editLabels,
  failedIds,
  lastOther,
  moveWrite,
  putBack,
  removeViewWrite,
  removeWrite,
  reorder,
  setFieldWrite,
  undoOf,
  updateContentWrite,
  updateProjectWrite,
  updateViewWrite,
} = await import("./mutations");
const { itemsQuery, projectKeys } = await import("./queries");
const { writesSettled } = await import("./writeQueue");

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

test("an archived item stays moved when GitHub's list is still the old one", async () => {
  fail = () => false;
  const [a, b] = [issue("lag-a"), issue("lag-b")];
  const qc = seed([a, b]);
  qc.setQueryData(projectKeys.items("P", true), { items: [], totalCount: 0, complete: true });
  const undo = await archiveWrite(qc, "P", ["lag-a"]);
  const archived = () =>
    qc.getQueryData<{ items: Item[] }>(projectKeys.items("P", true))!.items.map((i) => i.id);
  expect(archived()).toEqual(["lag-a"]);
  const refresh = async (on: boolean, answer: Item[]) => {
    pages.length = 0;
    const read = qc.fetchQuery(itemsQuery(qc, "P", on));
    await tick();
    pages[0]!(answer);
    return (await read).items.map((i) => i.id);
  };
  expect(await refresh(false, [a, b])).toEqual(["lag-b"]);
  expect(await refresh(true, [])).toEqual(["lag-a"]);
  await undo();
  expect(archived()).toEqual([]);
  expect(await refresh(false, [b])).toContain("lag-a");
  expect(await refresh(true, [a])).toEqual([]);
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

// ─── Partial batches ────────────────────────────────────────────────────────

const ids = (qc: QueryClient) => list(qc).map((i) => i.id);

test("a partly failed remove names what is left and undoes only what went", async () => {
  const qc = seed([issue("a"), issue("b"), issue("c")]);
  fail = (name, args) => name === "remove" && args[1] === "b";
  const error = await removeWrite(qc, "P", ["a", "b"]).catch((e) => e);
  expect(failedIds(error)).toEqual(["b"]);
  expect(ids(qc)).toEqual(["b", "c"]);
  await undoOf(error)!();
  expect(log.filter(([name]) => name === "add")).toEqual([["add", "P", "c-a"]]);
});

test("a remove that fails outright offers no undo", async () => {
  const qc = seed([issue("a")]);
  fail = () => true;
  const error = await removeWrite(qc, "P", ["a"]).catch((e) => e);
  expect(failedIds(error)).toEqual(["a"]);
  expect(undoOf(error)).toBeUndefined();
});

test("a remove from outside the project page restores the values it was given", async () => {
  const qc = new QueryClient();
  log.length = 0;
  calls.length = 0;
  fail = () => false;
  const loaded = issue("b", {}, { status: { kind: "option", optionId: "todo" } });
  const undone = (await removeWrite(qc, "P", ["b"], { items: [loaded], fields: [field] }))!();
  await tick();
  expect(calls.map((c) => [c.id, c.value])).toEqual([["new-c-b", "todo"]]);
  calls[0]!.resolve();
  await undone;
  // Its place isn't known without the list.
  expect(log.some(([name]) => name === "move")).toBe(false);
});

test("a created item counts as created when reading it back fails", async () => {
  const qc = seed([]);
  rereadFails = true;
  const id = await createItem(qc, {
    projectId: "P",
    title: "New",
    destination: { kind: "issue", repo: "o/r" },
    values: [],
  }).finally(() => {
    rereadFails = false;
  });
  expect(id).toBe("new-c-new");
  expect(qc.getQueryState(projectKeys.items("P"))?.isInvalidated).toBe(true);
});

// ─── Order ──────────────────────────────────────────────────────────────────

test("reorder leaves the list alone when the item above is missing or the item itself", () => {
  const items = [issue("a"), issue("b"), issue("c")];
  expect(reorder(items, "c", "c")).toBe(items);
  expect(reorder(items, "b", "gone")).toBe(items);
  expect(reorder(items, "c", null).map((i) => i.id)).toEqual(["c", "a", "b"]);
});

test("moving to the end goes after the last other item, or nowhere", () => {
  const items = [issue("a"), issue("b")];
  expect(lastOther(items, "a")).toBe("b");
  expect(lastOther(items, "b")).toBeNull();
  expect(lastOther([], "a")).toBeNull();
});

test("a failed move puts just that item back", async () => {
  const qc = seed([issue("a"), issue("b"), issue("c")]);
  fail = (_, args) => args[1] === "a";
  const failed = moveWrite(qc, "P", "a", "c");
  const moved = moveWrite(qc, "P", "c", "b");
  await expect(failed).rejects.toThrow();
  await moved;
  expect(ids(qc)).toEqual(["a", "b", "c"]);
});

// ─── Overlapping writes ─────────────────────────────────────────────────────

const option = (optionId: string) => ({ kind: "option", optionId }) as const;
const priority: Field = { id: "priority", name: "Priority", dataType: "SINGLE_SELECT" };

test("writes to one item go out one at a time, other items don't wait", async () => {
  const qc = seed([issue("q1"), issue("q2")]);
  calls.length = 0;
  const a = setFieldWrite(qc, "P", ["q1"], field, option("review"));
  const b = setFieldWrite(qc, "P", ["q1"], priority, option("p0"));
  const c = setFieldWrite(qc, "P", ["q2"], field, option("done"));
  expect(calls.map((x) => [x.id, x.field])).toEqual([
    ["q1", "status"],
    ["q2", "status"],
  ]);
  calls[0]!.resolve();
  await a;
  await tick();
  expect(calls[2]).toMatchObject({ id: "q1", field: "priority" });
  for (const x of calls.slice(1)) x.resolve();
  await Promise.all([b, c]);
});

test("a failed field write reverts that field only", async () => {
  const qc = seed([issue("f1", {}, { status: option("todo"), priority: option("p2") })]);
  calls.length = 0;
  const a = setFieldWrite(qc, "P", ["f1"], field, option("done"));
  const b = setFieldWrite(qc, "P", ["f1"], priority, option("p0"));
  calls[0]!.reject();
  await expect(a).rejects.toThrow();
  expect(list(qc)[0]!.values).toEqual({ status: option("todo"), priority: option("p0") });
  await tick();
  calls[1]!.resolve();
  await b;
});

test("a failed newer write goes back to what the earlier one saved", async () => {
  const qc = seed([issue("f2", {}, { status: option("todo") })]);
  calls.length = 0;
  const a = setFieldWrite(qc, "P", ["f2"], field, option("review"));
  const b = setFieldWrite(qc, "P", ["f2"], field, option("done"));
  calls[0]!.resolve();
  await a;
  await tick();
  calls[1]!.reject();
  await expect(b).rejects.toThrow();
  expect(list(qc)[0]!.values.status).toEqual(option("review"));
});

// ─── Refreshes ──────────────────────────────────────────────────────────────

test("a refresh under way never lands over an edit, and runs again once it is saved", async () => {
  const qc = seed([issue("r1", {}, { status: option("todo") })]);
  calls.length = 0;
  pages.length = 0;
  const unsubscribe = new QueryObserver(qc, itemsQuery(qc, "P")).subscribe(() => {});
  await tick();
  expect(pages).toHaveLength(1);
  const edit = setFieldWrite(qc, "P", ["r1"], field, option("done"));
  pages[0]!([issue("r1", {}, { status: option("todo") })], true);
  await tick();
  expect(list(qc)[0]!.values.status).toEqual(option("done"));
  expect(pages).toHaveLength(1);
  server = "done";
  calls[0]!.resolve();
  await edit;
  // One reload after the quiet period, not one per edit.
  await Bun.sleep(1600);
  expect(pages).toHaveLength(2);
  pages[1]!([issue("r1", {}, { status: option("done") }), issue("r2")]);
  await tick();
  expect(ids(qc)).toEqual(["r1", "r2"]);
  unsubscribe();
});

test("a cancelled refresh keeps edits made while it was loading", async () => {
  const qc = seed([issue("k1", { labels: [label("a")] })]);
  pages.length = 0;
  const unsubscribe = new QueryObserver(qc, itemsQuery(qc, "P")).subscribe(() => {});
  await tick();
  // Something else wrote to the cache after the fetch began.
  qc.setQueryData(projectKeys.items("P"), {
    items: [issue("k0"), ...list(qc)],
    totalCount: 2,
    complete: true,
  });
  await editLabels(qc, list(qc)[1]!.content, [label("b")], []);
  await tick();
  expect(ids(qc)).toEqual(["k0", "k1"]);
  expect(list(qc)[1]!.content.labels.map((l) => l.name)).toEqual(["a", "b"]);
  unsubscribe();
});

test("a refresh waits for the writes in flight", async () => {
  const qc = seed([issue("w1")]);
  calls.length = 0;
  const edit = setFieldWrite(qc, "P", ["w1"], field, option("done"));
  let settled = false;
  const waiting = writesSettled(qc, "P").then(() => {
    settled = true;
  });
  await tick();
  expect(settled).toBe(false);
  calls[0]!.resolve();
  await edit;
  await waiting;
  expect(settled).toBe(true);
});

// ─── Views and project ──────────────────────────────────────────────────────

const metaKey = projectKeys.meta("users", "x", 1);
const view = (id: string) =>
  ({ id, name: id, filter: null, visibleFieldIds: [] }) as unknown as View;
function seedMeta() {
  const qc = seed([]);
  qc.setQueryData(metaKey, {
    id: "P",
    title: "Old",
    public: false,
    views: [view("v1"), view("v2")],
  });
  return qc;
}
const meta = (qc: QueryClient) => qc.getQueryData<ProjectMeta>(metaKey)!;

test("a failed view edit reverts its own keys and leaves the rest", async () => {
  const qc = seedMeta();
  fail = (name, args) => name === "updateView" && "name" in (args[1] as object);
  const rename = updateViewWrite(qc, metaKey, "v1", { name: "New" });
  const filter = updateViewWrite(qc, metaKey, "v1", { filter: "is:open" });
  const other = updateViewWrite(qc, metaKey, "v2", { filter: "is:closed" });
  await expect(rename).rejects.toThrow();
  await Promise.all([filter, other]);
  expect(meta(qc).views).toMatchObject([
    { name: "v1", filter: "is:open" },
    { name: "v2", filter: "is:closed" },
  ]);
});

test("a failed project edit reverts its own keys and leaves the rest", async () => {
  const qc = seedMeta();
  fail = (name, args) => name === "updateProject" && "title" in (args[1] as object);
  const rename = updateProjectWrite(qc, metaKey, "P", { title: "New" });
  const publish = updateProjectWrite(qc, metaKey, "P", { public: true });
  await expect(rename).rejects.toThrow();
  await publish;
  expect(meta(qc)).toMatchObject({ title: "Old", public: true });
});

test("a view GitHub won't delete returns to its place", async () => {
  const qc = seedMeta();
  fail = (name) => name === "deleteView";
  const removed = removeViewWrite(qc, metaKey, "v1");
  expect(meta(qc).views.map((v) => v.id)).toEqual(["v2"]);
  await expect(removed).rejects.toThrow();
  expect(meta(qc).views.map((v) => v.id)).toEqual(["v1", "v2"]);
});
