import { expect, test } from "bun:test";
import { isStaleBuildError } from "./staleBuild";

test("recognises a missing chunk in each browser's wording", () => {
  for (const message of [
    "Failed to fetch dynamically imported module: https://githut.app/assets/a.js",
    "error loading dynamically imported module: https://githut.app/assets/a.js",
    "Importing a module script failed.",
    "Unable to preload CSS for /assets/a.css",
  ])
    expect(isStaleBuildError(new TypeError(message))).toBe(true);
  expect(isStaleBuildError(new TypeError("Failed to fetch"))).toBe(false);
  expect(isStaleBuildError(undefined)).toBe(false);
});
