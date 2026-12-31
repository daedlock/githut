import { parseDocument } from "yaml";

// ─── parseDispatchInputs ───────────────────────────────────────────────────
//
// Reads what starts a workflow: its triggers, its schedules and, when it can be
// run by hand, the inputs that drive the "Run workflow" form.
//
// `on` comes as a string, a list or a map, and `workflow_dispatch` may be null.

export type DispatchInputType = "string" | "choice" | "boolean" | "environment" | "number";

export type DispatchInput = {
  key: string;
  type: DispatchInputType;
  description?: string;
  /** As text, the way GitHub receives it. Booleans are "true" or "false". */
  default?: string;
  required: boolean;
  options?: string[];
};

export type WorkflowDispatchSchema = {
  dispatchable: boolean;
  inputs: DispatchInput[];
  triggers: string[];
  /** Cron expressions, in UTC. */
  schedules: string[];
  /** The file is not a readable workflow, so nothing above can be trusted. */
  error?: string;
};

export type DispatchValues = Record<string, string | boolean>;

const TYPES: DispatchInputType[] = ["string", "choice", "boolean", "environment", "number"];

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

const scalar = (value: unknown): string | undefined =>
  typeof value === "string" || typeof value === "number" || typeof value === "boolean"
    ? String(value)
    : undefined;

export function parseDispatchInputs(source: string): WorkflowDispatchSchema {
  const none = { dispatchable: false, inputs: [], triggers: [], schedules: [] };
  let data: unknown;
  try {
    // Workflows are untrusted input: bound alias expansion.
    const doc = parseDocument(source);
    if (doc.errors.length) return { ...none, error: doc.errors[0]!.message.split("\n")[0] };
    data = doc.toJS({ maxAliasCount: 100 });
  } catch (error) {
    return {
      ...none,
      error: error instanceof Error ? error.message : "The file is not valid YAML.",
    };
  }
  if (!record(data)) return { ...none, error: "The file has no workflow in it." };
  const on = data.on;
  const triggers =
    typeof on === "string"
      ? [on]
      : Array.isArray(on)
        ? on.filter((t): t is string => typeof t === "string")
        : record(on)
          ? Object.keys(on)
          : [];
  const events = record(on) ? on : {};
  const dispatch = events.workflow_dispatch;
  const inputs = record(dispatch) && record(dispatch.inputs) ? dispatch.inputs : {};
  return {
    dispatchable: triggers.includes("workflow_dispatch"),
    triggers,
    schedules: Array.isArray(events.schedule)
      ? events.schedule.flatMap((s) => (record(s) && typeof s.cron === "string" ? [s.cron] : []))
      : [],
    inputs: Object.entries(inputs).map(([key, value]) => parseInput(key, value)),
  };
}

function parseInput(key: string, value: unknown): DispatchInput {
  const raw = record(value) ? value : {};
  const type = TYPES.find((t) => t === raw.type) ?? "string";
  const input: DispatchInput = { key, type, required: raw.required === true };
  const description = scalar(raw.description);
  if (description) input.description = description;
  const fallback = scalar(raw.default);
  if (fallback !== undefined) input.default = fallback;
  if (type === "choice")
    input.options = Array.isArray(raw.options)
      ? raw.options.map(scalar).filter((o): o is string => o !== undefined)
      : [];
  return input;
}

export function initialValues(inputs: DispatchInput[]): DispatchValues {
  return Object.fromEntries(
    inputs.map((input) => {
      if (input.type === "boolean") return [input.key, input.default === "true"];
      if (input.default !== undefined) return [input.key, input.default];
      // GitHub's own form preselects the first option too.
      return [input.key, input.type === "choice" ? (input.options?.[0] ?? "") : ""];
    }),
  );
}

/** What was typed, with the type its input had then. */
export type DispatchEdits = Record<string, { type: DispatchInputType; value: string | boolean }>;

/** The defaults with the edits that still fit: another ref can define an input differently. */
export function editedValues(inputs: DispatchInput[], edits: DispatchEdits): DispatchValues {
  const values = initialValues(inputs);
  for (const input of inputs) {
    const edit = edits[input.key];
    if (edit?.type !== input.type) continue;
    const offered =
      input.type !== "choice" ||
      (edit.value === "" ? !input.required : !!input.options?.includes(String(edit.value)));
    if (offered) values[input.key] = edit.value;
  }
  return values;
}

/** What is wrong with each input, by key. */
export function validateInputs(
  inputs: DispatchInput[],
  values: DispatchValues,
): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const input of inputs) {
    if (input.type === "boolean") continue;
    const value = String(values[input.key] ?? "").trim();
    if (!value) {
      if (input.required) errors[input.key] = "This input is required.";
    } else if (input.type === "number" && !Number.isFinite(Number(value))) {
      errors[input.key] = "Enter a number.";
    } else if (input.type === "choice" && !input.options?.includes(value)) {
      errors[input.key] = "Choose one of the options.";
    }
  }
  return errors;
}

/** GitHub takes strings. An input left empty that has no default is left out. */
export function serializeInputs(
  inputs: DispatchInput[],
  values: DispatchValues,
): Record<string, string> {
  return Object.fromEntries(
    inputs
      .map((input) => [input.key, String(values[input.key] ?? "")] as const)
      .filter(([key, value]) => value !== "" || inputs.find((i) => i.key === key)?.default),
  );
}
