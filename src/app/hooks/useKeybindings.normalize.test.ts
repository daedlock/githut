import { expect, test } from "bun:test";
import { normalizeKey } from "./useKeybindings";

test("the Space key (e.key === ' ') normalizes to 'space'", () => {
  expect(normalizeKey(" ")).toBe("space");
  expect(normalizeKey("space")).toBe("space");
  expect(normalizeKey("Escape")).toBe("escape");
  expect(normalizeKey("ArrowRight")).toBe("arrowright");
});
