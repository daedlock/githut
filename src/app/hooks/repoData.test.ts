import { describe, expect, test } from "bun:test";
import {
  ConflictError,
  changedPaths,
  commitError,
  conflictMessage,
} from "@/app/hooks/useCommitFiles";
import { parseBlame } from "@/app/hooks/useRepoBlame";
import { dayBoundary } from "@/app/hooks/useRepoCommits";
import { repoNameProblem } from "@/app/hooks/useRepoFork";
import {
  type BranchOverview,
  deleteWarning,
  refNameProblem,
  selectBranches,
} from "@/app/hooks/useRepoRefs";
import {
  base64ToBytes,
  bytesToBase64,
  decodeFile,
  formatBytes,
  parseLfsPointer,
} from "@/app/lib/github/fileBytes";

describe("file bytes", () => {
  test("base64 survives large and binary input", () => {
    const bytes = Uint8Array.from({ length: 200_000 }, (_, i) => i % 256);
    expect(base64ToBytes(bytesToBase64(bytes))).toEqual(bytes);
  });
  test("tells text from binary the way Git does", () => {
    expect(decodeFile(Uint8Array.of(0x89, 0x50, 0, 1))).toEqual({ binary: true });
    expect(decodeFile(new TextEncoder().encode("héllo"))).toMatchObject({
      text: "héllo",
      encoding: "utf-8",
      bom: false,
    });
  });
  test("byte order marks and legacy encodings", () => {
    expect(decodeFile(Uint8Array.of(0xef, 0xbb, 0xbf, 0x61))).toMatchObject({
      text: "a",
      bom: true,
    });
    expect(decodeFile(Uint8Array.of(0xff, 0xfe, 0x61, 0))).toMatchObject({
      text: "a",
      encoding: "utf-16le",
    });
    expect(decodeFile(Uint8Array.of(0x63, 0xe9))).toMatchObject({
      text: "cé",
      encoding: "windows-1252",
    });
  });
  test("LFS pointers", () => {
    const oid = "a".repeat(64);
    const pointer = `version https://git-lfs.github.com/spec/v1\noid sha256:${oid}\nsize 42\n`;
    expect(parseLfsPointer(pointer)).toEqual({ oid, size: 42 });
    expect(parseLfsPointer("version 1")).toBeNull();
  });
  test("sizes", () => {
    expect([0, 1023, 1536, 1024 * 1024 - 1, 30 * 1024 * 1024].map(formatBytes)).toEqual([
      "0 B",
      "1023 B",
      "1.5 KB",
      "1 MB",
      "30 MB",
    ]);
  });
});

describe("parseBlame", () => {
  const commit = (oid: string, parent?: string) => ({
    oid,
    abbreviatedOid: oid,
    messageHeadline: `commit ${oid}`,
    committedDate: "2026-01-01T00:00:00Z",
    author: null,
    parents: { nodes: parent ? [{ oid: parent }] : [] },
  });
  const wrap = (ranges: unknown[]) => ({ repository: { object: { blame: { ranges } } } });

  test("each line gets the commit GitHub names, whatever order ranges come in", () => {
    const { ranges } = parseBlame(
      wrap([
        { startingLine: 4, endingLine: 6, age: 3, commit: commit("b", "a") },
        { startingLine: 1, endingLine: 2, age: 9, commit: commit("a") },
        { startingLine: 3, endingLine: 3, age: 9, commit: commit("a") },
      ]),
    );
    expect(ranges.map((r) => [r.startingLine, r.endingLine, r.commit.oid])).toEqual([
      [1, 3, "a"],
      [4, 6, "b"],
    ]);
    expect(ranges.map((r) => r.commit.parentOid)).toEqual([null, "a"]);
  });
  test("one commit on either side of another stays two ranges", () => {
    const { ranges } = parseBlame(
      wrap([
        { startingLine: 1, endingLine: 1, age: 1, commit: commit("a") },
        { startingLine: 2, endingLine: 2, age: 1, commit: commit("b") },
        { startingLine: 3, endingLine: 3, age: 1, commit: commit("a") },
      ]),
    );
    expect(ranges.map((r) => r.commit.oid)).toEqual(["a", "b", "a"]);
  });
  test("a missing blame is a failure, not an empty file", () => {
    expect(() => parseBlame({ repository: { object: {} } })).toThrow();
  });
});

describe("selectBranches", () => {
  const now = Date.parse("2026-06-01T00:00:00Z");
  const branch = (name: string, date: string, login?: string): BranchOverview => ({
    name,
    sha: name,
    isProtected: false,
    date,
    headline: "",
    author: { name: login ?? "x", login },
    checks: null,
    pull: null,
    openPulls: [],
  });
  const branches = [
    branch("main", "2026-05-01T00:00:00Z", "me"),
    branch("old", "2025-01-01T00:00:00Z", "me"),
    branch("new", "2026-05-30T00:00:00Z", "you"),
    branch("mine", "2026-05-20T00:00:00Z", "me"),
  ];
  const pick = (group: "yours" | "active" | "stale" | "all", query = "") =>
    selectBranches(branches, group, { me: "me", defaultBranch: "main", query, now }).map(
      (b) => b.name,
    );
  test("groups, newest first, without the default branch", () => {
    expect(pick("active")).toEqual(["new", "mine"]);
    expect(pick("stale")).toEqual(["old"]);
    expect(pick("yours")).toEqual(["mine", "old"]);
  });
  test("all leads with the default branch", () => {
    expect(pick("all")).toEqual(["main", "new", "mine", "old"]);
    expect(pick("all", "N")).toEqual(["main", "new", "mine"]);
  });
});

describe("deleteWarning", () => {
  const merged = { number: 1, state: "MERGED" } as BranchOverview["pull"];
  const level = { ahead: 0, behind: 3 };
  test("nothing to say about a branch with nothing to lose", () => {
    expect(deleteWarning({ pull: null, openPulls: [] }, level, "main")).toBe("");
    expect(deleteWarning({ pull: merged, openPulls: [] }, { ahead: 2, behind: 0 }, "main")).toBe(
      "",
    );
  });
  test("names every open pull request, whatever the newest one is", () => {
    expect(deleteWarning({ pull: merged, openPulls: [4] }, level, "main")).toContain("#4 is open");
    const both = deleteWarning(
      { pull: merged, openPulls: [4, 5] },
      { ahead: 2, behind: 0 },
      "main",
    );
    expect(both).toContain("#4, #5 are open");
    expect(both).toContain("2 commits that aren't in main");
  });
  test("says so when the comparison isn't known", () => {
    expect(deleteWarning({ pull: null, openPulls: [] }, undefined, "main")).toContain(
      "hasn't been compared with main",
    );
  });
});

test("ref names", () => {
  for (const good of ["main", "feat/a.b", "v1.0", "a-b"]) expect(refNameProblem(good)).toBeNull();
  for (const bad of ["", "a b", "a..b", "-a", "/a", "a/", "a.lock", "a/.b", "@", "a~1"])
    expect(refNameProblem(bad)).toBeString();
});

test("repository names", () => {
  for (const good of ["", "a", "a.b-c_D"]) expect(repoNameProblem(good)).toBeNull();
  for (const bad of ["a b", ".", "..", "a.git", "x".repeat(101)])
    expect(repoNameProblem(bad)).toBeString();
});

test("a day covers all of itself in local time", () => {
  const start = Date.parse(dayBoundary("2026-03-09", false) ?? "");
  const end = Date.parse(dayBoundary("2026-03-09", true) ?? "");
  expect(end - start).toBe(86_399_000);
  expect(dayBoundary("soon", false)).toBeUndefined();
});

describe("commit conflicts", () => {
  test("a path that changed, went away or appeared", () => {
    expect(changedPaths({ a: "1", b: "2", c: null }, { a: "1", b: "3", c: null })).toEqual(["b"]);
    expect(changedPaths({ a: "1" }, {})).toEqual(["a"]);
    expect(changedPaths({ a: null }, { a: "9" })).toEqual(["a"]);
    expect(conflictMessage(["a"], { a: null }, { a: "9" })).toContain("already exists");
    expect(conflictMessage(["a"], { a: "1" }, {})).toContain("was deleted");
    expect(conflictMessage(["a", "b"], { a: "1" }, { a: "2" })).toContain("and 1 more");
  });
  test("GitHub's refusals", () => {
    const raced = commitError(
      { errors: [{ message: 'Expected branch to point to "a" but it did not' }] },
      "main",
    );
    expect(raced).toBeInstanceOf(ConflictError);
    const blocked = commitError(
      { errors: [{ message: "Repository rule violations found" }] },
      "main",
    );
    expect(blocked.message).toContain("main is protected");
  });
});
