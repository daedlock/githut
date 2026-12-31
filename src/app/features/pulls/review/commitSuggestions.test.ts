import { expect, test } from "bun:test";
import { buildFileEdits, type Suggestion, suggestionMessage } from "./commitSuggestions";

const make = (over: Partial<Suggestion>): Suggestion => ({
  id: "1:0",
  path: "a.ts",
  author: "ann",
  headSha: "sha",
  startLine: 1,
  endLine: 1,
  lines: ["ONE"],
  ...over,
});
const files = new Map([
  ["a.ts", "one\ntwo\nthree\n"],
  ["b.ts", "x\n"],
]);

test("several suggestions become one edit per file", () => {
  const edits = buildFileEdits(
    [
      make({}),
      make({ id: "2:0", startLine: 3, endLine: 3, lines: ["THREE"] }),
      make({ id: "3:0", path: "b.ts", lines: ["y"] }),
    ],
    files,
  );
  expect(edits).toEqual([
    { path: "a.ts", text: "ONE\ntwo\nTHREE\n" },
    { path: "b.ts", text: "y\n" },
  ]);
});

test("overlapping, out-of-range and pointless suggestions are refused by name", () => {
  expect(() => buildFileEdits([make({}), make({ id: "2:0", lines: ["uno"] })], files)).toThrow(
    /a\.ts: Two of these/,
  );
  expect(() => buildFileEdits([make({ startLine: 9, endLine: 9 })], files)).toThrow(/no longer/);
  expect(() => buildFileEdits([make({ lines: ["one"] })], files)).toThrow(/nothing to commit/);
});

test("the message credits the authors, but not whoever commits", () => {
  const { headline, body } = suggestionMessage(
    [make({}), make({ author: "me" }), make({ author: "ann" })],
    "me",
  );
  expect(headline).toBe("Apply 3 suggestions from code review");
  expect(body.match(/Co-authored-by/g)).toHaveLength(1);
});
