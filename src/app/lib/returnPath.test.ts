import { describe, expect, test } from "bun:test";
import { safeReturnPath } from "./returnPath";

const ORIGIN = "https://githut.example";

describe("safeReturnPath", () => {
  for (const path of [
    "/octo/app/pull/7",
    "/octo/app/code?path=a%2Fb#L3",
    "/settings",
    "/loginuser",
  ])
    test(`keeps ${path}`, () => expect(safeReturnPath(path, ORIGIN)).toBe(path));

  for (const path of [
    null,
    "",
    "/",
    "https://evil.example/x",
    "//evil.example/x",
    "/\\evil.example",
    "/\t/evil.example",
    "/x/..//evil.example",
    "javascript:alert(1)",
    "octo/app",
    "/login?error=x",
    "/api/auth/login",
  ])
    test(`refuses ${JSON.stringify(path)}`, () => expect(safeReturnPath(path, ORIGIN)).toBeNull());
});
