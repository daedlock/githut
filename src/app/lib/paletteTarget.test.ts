import { expect, test } from "bun:test";
import { paletteTarget } from "./paletteTarget";

test("names a repository or a conversation in it", () => {
  expect(paletteTarget(" facebook/react ")?.href).toBe("/facebook/react");
  expect(paletteTarget("vercel/next.js#12")?.href).toBe("/vercel/next.js/issues/12");
});

test("opens pasted GitHub addresses inside the app", () => {
  expect(paletteTarget("https://github.com/o/r/pull/3")?.href).toBe("/o/r/pull/3");
  expect(paletteTarget("github.com/o/r/issues/4")?.href).toBe("/o/r/issues/4");
});

test("an address with an encoded % still opens", () => {
  expect(paletteTarget("github.com/o/r/blob/main/100%25.md")).toBeTruthy();
  expect(paletteTarget("github.com/o/r#50%")).toEqual({ label: "/o/r#50%", href: "/o/r#50%" });
});

test("leaves everything else to search", () => {
  for (const q of ["react", "fix a/b test", "a/b/c", "owner/", "o/..", "https://example.com/a/b"])
    expect(paletteTarget(q)).toBeNull();
});
