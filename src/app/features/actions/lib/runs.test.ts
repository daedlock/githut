import { describe, expect, test } from "bun:test";
import { deploymentWait } from "../components/Deployments";
import type { Job, PendingDeployment, WorkflowRun } from "../schemas";
import { dispatchError } from "./dispatchError";
import { formatRunCount, formatUntil } from "./format";
import { groupJobs } from "./groupJobs";
import {
  disabledReason,
  emptyTailPages,
  eventLabel,
  hidesSkipped,
  listRuns,
  runStats,
  runsSearchSchema,
  shortRef,
} from "./runFilters";
import { isWatched, runMoved, watchRun } from "./runWatch";

const run = (id: number, conclusion: string, seconds = 60) =>
  ({
    id,
    conclusion,
    run_started_at: "2026-01-01T00:00:00Z",
    updated_at: new Date(Date.parse("2026-01-01T00:00:00Z") + seconds * 1000).toISOString(),
  }) as WorkflowRun;

describe("the runs list", () => {
  test("a bad address falls back to no filter instead of an error page", () => {
    expect(runsSearchSchema.parse({ workflow: "7", status: "nope", view: "x" })).toMatchObject({
      workflow: 7,
      status: undefined,
      view: undefined,
    });
  });

  test("skipped runs hide unless they are asked for", () => {
    expect(hidesSkipped({})).toBe(true);
    expect(hidesSkipped({ skipped: true })).toBe(false);
    expect(hidesSkipped({ status: "skipped" })).toBe(false);
    const pages = [
      [run(1, "success"), run(2, "skipped")],
      [run(2, "skipped"), run(3, "failure")],
    ];
    expect(listRuns(pages, true)).toMatchObject({ hidden: 1, runs: [{ id: 1 }, { id: 3 }] });
    expect(listRuns(pages, false)).toMatchObject({ hidden: 0, runs: { length: 3 } });
  });

  test("counts only the pages at the end that added nothing", () => {
    const skipped = [run(1, "skipped")];
    expect(emptyTailPages([skipped, [run(2, "success")], skipped, skipped], true)).toBe(2);
    expect(emptyTailPages([skipped], false)).toBe(0);
  });

  test("the summary needs a few finished runs", () => {
    const runs = [10, 20, 30, 40].map((s, i) => run(i, "success", s));
    expect(runStats(runs)).toBeNull();
    expect(runStats([...runs, run(9, "failure", 50), run(10, "cancelled", 999)])).toEqual({
      count: 5,
      passRate: 0.8,
      medianMs: 30_000,
    });
  });

  test("a capped total is a minimum", () => {
    expect(formatRunCount(1000, true)).toBe("1,000+");
    expect(formatRunCount(1454, false)).toBe("1,454");
    expect(formatRunCount(383, true)).toBe("383");
  });

  test("names", () => {
    expect(eventLabel("workflow_dispatch")).toBe("Run by hand");
    expect(eventLabel("page_build")).toBe("Page build");
    expect(shortRef("refs/pull/12/merge")).toBe("#12");
    expect(shortRef("refs/heads/feat/x")).toBe("feat/x");
    expect(disabledReason("active")).toBeNull();
    expect(disabledReason("disabled_manually")).toContain("disabled");
  });
});

test("a run is followed for a minute after a command", () => {
  watchRun(5, 0);
  expect(isWatched(5, 59_000)).toBe(true);
  expect(isWatched(5, 61_000)).toBe(false);
  expect(isWatched(6, 0)).toBe(false);
});

test("jobs of one matrix or called workflow share a heading, single ones don't", () => {
  const jobs = ["plan", "test (linux)", "test (mac)", "Release / Build", "lint (all)"].map(
    (name, id) => ({ id, name }) as Job,
  );
  expect(groupJobs(jobs).map((g) => [g.name, g.jobs.map((j) => j.label)])).toEqual([
    [null, ["plan"]],
    ["test", ["linux", "mac"]],
    [null, ["Release / Build", "lint (all)"]],
  ]);
});

test("how long until", () => {
  const now = Date.parse("2026-01-01T00:00:00Z");
  expect(formatUntil("2026-01-01T00:01:00Z", now)).toBe("in 1 minute");
  expect(formatUntil("2026-01-01T05:00:00Z", now)).toBe("in 5 hours");
  expect(formatUntil("2026-01-04T00:00:00Z", now)).toBe("in 3 days");
  expect(formatUntil("2025-12-31T00:00:00Z", now)).toBeNull();
});

test("what a held environment waits for", () => {
  const now = Date.parse("2026-01-01T00:00:00Z");
  const held = { reviewers: [], wait_timer: 0, wait_timer_started_at: null };
  expect(deploymentWait(held as unknown as PendingDeployment, now)).toContain("protection rules");
  expect(
    deploymentWait(
      {
        ...held,
        wait_timer: 30,
        wait_timer_started_at: "2025-12-31T23:40:00Z",
      } as unknown as PendingDeployment,
      now,
    ),
  ).toBe("Its wait timer ends in 10 minutes.");
});

describe("why a workflow didn't start", () => {
  const error = (status: number, message: string) =>
    Object.assign(new Error(message), {
      name: "HttpError",
      status,
      response: { data: { message } },
    });
  test.each([
    [422, "Workflow does not have 'workflow_dispatch' trigger", "no workflow_dispatch trigger"],
    [422, "No ref found for: gone", "doesn't exist any more"],
    [403, "Must have admin rights to Repository.", "needs write access"],
    [404, "Not Found", "needs write access"],
    [422, 'Unexpected inputs provided: ["x"]', "Unexpected inputs"],
  ])("%i %s", (status, message, says) => {
    expect(dispatchError(error(status, message), "gone")).toContain(says);
  });
});

test("a command has settled once the run's status, conclusion or attempt changes", () => {
  const sent = { status: "completed", conclusion: "failure", run_attempt: 1 } as const;
  expect(runMoved(sent, { ...sent })).toBe(false);
  expect(runMoved(sent, { ...sent, run_attempt: 2 })).toBe(true);
  expect(runMoved(sent, { ...sent, conclusion: "cancelled" })).toBe(true);
  expect(runMoved(sent, { ...sent, status: "queued" })).toBe(true);
});
