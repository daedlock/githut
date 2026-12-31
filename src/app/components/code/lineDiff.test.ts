import { describe, expect, test } from "bun:test";
import { computePatch, hideWhitespaceChanges, mapLines, matchLines, splitLines } from "./lineDiff";
import { countChanges, parseUnifiedDiff } from "./parseDiff";

/** Rebuild the new file from the old one and a patch. */
function applyPatch(oldText: string, patch: string): string {
  const old = splitLines(oldText);
  const out: string[] = [];
  let cursor = 0;
  for (const hunk of parseUnifiedDiff(patch)) {
    const start = hunk.oldLines === 0 ? hunk.oldStart : hunk.oldStart - 1;
    out.push(...old.slice(cursor, start));
    cursor = start + hunk.oldLines;
    for (const l of hunk.lines) if (l.kind !== "del") out.push(l.content);
  }
  out.push(...old.slice(cursor));
  return out.join("\n");
}

describe("computePatch", () => {
  test("rebuilds the new file from random edits", () => {
    let seed = 7;
    const rand = (n: number) => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return seed % n;
    };
    for (let round = 0; round < 200; round++) {
      const old = Array.from({ length: rand(40) }, () => `l${rand(6)}`);
      const next = [...old];
      for (let e = rand(8); e > 0; e--) {
        next.splice(
          rand(next.length + 1),
          rand(3),
          ...Array.from({ length: rand(3) }, () => `n${rand(6)}`),
        );
      }
      const { patch, additions, deletions } = computePatch(old.join("\n"), next.join("\n"));
      expect(applyPatch(old.join("\n"), patch)).toBe(next.join("\n"));
      expect(countChanges(parseUnifiedDiff(patch))).toEqual({ additions, deletions });
    }
  });

  test("splits far-apart changes into hunks with three lines of context", () => {
    const old = Array.from({ length: 30 }, (_, i) => `line ${i + 1}`);
    const next = [...old];
    next[4] = "changed";
    next[24] = "changed too";
    const hunks = parseUnifiedDiff(computePatch(old.join("\n"), next.join("\n")).patch);
    expect(hunks.map((h) => [h.oldStart, h.oldLines])).toEqual([
      [2, 7],
      [22, 7],
    ]);
  });

  test("new and deleted files", () => {
    expect(computePatch("", "a\nb\n").patch).toBe("@@ -0,0 +1,2 @@\n+a\n+b");
    expect(computePatch("a\n", "").patch).toBe("@@ -1,1 +0,0 @@\n-a");
    expect(computePatch("a\n", "a\n").patch).toBe("");
  });

  test("unrelated large files end as a full replace, not a hang", () => {
    const old = Array.from({ length: 6000 }, (_, i) => `a${i}`).join("\n");
    const next = Array.from({ length: 6000 }, (_, i) => `b${i}`).join("\n");
    const result = computePatch(old, next);
    expect([result.additions, result.deletions]).toEqual([6000, 6000]);
  });
});

test("matchLines keeps the longest common part", () => {
  expect(
    matchLines(["a", "b", "c", "a", "b", "b", "a"], ["c", "b", "a", "b", "a", "c"]),
  ).toHaveLength(4);
});

describe("hideWhitespaceChanges", () => {
  test("reindented lines become context with both numbers", () => {
    const hunks = parseUnifiedDiff("@@ -1,3 +1,4 @@\n a\n-b\n-c\n+if (x) {\n+  b\n+  d");
    const [hunk] = hideWhitespaceChanges(hunks);
    expect(hunk!.lines.map((l) => [l.kind, l.oldNum, l.newNum, l.content])).toEqual([
      ["context", 1, 1, "a"],
      ["add", undefined, 2, "if (x) {"],
      ["context", 2, 3, "  b"],
      ["del", 3, undefined, "c"],
      ["add", undefined, 4, "  d"],
    ]);
  });

  test("drops hunks that only change whitespace", () => {
    expect(hideWhitespaceChanges(parseUnifiedDiff("@@ -1 +1 @@\n-a b\n+a  b"))).toEqual([]);
  });
});

test("mapLines follows moved lines and skips changed ones", () => {
  const map = mapLines("a\nb\nc\n", "new\na\nB\nc\n");
  expect([map.get(1), map.get(2), map.get(3)]).toEqual([2, undefined, 4]);
});
