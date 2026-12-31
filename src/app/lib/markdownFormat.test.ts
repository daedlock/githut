import { expect, test } from "bun:test";
import { type FormatKind, formatMarkdown } from "./markdownFormat";

/** ‹ and › mark the selection. */
function apply(marked: string, kind: FormatKind) {
  const start = marked.indexOf("‹");
  const end = marked.indexOf("›") - 1;
  const out = formatMarkdown(marked.replace(/[‹›]/g, ""), start, end, kind);
  return `${out.value.slice(0, out.start)}‹${out.value.slice(out.start, out.end)}›${out.value.slice(out.end)}`;
}

test("wraps the selection, and unwraps it again", () => {
  expect(apply("a ‹word› b", "bold")).toBe("a **‹word›** b");
  expect(apply("a **‹word›** b", "bold")).toBe("a ‹word› b");
});

test("lists cover every selected line and toggle off", () => {
  expect(apply("x\n‹one\ntwo›", "numbers")).toBe("x\n‹1. one\n2. two›");
  expect(apply("‹- [ ] one\n- [ ] two›", "tasks")).toBe("‹one\ntwo›");
});

test("a bare cursor stays with its text", () => {
  expect(apply("one‹›", "quote")).toBe("> one‹›");
  expect(apply("‹›", "bullets")).toBe("- ‹›");
});

test("code fences a multi-line selection, and a link waits for its address", () => {
  expect(apply("‹a\nb›", "code")).toBe("```\n‹a\nb›\n```");
  expect(apply("‹docs›", "link")).toBe("[docs](‹url›)");
  expect(apply("‹https://a.b›", "link")).toBe("[‹›](https://a.b)");
});
