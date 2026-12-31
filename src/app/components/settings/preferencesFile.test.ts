import { expect, test } from "bun:test";
import { parsePreferences } from "./preferencesFile";

const file = (extra: object) => JSON.stringify({ app: "githut", version: 1, ...extra });

test("keeps what it knows and drops what it doesn't", () => {
  const parsed = parsePreferences(
    file({
      theme: { palette: "ember", preference: "dark" },
      settings: { uiFont: "comic-sans", codeLigatures: false },
      favorites: [{ kind: "repo", href: "/react/react" }],
      token: "secret",
    }),
  );
  expect(parsed.theme).toEqual({ palette: "ember", preference: "dark" });
  expect(parsed.settings?.uiFont).toBeUndefined();
  expect(parsed.settings?.codeLigatures).toBe(false);
  expect(parsed.favorites).toHaveLength(1);
  expect(parsed).not.toHaveProperty("token");
});

test("refuses a favorite that leaves the app, and an unknown theme", () => {
  const parsed = parsePreferences(
    file({
      theme: { palette: "neon", preference: "dark" },
      favorites: [{ kind: "view", href: "//evil.example" }],
    }),
  );
  expect(parsed.theme).toBeUndefined();
  expect(parsed.favorites).toBeUndefined();
});

test("says why a file can't be used", () => {
  expect(() => parsePreferences("not json")).toThrow("isn't a GitHut preferences file");
  expect(() => parsePreferences("[]")).toThrow("isn't a GitHut preferences file");
  expect(() => parsePreferences(JSON.stringify({ app: "githut", version: 2 }))).toThrow(
    "different version",
  );
});
