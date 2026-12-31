import { describe, expect, test } from "bun:test";
import {
  type DispatchInput,
  editedValues,
  initialValues,
  parseDispatchInputs,
  serializeInputs,
  validateInputs,
} from "./parseDispatchInputs";

const WORKFLOW = `
on:
  push:
  schedule:
    - cron: "0 4 * * 1"
  workflow_dispatch:
    inputs:
      channel: { type: choice, required: true, options: [stable, nightly], description: Channel }
      tag: { required: true }
      count: { type: number, default: 3 }
      dry_run: { type: boolean, default: true }
      target: { type: environment }
      note:
`;

describe("the Run workflow form", () => {
  const schema = parseDispatchInputs(WORKFLOW);

  test("reads triggers, schedules and every input type", () => {
    expect(schema.dispatchable).toBe(true);
    expect(schema.triggers).toEqual(["push", "schedule", "workflow_dispatch"]);
    expect(schema.schedules).toEqual(["0 4 * * 1"]);
    expect(schema.inputs.map((i) => [i.key, i.type, i.required])).toEqual([
      ["channel", "choice", true],
      ["tag", "string", true],
      ["count", "number", false],
      ["dry_run", "boolean", false],
      ["target", "environment", false],
      ["note", "string", false],
    ]);
  });

  test.each([
    ["on: workflow_dispatch", true],
    ["on: [push, workflow_dispatch]", true],
    ["on:\n  workflow_dispatch:", true],
    ["on: push", false],
  ])("%s", (source, dispatchable) => {
    expect(parseDispatchInputs(source)).toMatchObject({ dispatchable, inputs: [] });
  });

  test("a broken file says so instead of looking undispatchable", () => {
    expect(parseDispatchInputs("on: [push").error).toBeDefined();
    expect(parseDispatchInputs("just text").error).toBeDefined();
  });

  test("starts from the defaults, and the first option of a choice", () => {
    expect(initialValues(schema.inputs)).toEqual({
      channel: "stable",
      tag: "",
      count: "3",
      dry_run: true,
      target: "",
      note: "",
    });
  });

  test("points at each wrong input", () => {
    const values = { ...initialValues(schema.inputs), channel: "beta", count: "many" };
    expect(Object.keys(validateInputs(schema.inputs, values)).sort()).toEqual([
      "channel",
      "count",
      "tag",
    ]);
    expect(validateInputs(schema.inputs, { ...initialValues(schema.inputs), tag: "v1" })).toEqual(
      {},
    );
  });

  test("sends text, leaves empty inputs out, but keeps a default that was cleared", () => {
    const values = { ...initialValues(schema.inputs), tag: "v1", count: "" };
    expect(serializeInputs(schema.inputs, values)).toEqual({
      channel: "stable",
      tag: "v1",
      count: "",
      dry_run: "true",
    });
  });
});

test("edits that don't fit the input on another branch give way to its default", () => {
  const input = (over: Partial<DispatchInput>): DispatchInput[] => [
    { key: "a", type: "string", required: false, ...over },
  ];
  const typed = { a: { type: "string", value: "beta" } } as const;
  expect(editedValues(input({ default: "x" }), typed)).toEqual({ a: "beta" });
  expect(editedValues(input({ type: "boolean", default: "true" }), typed)).toEqual({ a: true });
  const picked = { a: { type: "choice", value: "beta" } } as const;
  const choice = (options: string[]) => input({ type: "choice", options });
  expect(editedValues(choice(["stable", "beta"]), picked)).toEqual({ a: "beta" });
  expect(editedValues(choice(["stable"]), picked)).toEqual({ a: "stable" });
  const none = { a: { type: "choice", value: "" } } as const;
  expect(editedValues(choice(["stable"]), none)).toEqual({ a: "" });
});
