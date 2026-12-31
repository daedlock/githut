import { expect, test } from "bun:test";
import { applyListEdit } from "./merge";

const a = { id: "a", name: "Todo", color: "GRAY" };
const b = { id: "b", name: "Doing", color: "BLUE" };
const c = { id: "c", name: "Done", color: "GREEN" };

test("keeps an option added on GitHub since the list was loaded", () => {
  expect(applyListEdit([a, b], [a, { ...b, name: "In progress" }], [a, b, c])).toEqual([
    a,
    { ...b, name: "In progress" },
    c,
  ]);
});

test("changes only what was edited", () => {
  const recoloured = { ...b, color: "RED" };
  expect(applyListEdit([a, b], [a, { ...b, name: "Started" }], [a, recoloured])).toEqual([
    a,
    { ...recoloured, name: "Started" },
  ]);
});

test("removes, reorders and adds", () => {
  const added = { id: "new:1", name: "Blocked", color: "RED" };
  expect(applyListEdit([a, b, c], [c, a, added], [a, b, c])).toEqual([c, a, added]);
});

test("drops an option that was deleted on GitHub meanwhile", () => {
  expect(applyListEdit([a, b], [b, a], [a])).toEqual([a]);
});
