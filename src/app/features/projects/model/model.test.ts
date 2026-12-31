import { describe, expect, test } from "bun:test";
import { reorder } from "../data/mutations";
import type { Field, Item } from "../data/types";
import {
  evaluate,
  formatFilter,
  localDay,
  parseFilter,
  pillsToTerms,
  quote,
  RAW,
  splitValues,
  supported,
  termsToPills,
} from "./filter";
import { groupByField, groupItems, sortItems } from "./grouping";
import { hasEditor, iterationPhase, projectSchema, statusKind } from "./schema";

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
    moreLabels: 0,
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
    // Free text and unknown qualifiers go to GitHub instead of being ignored.
    expect(evaluate(schema, a, parseFilter("encrypt"), "octo")).toBe(null);
    expect(evaluate(schema, a, parseFilter("no:nonsense"), "octo")).toBe(null);
    expect(evaluate(schema, a, parseFilter("parent-issue:o/r#1"), "octo")).toBe(null);
  });
  const hit = (q: string, i: Item, s = schema) => evaluate(s, i, parseFilter(q), "octo");
  test("drafts are open issues, as on GitHub", () => {
    const draft = item("9", { type: "DraftIssue", state: null });
    expect(hit("is:open", draft)).toBe(true);
    expect(hit("is:issue", draft)).toBe(true);
    expect(hit("is:draft", draft)).toBe(true);
    expect(hit("is:draft", item("8", { type: "PullRequest", isDraftPr: false }))).toBe(false);
  });
  test("compares whole values with wildcards", () => {
    const i = item("1", { title: "Copilot code review" });
    expect(hit("title:copilot", i)).toBe(false);
    expect(hit("title:copilot*", i)).toBe(true);
    expect(hit("title:*CODE*", i)).toBe(true);
    expect(hit("repo:hushbox", i)).toBe(false);
    expect(hit("repo:*/hushbox", i)).toBe(true);
  });
  test("numbers and dates take comparisons and ranges", () => {
    const due: Field = { id: "f_due", name: "Due date", dataType: "DATE" };
    const s = projectSchema([...schema.fields, due]);
    const day = (n: number) => localDay(new Date(Date.now() + n * 86_400_000));
    const i: Item = {
      ...item(
        "1",
        {},
        { f_est: { kind: "number", number: 3 }, f_due: { kind: "date", date: day(-1) } },
      ),
      updatedAt: new Date(Date.now() - 10 * 86_400_000).toISOString(),
    };
    expect(hit("estimate:>=3", i, s)).toBe(true);
    expect(hit("estimate:>3", i, s)).toBe(false);
    expect(hit("estimate:1..3", i, s)).toBe(true);
    expect(hit("due-date:<@today", i, s)).toBe(true);
    expect(hit("due-date:@today-1d", i, s)).toBe(true);
    expect(hit("due-date:@today..@today+1w", i, s)).toBe(false);
    expect(hit("-due-date:<=@today", i, s)).toBe(false);
    expect(hit("last-updated:7days", i, s)).toBe(true);
    expect(hit("last-updated:14days", i, s)).toBe(false);
    expect(hit("updated:>@today-7d", i, s)).toBe(false);
    // No value never matches a comparison, so the negation does.
    expect(hit("-due-date:<=@today", item("2"), s)).toBe(true);
    expect(hit("due-date:soon", i, s)).toBe(null);
  });
  test("iterations resolve @current with offsets and ranges", () => {
    const at = (n: number) => localDay(new Date(Date.now() + n * 86_400_000));
    const field: Field = {
      ...iteration,
      configuration: {
        duration: 14,
        startDay: 1,
        iterations: [
          { id: "now", title: "Now", startDate: at(-3), duration: 14 },
          { id: "soon", title: "Soon", startDate: at(11), duration: 14 },
        ],
        completedIterations: [{ id: "old", title: "Old", startDate: at(-17), duration: 14 }],
      },
    };
    const s = projectSchema([field]);
    const inIt = (iterationId: string) =>
      item("1", {}, { f_it: { kind: "iteration", iterationId } });
    expect(hit("iteration:@current", inIt("now"), s)).toBe(true);
    expect(hit("iteration:@next", inIt("soon"), s)).toBe(true);
    expect(hit("iteration:@previous", inIt("old"), s)).toBe(true);
    expect(hit("iteration:@current+1", inIt("soon"), s)).toBe(true);
    expect(hit("iteration:>=@current", inIt("old"), s)).toBe(false);
    expect(hit("iteration:Old..Now", inIt("now"), s)).toBe(true);
    expect(hit("iteration:Unknown", inIt("now"), s)).toBe(null);
  });
  test("pills keep every term, its values and the order", () => {
    const q = 'status:"In progress",Todo encrypt -label:bug no:assignee nonsense:x';
    const pills = termsToPills(parseFilter(q), (k) => k !== "nonsense");
    expect(pills.map((p) => p.fieldId)).toEqual(["status", RAW, "label", "no", RAW]);
    expect(formatFilter(pillsToTerms(pills))).toBe(q);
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

describe("saved view grouping and sorting", () => {
  const due: Field = { id: "f_due", name: "Due", dataType: "DATE" };
  const wide = projectSchema([
    { id: "f_title", name: "Title", dataType: "TITLE" },
    { id: "f_who", name: "Assignees", dataType: "ASSIGNEES" },
    { id: "f_repo", name: "Repository", dataType: "REPOSITORY" },
    { id: "f_mile", name: "Milestone", dataType: "MILESTONE" },
    { id: "f_labels", name: "Labels", dataType: "LABELS" },
    priority,
    estimate,
    due,
  ]);
  const est = (n: number) => ({ f_est: { kind: "number" as const, number: n } });

  test("maps a view's group field to a grouping we can show", () => {
    expect(groupByField(wide, "f_who")).toEqual({ kind: "assignee" });
    expect(groupByField(wide, "f_repo")).toEqual({ kind: "repository" });
    expect(groupByField(wide, "f_mile")).toEqual({ kind: "milestone" });
    expect(groupByField(wide, "f_pri")).toEqual({ kind: "field", fieldId: "f_pri" });
    expect(groupByField(wide, "f_labels")).toEqual({ kind: "none" });
    expect(groupByField(wide, "deleted")).toEqual({ kind: "none" });
    expect(groupByField(wide, undefined)).toEqual({ kind: "none" });
  });

  test("groups numbers in numeric order, items without a value first", () => {
    const groups = groupItems(
      wide,
      [item("1", {}, est(10)), item("2", {}, est(2)), item("3"), item("4", {}, est(10))],
      { kind: "field", fieldId: "f_est" },
    );
    expect(groups.map((g) => [g.label, g.items.map((i) => i.id)])).toEqual([
      ["No Estimate", ["3"]],
      ["2", ["2"]],
      ["10", ["1", "4"]],
    ]);
  });

  test("labels date groups as days without shifting them", () => {
    const groups = groupItems(
      wide,
      [item("1", {}, { f_due: { kind: "date", date: "2026-12-01" } })],
      { kind: "field", fieldId: "f_due" },
    );
    expect(groups[1]?.label).toBe("Dec 1, 2026");
  });

  test("a second sort breaks ties and empty values stay last", () => {
    const p = (id: string, option: string | null, n: number) =>
      item(
        id,
        {},
        {
          ...est(n),
          ...(option ? { f_pri: { kind: "option" as const, optionId: option } } : {}),
        },
      );
    const list = [p("1", "p1", 1), p("2", null, 9), p("3", "p0", 1), p("4", "p1", 5)];
    const ids = (dir: "ASC" | "DESC") =>
      sortItems(wide, list, [
        { fieldId: "f_pri", direction: dir },
        { fieldId: "f_est", direction: "DESC" },
      ]).map((i) => i.id);
    expect(ids("ASC")).toEqual(["3", "4", "1", "2"]);
    expect(ids("DESC")).toEqual(["4", "1", "3", "2"]);
  });
});

describe("field kinds", () => {
  test("number groups sort by value, not as text", () => {
    const items = [10, 9, 100].map((number, n) =>
      item(`PVTI_${n}`, {}, { f_est: { kind: "number", number } }),
    );
    const groups = groupItems(schema, items, { kind: "field", fieldId: "f_est" });
    expect(groups.filter((g) => g.items.length).map((g) => g.label)).toEqual(["9", "10", "100"]);
  });

  test("multi-select fields are shown but neither edited, grouped nor filtered here", () => {
    const areas: Field = { id: "f_areas", name: "Areas", dataType: "MULTI_SELECT", options: [] };
    const s = projectSchema([areas]);
    expect(s.custom).toEqual([areas]);
    expect(hasEditor(areas)).toBe(false);
    expect(groupByField(s, areas.id)).toEqual({ kind: "none" });
    expect(supported(s, parseFilter("areas:Web")[0]!)).toBe(false);
  });

  test("a picked value with a comma stays one value", () => {
    expect(splitValues(quote("Web, mobile"))).toEqual(["Web, mobile"]);
  });
});
