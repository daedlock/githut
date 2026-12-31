import { describe, expect, test } from "bun:test";
import type { Release } from "@/app/hooks/useRepoReleases";
import { originOf, readReleaseDraft, releaseInput } from "./releaseDraft";

const release = {
  id: 1,
  tag_name: "v1",
  target_commitish: "main",
  name: "One",
  body: "old",
  draft: false,
  prerelease: false,
} as Release;

describe("releaseInput", () => {
  const origin = originOf(release, { isLatest: true });
  const input = (change = {}, from = origin, asDraft = false) =>
    releaseInput({ ...from.fields, ...change }, from, { asDraft, target: "main" });

  test("a published release keeps its place unless that box changed", () => {
    expect(input({ body: "new" })).not.toHaveProperty("make_latest");
    expect(input({ latest: false }).make_latest).toBe("false");
    expect(input({ latest: true }, originOf(release)).make_latest).toBe("true");
    expect(input({ latest: true, prerelease: true }, originOf(release)).make_latest).toBe("false");
  });
  test("publishing always says", () => {
    expect(input({ tag: "v2" }, originOf(undefined)).make_latest).toBe("true");
    expect(input({}, originOf({ ...release, draft: true })).make_latest).toBe("true");
    expect(input({ tag: "v2" }, originOf(undefined), true).make_latest).toBe("false");
  });
  test("a target is only sent for a tag that has to be made", () => {
    expect(input()).not.toHaveProperty("target_commitish");
    expect(input({ tag: "v2" }).target_commitish).toBe("main");
    const from = originOf(undefined);
    expect(
      releaseInput({ ...from.fields, tag: "v1" }, from, { asDraft: false, tagExists: true }),
    ).not.toHaveProperty("target_commitish");
  });
});

describe("readReleaseDraft", () => {
  const before = originOf(release);
  const now = originOf({ ...release, body: "theirs" });
  test("keeps the release the draft began from", () => {
    const stored = JSON.stringify({ ...before.fields, body: "mine", origin: before });
    const read = readReleaseDraft(stored, now);
    expect(read).toMatchObject({ edited: true, fields: { body: "mine" } });
    expect(read.origin.release?.body).toBe("old");
  });
  test("a draft that changes nothing follows the release", () => {
    const stored = JSON.stringify({ ...before.fields, origin: before });
    expect(readReleaseDraft(stored, now)).toMatchObject({ edited: false, fields: now.fields });
  });
  test("one stored without its origin, or unreadable, still opens", () => {
    const stored = JSON.stringify({ ...before.fields, body: "mine" });
    expect(readReleaseDraft(stored, before)).toMatchObject({ edited: true, origin: before });
    expect(readReleaseDraft("{", before).edited).toBe(false);
  });
});
