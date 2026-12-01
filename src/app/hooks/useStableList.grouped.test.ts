import { expect, test } from "bun:test";
import { groupedHold } from "./useStableList";

type Row = { id: number; v?: string };
type Group = { key: string; items: Row[] };
const s = groupedHold<Row, Group>((r) => r.id);
const keys = (groups: Group[]) =>
  groups.map((g) => `${g.key}:${g.items.map((r) => r.id).join(",")}`);

const held: Group[] = [
  { key: "todo", items: [{ id: 1 }, { id: 2 }] },
  { key: "done", items: [{ id: 3 }] },
];
// A teammate moved 2 from todo to done.
const incoming: Group[] = [
  { key: "todo", items: [{ id: 1 }] },
  { key: "done", items: [{ id: 2, v: "moved" }, { id: 3 }] },
];

test("a row moved between groups while held never renders twice", () => {
  const out = s.hold(held, incoming);
  expect(keys(out)).toEqual(["todo:1,2", "done:3"]);
  // Its data refreshes in place.
  expect(out[0]!.items[1]!.v).toBe("moved");
});

test("rebase moves your own edit to its new group at once", () => {
  expect(keys(s.rebase(held, incoming, new Set([2])))).toEqual(["todo:1", "done:2,3"]);
});

test("keepPins holds a pinned row in its displayed group after release", () => {
  const filteredOut: Group[] = [
    { key: "todo", items: [{ id: 1 }] },
    { key: "done", items: [{ id: 3 }] },
  ];
  expect(keys(s.keepPins(held, filteredOut, new Set([2])))).toEqual(["todo:1,2", "done:3"]);
  expect(keys(s.keepPins(held, filteredOut, new Set()))).toEqual(["todo:1", "done:3"]);
});

test("a commit made before its write lands still moves the row (render-time rebase)", () => {
  // useStableList renders rebase(hold(rows, incoming), incoming, commits): the
  // commit is recorded first, the optimistic write arrives as `incoming` after.
  const commits = new Set([2]);
  const beforeWrite = s.rebase(s.hold(held, held), held, commits);
  expect(keys(beforeWrite)).toEqual(["todo:1,2", "done:3"]);
  const afterWrite = s.rebase(s.hold(held, incoming), incoming, commits);
  expect(keys(afterWrite)).toEqual(["todo:1", "done:2,3"]);
});

test("unpinning while held drops a row that left the view (no hole until pointerleave)", () => {
  const filteredOut: Group[] = [
    { key: "todo", items: [{ id: 1 }] },
    { key: "done", items: [{ id: 3 }] },
  ];
  // useStableList's unpin in held mode: rows = rebase(displayed, incoming, released).
  const rows = s.rebase(held, filteredOut, new Set([2]));
  expect(keys(rows)).toEqual(["todo:1", "done:3"]);
  expect(keys(s.hold(rows, filteredOut))).toEqual(["todo:1", "done:3"]);
});
