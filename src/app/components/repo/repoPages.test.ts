import { describe, expect, test } from "bun:test";
import { lineColumns } from "@/app/components/code/CodeView";
import type { TreeEntry } from "@/app/hooks/useRepoTree";
import { comparePath } from "./CommitDialog";
import { dayRangeLabel, fromDay, toDay } from "./CommitFilterBar";
import { lineHash, nextLineRange, parseLineHash, parseLineInput } from "./lineHash";
import { relativeLinkHref, resolveRepoPath } from "./markupLinks";
import { parseNotebook } from "./notebook";
import { releasePath } from "./repoPaths";
import { ancestorsOf, filterTree, indexTree, visibleRows } from "./repoTree";
import { archiveUrl } from "./TagsPage";

describe("line links", () => {
  test("reads GitHub's forms and orders a backwards range", () => {
    expect(parseLineHash("#L10")).toEqual({ start: 10, end: 10 });
    expect(parseLineHash("L10-L20")).toEqual({ start: 10, end: 20 });
    expect(parseLineHash("#L10C3-L20C8")).toEqual({ start: 10, end: 20 });
    expect(parseLineHash("#L20-10")).toEqual({ start: 10, end: 20 });
    expect(parseLineHash("#readme")).toBeUndefined();
    expect(parseLineHash("#L0")).toBeUndefined();
  });
  test("writes them back", () => {
    expect(lineHash({ start: 3, end: 3 })).toBe("L3");
    expect(lineHash({ start: 3, end: 9 })).toBe("L3-L9");
    expect(lineHash(undefined)).toBe("");
  });
  test("go to line", () => {
    expect(parseLineInput(" 12-20 ")).toEqual({ start: 12, end: 20 });
    expect(parseLineInput("x")).toBeUndefined();
  });
  test("shift-click stretches either way", () => {
    expect(nextLineRange({ start: 5, end: 5 }, 9, true)).toEqual({ start: 5, end: 9 });
    expect(nextLineRange({ start: 5, end: 5 }, 2, true)).toEqual({ start: 2, end: 5 });
    expect(nextLineRange({ start: 5, end: 9 }, 7, false)).toEqual({ start: 7, end: 7 });
  });
});

test("lineColumns counts tabs to the next stop and wide characters twice", () => {
  expect(lineColumns("ab")).toBe(2);
  expect(lineColumns("a\tb")).toBe(9);
  expect(lineColumns("漢字")).toBe(4);
});

describe("document links", () => {
  test("resolve against the document's folder", () => {
    expect(resolveRepoPath("docs/guide", "../a/./b.md")).toBe("docs/a/b.md");
    expect(resolveRepoPath("docs", "/top.md")).toBe("top.md");
    expect(resolveRepoPath("docs", "../../x")).toBeNull();
  });
  test("keep the ref and the anchor", () => {
    const context = { owner: "o", repo: "r", ref: "dev", basePath: "docs" };
    const href = new URL(relativeLinkHref("b%20c.md#part", context) ?? "", "https://x");
    expect(href.pathname).toBe("/o/r/code");
    expect(href.searchParams.get("path")).toBe("docs/b c.md");
    expect(href.searchParams.get("branch")).toBe("dev");
    expect(href.hash).toBe("#part");
  });
  test("leave other links alone", () => {
    const context = { owner: "o", repo: "r", ref: "dev", basePath: "" };
    for (const href of ["https://a.b", "#x", "mailto:a@b.c", "//cdn"])
      expect(relativeLinkHref(href, context)).toBeNull();
  });
});

describe("notebooks", () => {
  test("cells, joined source and outputs without colour codes", () => {
    const parsed = parseNotebook(
      JSON.stringify({
        cells: [
          { cell_type: "markdown", source: ["# A\n", "b"] },
          {
            cell_type: "code",
            source: "1/0",
            execution_count: 2,
            outputs: [
              { output_type: "stream", text: ["hi"] },
              {
                output_type: "error",
                ename: "E",
                evalue: "v",
                traceback: ["\u001b[31mbad\u001b[0m"],
              },
              { output_type: "display_data", data: { "text/html": "<script>" } },
            ],
          },
        ],
        metadata: { language_info: { name: "julia" } },
      }),
    );
    expect(parsed?.language).toBe("julia");
    expect(parsed?.cells[0]).toEqual({
      kind: "markdown",
      source: "# A\nb",
      count: undefined,
      outputs: [],
    });
    expect(parsed?.cells[1]?.outputs).toEqual([
      { kind: "text", text: "hi" },
      { kind: "error", text: "bad" },
    ]);
  });
  test("anything else is null", () => {
    expect(parseNotebook("{")).toBeNull();
    expect(parseNotebook('{"worksheets":[]}')).toBeNull();
  });
});

describe("file tree", () => {
  const entry = (path: string, type = "blob") => ({ path, type }) as TreeEntry;
  const entries = [
    entry("b.txt"),
    entry("src", "tree"),
    entry("src/app", "tree"),
    entry("src/app/code.ts"),
    entry("src/code", "tree"),
    entry("vendor", "commit"),
  ];
  test("folders first, and only what is open", () => {
    const index = indexTree(entries);
    expect(visibleRows(index, new Set()).map((r) => r.path)).toEqual(["src", "b.txt", "vendor"]);
    expect(
      visibleRows(index, new Set(["src", "src/app"])).map((r) => `${r.depth}${r.name}`),
    ).toEqual(["0src", "1app", "2code.ts", "1code", "0b.txt", "0vendor"]);
  });
  test("ancestors of a path", () => {
    expect(ancestorsOf("a/b/c")).toEqual(["a", "a/b"]);
    expect(ancestorsOf("a")).toEqual([]);
  });
  test("the filter wants every word and leaves out folders", () => {
    expect(filterTree(entries, "app code").rows.map((r) => r.path)).toEqual(["src/app/code.ts"]);
    expect(filterTree(entries, "nope").rows).toEqual([]);
  });
});

test("days are local and round-trip", () => {
  expect(toDay(fromDay("2026-03-09") as Date)).toBe("2026-03-09");
  expect(fromDay("nonsense")).toBeUndefined();
  expect(dayRangeLabel(undefined, undefined)).toBe("Any date");
  expect(dayRangeLabel("2026-03-09", undefined)).toStartWith("Since ");
});

test("paths with slashes in the ref", () => {
  expect(comparePath("o", "r", "feat/a#b", "main")).toBe("/o/r/compare/main...feat/a%23b");
  expect(comparePath("me", "r", "x", "main", "up/r")).toBe("/up/r/compare/main...me:x");
  expect(releasePath("o", "r", "pkg/v1")).toBe("/o/r/releases/tag/pkg%2Fv1");
  expect(archiveUrl("o", "r", "pkg/v#1")).toEndWith("/refs/tags/pkg/v%231.zip");
});
