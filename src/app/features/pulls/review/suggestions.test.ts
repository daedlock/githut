import { describe, expect, test } from "bun:test";
import { applySuggestions, insertSuggestion, parseSuggestions } from "./suggestions";

const apply = (text: string, ...edits: [number, number, string[]][]) =>
  applySuggestions(
    text,
    edits.map(([startLine, endLine, lines]) => ({ startLine, endLine, lines })),
  );

describe("applySuggestions", () => {
  test("replaces one line with several, and several with one", () => {
    expect(apply("a\nb\nc\n", [2, 2, ["x", "y"]])).toEqual({ ok: true, text: "a\nx\ny\nc\n" });
    expect(apply("a\nb\nc\n", [1, 2, ["x"]])).toEqual({ ok: true, text: "x\nc\n" });
  });

  test("keeps CRLF, whatever the comment was written with", () => {
    expect(apply("a\r\nb\r\nc\r\n", [2, 2, ["x\r", "y"]])).toEqual({
      ok: true,
      text: "a\r\nx\r\ny\r\nc\r\n",
    });
  });

  test("keeps a missing final newline", () => {
    expect(apply("a\nb", [2, 2, ["x", "y"]])).toEqual({ ok: true, text: "a\nx\ny" });
    expect(apply("a\r\nb", [2, 2, ["x", "y"]])).toEqual({ ok: true, text: "a\r\nx\r\ny" });
    expect(apply("a\nb", [2, 2, []])).toEqual({ ok: true, text: "a" });
  });

  test("an empty block deletes, a blank line does not", () => {
    expect(apply("a\nb\nc\n", [2, 2, []])).toEqual({ ok: true, text: "a\nc\n" });
    expect(apply("a\nb\nc\n", [2, 2, [""]])).toEqual({ ok: true, text: "a\n\nc\n" });
  });

  test("several per file, given in any order", () => {
    expect(apply("a\nb\nc\nd\n", [4, 4, ["D"]], [1, 2, ["A", "B", "B2"]])).toEqual({
      ok: true,
      text: "A\nB\nB2\nc\nD\n",
    });
  });

  test("refuses overlaps, lines past the end, and no-ops", () => {
    expect(apply("a\nb\nc\n", [1, 2, ["x"]], [2, 3, ["y"]])).toEqual({
      ok: false,
      reason: "overlap",
    });
    expect(apply("a\n", [2, 2, ["x"]])).toEqual({ ok: false, reason: "out-of-range" });
    expect(apply("a\n", [1, 1, ["a"]])).toEqual({ ok: false, reason: "no-change" });
  });
});

describe("parseSuggestions", () => {
  test("reads blocks, skips other fences", () => {
    const body =
      "Try:\r\n```suggestion\r\nx\r\n```\n```js\n```suggestion\n```\n~~~\n````suggestion\n```\n````";
    expect(parseSuggestions(body)[0]).toEqual(["x"]);
    expect(parseSuggestions("```suggestion\n```")).toEqual([[]]);
    expect(parseSuggestions("```suggestion\n\n```")).toEqual([[""]]);
    expect(parseSuggestions("```js\nsuggestion\n```")).toEqual([]);
  });

  test("round-trips code that holds a fence", () => {
    const lines = ["```", "code", "```"];
    expect(parseSuggestions(insertSuggestion("Why not this?", lines))).toEqual([lines]);
  });
});
