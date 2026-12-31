import { expect, test } from "bun:test";
import type { CheckRun } from "@/app/features/pulls/hooks";
import { groupChecks } from "@/app/features/pulls/lib/checkGroups";

const run = (id: number, name: string, conclusion: string | null, runId?: number) =>
  ({
    id,
    name,
    status: conclusion ? "completed" : "in_progress",
    conclusion,
    app: { slug: "lint-app", name: "Lint app" },
    ...(runId && { workflow: { id: runId, runId, name: `W${runId}`, event: "push" } }),
  }) as unknown as CheckRun;

test("groups by workflow run or app, failures first", () => {
  const groups = groupChecks([
    run(1, "ok", "success", 10),
    run(2, "skip", "skipped", 20),
    run(3, "bad", "failure", 20),
    run(4, "external", "success"),
  ]);
  expect(groups.map((g) => g.name)).toEqual(["W20", "Lint app", "W10"]);
  expect(groups[0]!.runs.map((r) => r.name)).toEqual(["bad", "skip"]);
  expect(groups.map((g) => g.failed)).toEqual([true, false, false]);
  expect(groups[1]!.runId).toBeUndefined();
});

test("a running job marks its group", () => {
  const [group] = groupChecks([run(1, "a", "success", 10), run(2, "b", null, 10)]);
  expect(group).toMatchObject({ running: true, failed: false });
});
