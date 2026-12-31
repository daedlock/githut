import { expect, test } from "bun:test";
import { fenceFrontMatter } from "./MarkupRenderer";

test("a YAML header becomes a code block", () => {
  expect(fenceFrontMatter("---\nid: a\ntitle: A\n---\n# Hi")).toBe(
    "~~~~yaml\nid: a\ntitle: A\n~~~~\n\n# Hi",
  );
  expect(fenceFrontMatter("---\r\nid: a\r\n---\r\nHi")).toBe("~~~~yaml\nid: a\n~~~~\n\nHi");
});

test("ordinary rules stay rules", () => {
  for (const source of ["---\nJust text\n---\nMore", "# Hi\n---\na: b\n---\n", "---\n"])
    expect(fenceFrontMatter(source)).toBe(source);
});
