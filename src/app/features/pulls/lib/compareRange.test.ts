import { expect, test } from "bun:test";
import {
  formatCompareRange,
  isCommit,
  parseCompareRange,
} from "@/app/features/pulls/lib/compareRange";

test("reads both sides, with slashes and either dots", () => {
  const range = { base: "release/1.x", head: { ref: "fix/a.b" } };
  expect(parseCompareRange("release/1.x...fix/a.b", "acme")).toEqual(range);
  expect(parseCompareRange("release/1.x..fix/a.b", "acme")).toEqual(range);
});

test("a fork's head names its owner, and its repository when that differs", () => {
  expect(parseCompareRange("main...bob:topic", "acme").head).toEqual({
    owner: "bob",
    ref: "topic",
  });
  expect(parseCompareRange("main...bob:fork:topic", "acme").head).toEqual({
    owner: "bob",
    repo: "fork",
    ref: "topic",
  });
  expect(parseCompareRange("Acme:main...Acme:topic", "acme")).toEqual({
    base: "main",
    head: { ref: "topic" },
  });
});

test("missing sides stay open", () => {
  expect(parseCompareRange("", "acme")).toEqual({});
  expect(parseCompareRange("topic", "acme")).toEqual({ head: { ref: "topic" } });
  expect(parseCompareRange("main...", "acme")).toEqual({ base: "main" });
});

test("formatting is the inverse", () => {
  for (const range of ["main...topic", "main...bob:topic", "main...bob:fork:a/b", "main..."]) {
    const { base, head } = parseCompareRange(range, "acme");
    expect(formatCompareRange(base ?? "", head)).toBe(range);
  }
});

test("only a full SHA counts as a commit", () => {
  expect(isCommit("a".repeat(40))).toBe(true);
  expect(isCommit("deadbeef")).toBe(false);
});
