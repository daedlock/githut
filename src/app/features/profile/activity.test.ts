import { expect, test } from "bun:test";
import { describeEvent, latestActivity } from "./activity";
import type { GitHubEvent } from "./schemas";

let id = 0;
const event = (type: string, payload: object): GitHubEvent => ({
  id: String(id++),
  type,
  repo: { id: 1, name: "o/r" },
  payload,
  created_at: "2026-01-01T00:00:00Z",
});

test("each event links to the thing itself, not the repository", () => {
  const href = (type: string, payload: object) => describeEvent(event(type, payload))?.href;
  expect(href("PullRequestEvent", { action: "opened", number: 3, pull_request: {} })).toBe(
    "/o/r/pull/3",
  );
  expect(href("IssuesEvent", { action: "closed", issue: { number: 4 } })).toBe("/o/r/issues/4");
  expect(
    href("IssueCommentEvent", { issue: { number: 5, pull_request: {} }, comment: { id: 9 } }),
  ).toBe("/o/r/pull/5#issuecomment-9");
  expect(href("PushEvent", { head: "abc", ref: "refs/heads/main" })).toBe("/o/r/commit/abc");
  expect(href("ReleaseEvent", { release: { tag_name: "a/b" } })).toBe("/o/r/releases/tag/a%2Fb");
  expect(href("CreateEvent", { ref_type: "branch", ref: "feat/x" })).toBe("/o/r/tree/feat/x");
});

test("a merge is a merge, however GitHub words it", () => {
  const verb = (payload: object) => describeEvent(event("PullRequestEvent", payload))?.verb;
  expect(verb({ action: "merged", number: 1 })).toBe("Merged");
  expect(verb({ action: "closed", number: 1, pull_request: { merged: true } })).toBe("Merged");
  expect(verb({ action: "closed", number: 1, pull_request: { merged: false } })).toBe("Closed");
});

test("repeats in a row become one line, and unknown events none", () => {
  const push = { head: "a", ref: "refs/heads/main" };
  const events = [
    event("PushEvent", push),
    event("PushEvent", { ...push, head: "b" }),
    event("GollumEvent", {}),
    event("WatchEvent", {}),
  ];
  expect(latestActivity(events, 6).map((item) => item.verb)).toEqual(["Pushed to", "Starred"]);
});
