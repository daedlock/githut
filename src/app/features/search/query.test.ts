import { describe, expect, test } from "bun:test";
import {
  apiQuery,
  highlight,
  pageCount,
  queryTokens,
  searchScope,
  searchTerms,
  withoutToken,
} from "./query";

describe("search query", () => {
  test("keeps quoted text together", () => {
    expect(queryTokens('crash label:"help wanted"  "two words"')).toEqual([
      "crash",
      'label:"help wanted"',
      '"two words"',
    ]);
  });

  test("finds the single repository or owner it is limited to", () => {
    expect(searchScope("crash repo:o/r is:open")).toEqual({ token: "repo:o/r", name: "o/r" });
    expect(searchScope("crash")).toBeNull();
    expect(searchScope("repo:o/a repo:o/b")).toBeNull();
    expect(withoutToken("crash repo:o/r is:open", "repo:o/r")).toBe("crash is:open");
  });

  test("the tab decides between issues and pull requests, whatever was typed", () => {
    expect(apiQuery("pulls", "is:issue crash")).toBe("crash is:pr");
    expect(apiQuery("issues", "is:pr is:open")).toBe("is:open is:issue");
    expect(apiQuery("code", "a path:src")).toBe("a path:src");
  });

  test("only the plain words are looked up inside a file", () => {
    expect(searchTerms('"use client" path:src -language:css NOT foo')).toBe("use client foo");
  });

  test("pages stop at GitHub's 1,000 results", () => {
    expect(pageCount(0)).toBe(1);
    expect(pageCount(26)).toBe(2);
    expect(pageCount(90_000)).toBe(40);
  });
});

describe("highlight", () => {
  test("cuts a fragment around its matches", () => {
    expect(highlight("a foo b foo", [{ indices: [8, 11] }, { indices: [2, 5] }])).toEqual([
      { text: "a ", hit: false },
      { text: "foo", hit: true },
      { text: " b ", hit: false },
      { text: "foo", hit: true },
    ]);
  });
  test("survives overlapping, empty and out-of-range matches", () => {
    const pieces = highlight("abcdef", [
      { indices: [0, 3] },
      { indices: [2, 4] },
      { indices: [5, 5] },
      { indices: [90, 95] },
      {},
    ]);
    expect(pieces.map((piece) => piece.text).join("")).toBe("abcdef");
    expect(highlight("abc", [])).toEqual([{ text: "abc", hit: false }]);
  });
});
