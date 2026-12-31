import { describe, expect, test } from "bun:test";
import type { RepoFile } from "@/app/hooks/useRepoFile";
import {
  currentIndent,
  type Edit,
  editProblem,
  fromFile,
  indentEdit,
  indentUnit,
  pathProblem,
  toBytes,
} from "./editorText";

const decode = (bytes: Uint8Array) => new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes);
const apply = (text: string, edit: Edit | null) =>
  edit ? text.slice(0, edit.from) + edit.insert + text.slice(edit.to) : text;

describe("line endings", () => {
  test("a CRLF file comes back byte for byte", () => {
    const { text, eol, mixed } = fromFile("a\r\nb\r\n");
    expect(text).toBe("a\nb\n");
    expect(mixed).toBe(false);
    expect(decode(toBytes(text, eol, false))).toBe("a\r\nb\r\n");
  });
  test("an LF file with a byte order mark keeps both", () => {
    const { text, eol } = fromFile("a\nb");
    expect(decode(toBytes(text, eol, true))).toBe("\ufeffa\nb");
  });
  test("mixed endings are reported and take the commoner one", () => {
    expect(fromFile("a\r\nb\r\nc\nd")).toEqual({ text: "a\nb\nc\nd", eol: "\r\n", mixed: true });
    expect(fromFile("a\r\nb\nc\nd").eol).toBe("\n");
    expect(fromFile("a\rb\n").mixed).toBe(true);
    expect(fromFile("a\rb\r\n").mixed).toBe(true);
  });
  test("no line ending at all is LF", () => {
    expect(fromFile("")).toEqual({ text: "", eol: "\n", mixed: false });
  });
});

describe("indentUnit", () => {
  test("follows the file", () => {
    expect(indentUnit("if x:\n    y\n        z\n")).toBe("    ");
    expect(indentUnit("a {\n  b {\n    c\n  }\n}")).toBe("  ");
    expect(indentUnit("a {\n\tb\n\tc\n}")).toBe("\t");
    expect(indentUnit("plain")).toBe("  ");
  });
});

describe("indentEdit", () => {
  test("Tab without a selection inserts one step at the caret", () => {
    const edit = indentEdit("ab", 1, 1, "  ", false);
    expect(apply("ab", edit)).toBe("a  b");
    expect(edit?.start).toBe(3);
  });
  test("a selection indents its lines, not blank ones, nor a line it only touches", () => {
    const text = "a\n\nb\nc";
    const edit = indentEdit(text, 0, 5, "  ", false);
    expect(apply(text, edit)).toBe("  a\n\n  b\nc");
    expect([edit?.start, edit?.end]).toEqual([2, 9]);
  });
  test("Shift-Tab takes away at most one step", () => {
    const text = "      a\n b\nc";
    expect(apply(text, indentEdit(text, 0, text.length, "    ", true))).toBe("  a\nb\nc");
  });
  test("Shift-Tab with nothing to remove does nothing", () => {
    expect(indentEdit("a", 1, 1, "  ", true)).toBeNull();
  });
});

test("Enter carries the indentation up to the caret", () => {
  expect(currentIndent("a\n    b", 7)).toBe("    ");
  expect(currentIndent("    b", 2)).toBe("  ");
});

test("pathProblem", () => {
  for (const good of ["a", "a/b.txt", ".github/workflows/x.yml", "a b.txt"])
    expect(pathProblem(good)).toBeNull();
  for (const bad of ["", " ", "/a", "a/", "a//b", "../a", "a/./b", ".git/config"])
    expect(pathProblem(bad)).toBeString();
});

test("editProblem refuses what a textarea would damage", () => {
  const file: RepoFile = {
    path: "a",
    name: "a",
    size: 1,
    content: "x",
    sha: "s",
    kind: "text",
    encoding: "utf-8",
  };
  expect(editProblem(file)).toBeNull();
  expect(editProblem({ ...file, encoding: "windows-1252" })).toContain("windows-1252");
  expect(editProblem({ ...file, kind: "binary" })).toBeString();
  expect(editProblem({ ...file, lfs: { oid: "0", size: 1 } })).toBeString();
  expect(editProblem({ ...file, size: 2_000_000 })).toBeString();
  expect(editProblem({ ...file, content: "a\rb\n" })).toContain("(CR)");
  expect(editProblem({ ...file, content: "a\r\nb\r\n" })).toBeNull();
});
