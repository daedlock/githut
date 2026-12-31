import { expect, test } from "bun:test";
import { type RepoActivity, recentPushes } from "./recentPush";

const NOW = Date.parse("2026-01-02T12:00:00Z");
const event = (activity_type: string, branch: string, hoursAgo: number): RepoActivity => ({
  activity_type,
  ref: branch.startsWith("refs/") ? branch : `refs/heads/${branch}`,
  after: `${branch}-${hoursAgo}`,
  timestamp: new Date(NOW - hoursAgo * 3_600_000).toISOString(),
});

test("offers each branch once, newest push first", () => {
  const pushes = recentPushes(
    [event("push", "feat/b", 1), event("push", "feat/a", 2), event("branch_creation", "feat/b", 3)],
    "main",
    NOW,
  );
  expect(pushes.map((p) => [p.branch, p.sha])).toEqual([
    ["feat/b", "feat/b-1"],
    ["feat/a", "feat/a-2"],
  ]);
});

test("skips the default branch, deleted branches, tags and old pushes", () => {
  const pushes = recentPushes(
    [
      event("push", "main", 1),
      event("branch_deletion", "gone", 1),
      event("push", "gone", 2),
      event("push", "refs/tags/v1", 1),
      event("push", "old", 25),
    ],
    "main",
    NOW,
  );
  expect(pushes).toEqual([]);
});
