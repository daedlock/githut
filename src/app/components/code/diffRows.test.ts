import { describe, expect, test } from "bun:test";
import { buildDiffRows, type DiffRowModel, gapsOf, revealGap } from "./diffRows";
import { parseUnifiedDiff } from "./parseDiff";

const PATCH = `@@ -5,3 +5,4 @@ fn a
 l5
-old6
+new6
+new7
 l7
@@ -40,7 +41,7 @@ fn b
 l40
 l41
 l42
-old43
+new43
 l44
 l45
 l46`;
const hunks = parseUnifiedDiff(PATCH);
const file = Array.from({ length: 60 }, (_, i) => `n${i + 1}`);

const summary = (rows: DiffRowModel[]) =>
  rows.map((r) =>
    r.type === "gap" ? `gap ${r.hidden}` : `${r.left?.num ?? "-"}/${r.right?.num ?? "-"}`,
  );

describe("gaps", () => {
  test("sit before, between and after hunks", () => {
    const gaps = gapsOf(hunks, true, 60);
    expect(gaps.map((g) => [g.start, g.end, g.offset])).toEqual([
      [1, 4, 0],
      [9, 40, 1],
      [48, 60, 1],
    ]);
  });

  test("none after a hunk that reaches the end of the file", () => {
    const [last] = parseUnifiedDiff("@@ -1,2 +1,2 @@\n-a\n+b\n c").slice(-1);
    expect(gapsOf([last!], true)).toEqual([]);
  });

  test("a hunk that only deletes is numbered by the line before it", () => {
    const deleted = parseUnifiedDiff("@@ -5,2 +4,0 @@\n-a\n-b");
    expect(gapsOf(deleted, true)[0]).toMatchObject({ start: 1, end: 4 });
  });
});

describe("rows", () => {
  test("unified keeps deletes and adds apart; split pairs them", () => {
    const gaps = gapsOf(hunks, false);
    const build = (split: boolean) =>
      summary(buildDiffRows({ hunks, gaps, expansion: {}, fileLines: null, split }));
    expect(build(false).slice(0, 7)).toEqual([
      "gap 4",
      "5/5",
      "6/-",
      "-/6",
      "-/7",
      "7/8",
      "gap 32",
    ]);
    expect(build(true).slice(0, 6)).toEqual(["gap 4", "5/5", "6/6", "-/7", "7/8", "gap 32"]);
  });

  test("revealed lines carry both numbers and close the gap", () => {
    const gaps = gapsOf(hunks, true, 60);
    const middle = gaps[1]!;
    const some = buildDiffRows({
      hunks,
      gaps,
      expansion: { 1: revealGap(middle, undefined, "above", 20) },
      fileLines: file,
      split: false,
    });
    expect(summary(some)).toContain("8/9");
    expect(summary(some)).toContain("gap 12");
    const all = buildDiffRows({
      hunks,
      gaps,
      expansion: { 1: revealGap(middle, { above: 20, below: 5 }, "all", 20) },
      fileLines: file,
      split: false,
    });
    expect(summary(all).filter((r) => r.startsWith("gap"))).toEqual(["gap 4", "gap 13"]);
    expect(new Set(all.map((r) => r.key)).size).toBe(all.length);
  });
});
