import { describe, expect, test } from "bun:test";
import { extrasFor, toggleTask } from "./plugins";

describe("task lists", () => {
  test("ticks only the task at the offset", () => {
    const source = "- [ ] one\n- [x] two\n  1. [ ] nested";
    expect(toggleTask(source, 0)).toBe("- [x] one\n- [x] two\n  1. [ ] nested");
    expect(toggleTask(source, 10)).toBe("- [ ] one\n- [ ] two\n  1. [ ] nested");
    expect(toggleTask(source, 22)).toBe("- [ ] one\n- [x] two\n  1. [x] nested");
  });

  test("leaves the source alone when no task is there", () => {
    expect(toggleTask("plain", 0)).toBe("plain");
  });
});

describe("on-demand plugins", () => {
  test("prices are not math", () => {
    expect(extrasFor("It costs $5 and $10, or $5/$10 a day")).toEqual([]);
    expect(extrasFor("so $a^2 + b^2$ holds")).toEqual(["math"]);
    expect(extrasFor("```math\nx\n```")).toEqual(["math"]);
  });

  test("emoji codes, but not times", () => {
    expect(extrasFor("ship it :rocket:")).toEqual(["emoji"]);
    expect(extrasFor("at 10:30 today")).toEqual([]);
  });
});
