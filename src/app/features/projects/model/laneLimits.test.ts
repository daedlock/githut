import { expect, test } from "bun:test";
import { withLimit } from "./laneLimits";

test("a lane limit is set per view and leaves the others alone", () => {
  const a = withLimit({}, "v1", "todo", 3);
  const b = withLimit(a, "v1", "doing", 5);
  expect(withLimit(b, "v2", "todo", 1)).toEqual({ v1: { todo: 3, doing: 5 }, v2: { todo: 1 } });
});

test("null, zero and fractions remove the limit", () => {
  const start = { v: { a: 3 } };
  for (const n of [null, 0, -1, 2.5]) expect(withLimit(start, "v", "a", n)).toEqual({ v: {} });
  expect(start).toEqual({ v: { a: 3 } });
});
