import { describe, expect, test } from "bun:test";
import { reorder } from "../data/mutations";
import type { Field, Item } from "../data/types";
import { evaluate, formatFilter, parseFilter, pillsToTerms, termsToPills } from "./filter";
import { groupItems, sortItems } from "./grouping";
import { iterationPhase, projectSchema, statusKind } from "./schema";

const status: Field = {
  id: "f_status",
  name: "Status",
  dataType: "SINGLE_SELECT",
  options: [
    { id: "o_backlog", name: "Backlog", color: "GRAY" },
    { id: "o_todo", name: "Todo", color: "GRAY" },
    { id: "o_prog", name: "In progress", color: "YELLOW" },
    { id: "o_review", name: "In review", color: "BLUE" },
    { id: "o_done", name: "Done", color: "GREEN" },
    { id: "o_cancel", name: "Won't do", color: "GRAY" },
  ],
};
const priority: Field = {
  id: "f_pri",
  name: "Priority",
  dataType: "SINGLE_SELECT",
  options: [
    { id: "p0", name: "P0", color: "RED" },
    { id: "p1", name: "P1", color: "ORANGE" },
  ],
};
const iteration: Field = {
  id: "f_it",
  name: "Iteration",
  dataType: "ITERATION",
  configuration: {
    duration: 14,
    startDay: 1,
    iterations: [
      { id: "it2", title: "Sprint 2", startDate: "2026-11-23", duration: 14 },
      { id: "it3", title: "Sprint 3", startDate: "2026-12-07", duration: 14 },
    ],
    completedIterations: [{ id: "it1", title: "Sprint 1", startDate: "2026-11-09", duration: 14 }],
  },
};
const estimate: Field = { id: "f_est", name: "Estimate", dataType: "NUMBER" };
const schema = projectSchema([
  { id: "f_title", name: "Title", dataType: "TITLE" },
  status,
  priority,
  iteration,
  estimate,
]);

const item = (
  id: string,
  over: Partial<Item["content"]> = {},
  values: Item["values"] = {},
): Item => ({
  id,
  key: Number(id.replace(/\D/g, "")) || 1,
  isArchived: false,
  createdAt: "2026-11-01T00:00:00Z",
  updatedAt: "2026-11-01T00:00:00Z",
  values,
  content: {
    type: "Issue",
    id: `I_${id}`,
    title: `Item ${id}`,
    number: 1,
    url: null,
    state: "OPEN",
    stateReason: null,
    isDraftPr: false,
    repository: { id: "R", name: "hushbox", nameWithOwner: "octo/hushbox", owner: "octo" },
    assignees: [],
    labels: [],
    milestone: null,
    subIssues: null,
    linkedPrs: [],
    viewerCanUpdate: true,
    updatedAt: "2026-11-01T00:00:00Z",
    ...over,
  },
});

describe("schema", () => {
  test("detects status, priority, iteration and sum fields", () => {
    expect(schema.status?.id).toBe("f_status");
    expect(schema.priority?.id).toBe("f_pri");
    expect(schema.iteration?.id).toBe("f_it");
    expect(schema.sum?.id).toBe("f_est");
  });
  test("classifies status options like Linear", () => {
    expect(statusKind(status, undefined).kind).toBe("none");
    expect(statusKind(status, "o_backlog").kind).toBe("backlog");
    expect(statusKind(status, "o_todo").kind).toBe("todo");
    expect(statusKind(status, "o_prog")).toEqual({ kind: "progress", fraction: 0.25 });
    expect(statusKind(status, "o_review")).toEqual({ kind: "progress", fraction: 0.75 });
    expect(statusKind(status, "o_done").kind).toBe("done");
    expect(statusKind(status, "o_cancel").kind).toBe("canceled");
  });
  test("iteration phases", () => {
    const now = Date.parse("2026-12-01T12:00:00Z");
    expect(iterationPhase(iteration, "it2", now)).toBe("current");
    expect(iterationPhase(iteration, "it3", now)).toBe("next");
    expect(iterationPhase(iteration, "it1", now)).toBe("previous");
  });
});

describe("filter", () => {
  test("round-trips GitHub syntax with quotes and negation", () => {
    const q = 'status:"In progress",Todo -label:bug is:open encrypt';
    expect(formatFilter(parseFilter(q))).toBe(q);
  });
  test("evaluates fields, built-ins, @me and iteration phases", () => {
    const a = item(
      "1",
      {
        assignees: [{ login: "octo", avatarUrl: "" }],
        labels: [{ id: "l", name: "bug", color: "f00" }],
      },
      { f_status: { kind: "option", optionId: "o_prog" } },
    );
    const terms = parseFilter('status:"In progress" assignee:@me');
    expect(evaluate(schema, a, terms, "octo")).toBe(true);
    expect(evaluate(schema, a, parseFilter("-label:bug"), "octo")).toBe(false);
    expect(evaluate(schema, a, parseFilter("no:iteration"), "octo")).toBe(true);
    expect(evaluate(schema, a, parseFilter("updated:>@today-7d"), "octo")).toBe(null);
  });
  test("pills ⇄ terms", () => {
    const { pills, rest } = termsToPills(parseFilter("status:Todo -label:bug no:assignee"));
    expect(pills).toEqual([
      { fieldId: "status", op: "is", value: "Todo" },
      { fieldId: "label", op: "is_not", value: "bug" },
    ]);
    expect(rest.map((t) => t.raw)).toEqual(["no:assignee"]);
    expect(formatFilter(pillsToTerms(pills))).toBe("status:Todo -label:bug");
  });
});

describe("grouping and order", () => {
  const items = [
    item(
      "1",
      {},
      { f_status: { kind: "option", optionId: "o_done" }, f_est: { kind: "number", number: 3 } },
    ),
    item("2", {}, {}),
    item(
      "3",
      {},
      { f_status: { kind: "option", optionId: "o_done" }, f_est: { kind: "number", number: 2 } },
    ),
  ];
  test("groups by status with No Status first and sums estimates", () => {
    const groups = groupItems(schema, items, { kind: "field", fieldId: "f_status" });
    expect(groups[0]!.label).toBe("No Status");
    expect(groups[0]!.items.map((i) => i.id)).toEqual(["2"]);
    const done = groups.find((g) => g.key === "o_done")!;
    expect(done.items.map((i) => i.id)).toEqual(["1", "3"]);
    expect(done.sum).toBe(5);
  });
  test("labels iteration groups Current/Next", () => {
    const groups = groupItems(
      schema,
      items,
      { kind: "field", fieldId: "f_it" },
      Date.parse("2026-12-01T00:00:00Z"),
    );
    expect(groups.map((g) => g.label).slice(0, 3)).toEqual([
      "No Iteration",
      "Current · Sprint 2",
      "Next · Sprint 3",
    ]);
  });
  test("sort keeps empty values last and is stable", () => {
    expect(
      sortItems(schema, items, { fieldId: "f_est", direction: "ASC" }).map((i) => i.id),
    ).toEqual(["3", "1", "2"]);
    expect(
      sortItems(schema, items, { fieldId: "f_est", direction: "DESC" }).map((i) => i.id),
    ).toEqual(["1", "3", "2"]);
  });
  test("reorder places an item after another, or first", () => {
    expect(reorder(items, "3", null).map((i) => i.id)).toEqual(["3", "1", "2"]);
    expect(reorder(items, "1", "3").map((i) => i.id)).toEqual(["2", "3", "1"]);
  });
});
