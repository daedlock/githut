import { describe, expect, test } from "bun:test";
import type { Annotation } from "../schemas";
import { annotationFile, failureExcerpt, usefulAnnotations } from "./failure";
import { parseLog } from "./parseLog";

const excerpt = (log: string[]) => {
  const lines = parseLog(log.join("\n"));
  const found = failureExcerpt(lines, 0, lines.length);
  return found && { ...found, first: lines[found.from]!.text, focus: lines[found.focus]!.text };
};

describe("why a job failed", () => {
  test("a specific error beats the exit code after it", () => {
    expect(
      excerpt(["noise", "##[error]Disk is full", "##[error]Process completed with exit code 1."]),
    ).toMatchObject({ first: "Disk is full", focus: "Disk is full" });
  });

  test("with only an exit code, the tool's own error lines are shown", () => {
    expect(
      excerpt([
        "test a ... ok",
        "Error: expected 1, got 2",
        "    at b.ts:3",
        "##[error]Process completed with exit code 1.",
      ])?.first,
    ).toBe("Error: expected 1, got 2");
  });

  test("with nothing recognisable, the last lines are shown", () => {
    const found = excerpt([
      ...Array.from({ length: 20 }, (_, i) => `line ${i}`),
      "##[error]Process completed with exit code 2.",
    ]);
    expect(found?.focus).toBe("Process completed with exit code 2.");
    expect(found!.to - found!.from).toBe(8);
  });

  test("an empty log explains nothing", () => {
    expect(excerpt([""])).toBeNull();
  });

  test("annotations: failures first, no repeats, no bare exit codes", () => {
    const note = (annotation_level: string, message: string, path = ".github") =>
      ({ annotation_level, message, path, start_line: 4 }) as Annotation;
    const list = usefulAnnotations([
      note("warning", "Node 16 is old"),
      note("failure", "Process completed with exit code 1."),
      note("failure", "Type error", "src/a.ts"),
      note("failure", "Type error", "src/a.ts"),
    ]);
    expect(list.map((a) => a.message)).toEqual(["Type error", "Node 16 is old"]);
    expect(annotationFile(list[0]!)).toEqual({ path: "src/a.ts", line: 4 });
    expect(annotationFile(list[1]!)).toBeNull();
  });
});
