import { describe, expect, test } from "bun:test";
import type { Step } from "../schemas";
import {
  buildRows,
  findMatches,
  locate,
  plainText,
  rowOfLine,
  segments,
  stepMatch,
} from "./logView";
import { parseLog } from "./parseLog";
import type { StepLogs } from "./splitLogByStep";

const lines = parseLog(
  ["setup", "##[group]Run make", "shell: bash", "##[endgroup]", "built", "done"].join("\n"),
);
const steps = [1, 2].map((number) => ({ number, name: `Step ${number}` }) as Step);
const split: StepLogs = {
  ranges: new Map([
    [1, [0, 1]],
    [2, [1, 6]],
  ]),
  uncertain: new Set(),
  reliable: true,
};
const rows = (openSteps: number[], openGroups: number[] = [], s = split) =>
  buildRows({
    lines,
    steps,
    split: s,
    openSteps: new Set(openSteps),
    openGroups: new Set(openGroups),
  });

describe("log rows", () => {
  test("closed steps are one row each, and closed groups too", () => {
    expect(rows([]).map((r) => r.type)).toEqual(["step", "step"]);
    expect(rows([2]).flatMap((r) => (r.type === "line" ? [r.index] : []))).toEqual([1, 4, 5]);
    expect(rows([2], [1]).flatMap((r) => (r.type === "line" ? [r.index] : []))).toEqual([
      1, 2, 4, 5,
    ]);
  });

  test("a log that couldn't be divided is shown whole under the steps", () => {
    const whole = rows([1], [], { ...split, reliable: false });
    expect(whole.slice(0, 3).map((r) => r.type)).toEqual(["step", "step", "full"]);
    expect(whole.filter((r) => r.type === "line").length).toBe(4);
  });

  test("a step with blurred edges says so", () => {
    expect(rows([2], [], { ...split, uncertain: new Set([2]) }).map((r) => r.type)).toContain(
      "note",
    );
  });

  test("a permalink opens the step and group its line is in", () => {
    const place = locate(lines, split, 2);
    expect(place).toEqual({ step: 2, group: 1 });
    expect(rowOfLine(rows([2], [1]), 2)).toBeGreaterThan(0);
    expect(locate(lines, split, 4)).toEqual({ step: 2, group: undefined });
  });
});

describe("searching", () => {
  test("finds lines whatever their case and goes round at the ends", () => {
    const found = findMatches(parseLog("Error a\nok\nan error"), "error");
    expect(found).toEqual([0, 2]);
    expect(findMatches(lines, "  ")).toEqual([]);
    expect(stepMatch(found, null, 1)).toBe(0);
    expect(stepMatch(found, 2, 1)).toBe(0);
    expect(stepMatch(found, 0, -1)).toBe(2);
    expect(stepMatch([], 0, 1)).toBeNull();
  });

  test("matches and links are cut out without losing any text", () => {
    const tokens = [{ content: "see https://a.b/c" }, { content: "d(e), ok", bold: true }];
    const cut = segments(tokens, "OK");
    expect(cut.map((s) => s.content).join("")).toBe("see https://a.b/cd(e), ok");
    expect(new Set(cut.flatMap((s) => s.href ?? []))).toEqual(new Set(["https://a.b/cd(e)"]));
    expect(cut.filter((s) => s.mark).map((s) => s.content)).toEqual(["ok"]);
  });

  test("copied text leaves the runner's markers out", () => {
    expect(plainText(lines, 1, 5)).toBe("Run make\nshell: bash\nbuilt");
  });
});
