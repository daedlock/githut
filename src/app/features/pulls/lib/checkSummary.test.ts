import { describe, expect, test } from "bun:test";
import type { CheckRun } from "@/app/features/pulls/hooks";
import {
  checkRunBucket,
  countBuckets,
  dedupeLatestCheckRuns,
  requirementState,
  statusBucket,
  summarizeChecks,
  summarizeStateCounts,
  summaryCounts,
  summaryState,
  summaryTitle,
} from "./checkSummary";

const run = (patch: Partial<CheckRun>): CheckRun => ({
  id: 1,
  name: "build",
  status: "completed",
  conclusion: "success",
  ...patch,
});

describe("buckets", () => {
  test.each([
    ["success", "passing"],
    ["skipped", "skipped"],
    ["neutral", "skipped"],
    ["cancelled", "cancelled"],
    ["stale", "cancelled"],
    ["failure", "failing"],
    ["timed_out", "failing"],
    ["action_required", "failing"],
    ["startup_failure", "failing"],
    ["STARTUP_FAILURE", "failing"],
  ] as const)("%s is %s", (conclusion, bucket) => {
    expect(checkRunBucket({ status: "completed", conclusion })).toBe(bucket);
  });

  test("an unfinished run is pending whatever it says", () => {
    expect(checkRunBucket({ status: "in_progress", conclusion: "success" })).toBe("pending");
  });

  test("legacy statuses", () => {
    expect(statusBucket("error")).toBe("failing");
    expect(statusBucket("SUCCESS")).toBe("passing");
    expect(statusBucket("expected")).toBe("pending");
  });

  test("skipped satisfies a requirement, cancelled does not", () => {
    expect(requirementState("skipped")).toBe("passing");
    expect(requirementState("cancelled")).toBe("failing");
  });
});

describe("summary", () => {
  test("skipped checks are never counted as passed", () => {
    const summary = countBuckets(["passing", "skipped", "skipped"]);
    expect(summary).toMatchObject({ passing: 1, skipped: 2, total: 3 });
    expect(summaryTitle(summary)).toBe("1 check passed, 2 skipped");
    expect(summaryTitle(countBuckets(["skipped", "skipped"]))).toBe("All checks skipped");
  });

  test("failing beats cancelled beats running", () => {
    expect(summaryState(countBuckets(["pending", "cancelled", "failing"]))).toBe("failing");
    expect(summaryState(countBuckets(["pending", "cancelled"]))).toBe("cancelled");
    expect(summaryState(countBuckets([]))).toBeNull();
    expect(summaryCounts(countBuckets(["pending", "cancelled", "failing", "passing"]))).toBe(
      "1 failing, 1 cancelled, 1 running, 1 passed",
    );
  });

  test("check runs and legacy statuses count together", () => {
    const status = {
      id: 9,
      state: "failure" as const,
      context: "ci/legacy",
      description: null,
      target_url: null,
      created_at: "",
      updated_at: "",
    };
    expect(
      summarizeChecks({ checkRuns: [run({})], combined: { statuses: [status] } }),
    ).toMatchObject({ passing: 1, failing: 1, total: 2 });
  });

  test("GraphQL counts by state", () => {
    expect(
      summarizeStateCounts(
        [
          { state: "SUCCESS", count: 4 },
          { state: "SKIPPED", count: 2 },
          { state: "IN_PROGRESS", count: 1 },
          { state: "CANCELLED", count: 1 },
        ],
        [{ state: "ERROR", count: 1 }],
      ),
    ).toEqual({ passing: 4, skipped: 2, pending: 1, cancelled: 1, failing: 1, total: 9 });
  });
});

describe("dedupeLatestCheckRuns", () => {
  test("a rerun replaces the earlier result", () => {
    const old = run({ id: 1, conclusion: "failure", completed_at: "2026-01-01T00:00:00Z" });
    const next = run({ id: 2, completed_at: "2026-01-01T01:00:00Z" });
    expect(dedupeLatestCheckRuns([next, old])).toEqual([next]);
  });

  test("the same job name in two workflows stays two checks", () => {
    const a = run({ id: 1, workflow: { id: 1, runId: 10, name: "CI", event: "push" } });
    const b = run({
      id: 2,
      conclusion: "failure",
      workflow: { id: 2, runId: 11, name: "Release", event: "push" },
    });
    expect(dedupeLatestCheckRuns([a, b])).toHaveLength(2);
  });
});
