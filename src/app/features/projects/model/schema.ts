/**
 * What a project's fields mean to Githut: which one is Status, Priority, the
 * roadmap dates, the iteration, the sum. Derived once per meta change.
 */
import type { Field, Item, Iteration, OptionColor, SelectOption } from "../data/types";

export type StatusKind = "none" | "backlog" | "todo" | "progress" | "done" | "canceled";

export interface ProjectSchema {
  fields: Field[];
  byId: Map<string, Field>;
  /** User-editable project fields (not the built-ins like Title or Labels). */
  custom: Field[];
  status: Field | null;
  priority: Field | null;
  iteration: Field | null;
  dates: Field[];
  numbers: Field[];
  /** Default roadmap start/target and sum fields, by name. */
  start: Field | null;
  target: Field | null;
  sum: Field | null;
  optionById: Map<string, { field: Field; option: SelectOption; index: number }>;
  iterationById: Map<string, { field: Field; iteration: Iteration; completed: boolean }>;
}

const CUSTOM = new Set(["TEXT", "NUMBER", "DATE", "SINGLE_SELECT", "MULTI_SELECT", "ITERATION"]);

/** Multi-select values are shown, but only GitHub edits them for now. */
export const hasEditor = (field: Field) => field.dataType !== "MULTI_SELECT";

export function projectSchema(fields: Field[]): ProjectSchema {
  const byId = new Map(fields.map((f) => [f.id, f]));
  const custom = fields.filter((f) => CUSTOM.has(f.dataType));
  const selects = custom.filter((f) => f.dataType === "SINGLE_SELECT");
  const status = selects.find((f) => f.name.toLowerCase() === "status") ?? null;
  const priority =
    selects.find((f) => f !== status && /priority|severity|urgency/i.test(f.name)) ?? null;
  const iteration = custom.find((f) => f.dataType === "ITERATION") ?? null;
  const dates = custom.filter((f) => f.dataType === "DATE");
  const numbers = custom.filter((f) => f.dataType === "NUMBER");
  const start = dates.find((f) => /start|begin/i.test(f.name)) ?? dates[0] ?? null;
  const target =
    dates.find((f) => f !== start && /target|due|end|finish|deadline/i.test(f.name)) ??
    dates.find((f) => f !== start) ??
    null;
  const sum = numbers.find((f) => /estimate|points?|size|effort/i.test(f.name)) ?? null;
  const optionById = new Map<string, { field: Field; option: SelectOption; index: number }>();
  for (const f of selects)
    for (const [index, option] of (f.options ?? []).entries())
      optionById.set(option.id, { field: f, option, index });
  const iterationById = new Map<
    string,
    { field: Field; iteration: Iteration; completed: boolean }
  >();
  for (const f of custom.filter((x) => x.dataType === "ITERATION")) {
    for (const it of f.configuration?.iterations ?? [])
      iterationById.set(it.id, { field: f, iteration: it, completed: false });
    for (const it of f.configuration?.completedIterations ?? [])
      iterationById.set(it.id, { field: f, iteration: it, completed: true });
  }
  return {
    fields,
    byId,
    custom,
    status,
    priority,
    iteration,
    dates,
    numbers,
    start,
    target,
    sum,
    optionById,
    iterationById,
  };
}

const DONE = /^(done|complete(d)?|shipped|closed|merged|released|resolved|finished)$/i;
const CANCELED = /cancel|won.?t|wontfix|duplicate|abandon|not planned|rejected|obsolete/i;
const BACKLOG = /backlog|triage|icebox|inbox|someday|later|idea/i;

/** Linear-style progress classification of a status option. */
export function statusKind(
  field: Field,
  optionId: string | undefined,
): { kind: StatusKind; fraction: number } {
  const options = field.options ?? [];
  const option = options.find((o) => o.id === optionId);
  if (!option) return { kind: "none", fraction: 0 };
  if (DONE.test(option.name.trim())) return { kind: "done", fraction: 1 };
  if (CANCELED.test(option.name)) return { kind: "canceled", fraction: 1 };
  if (BACKLOG.test(option.name)) return { kind: "backlog", fraction: 0 };
  // Open options in order: the first is "todo", the rest are in progress.
  const open = options.filter(
    (o) => !DONE.test(o.name.trim()) && !CANCELED.test(o.name) && !BACKLOG.test(o.name),
  );
  const index = open.findIndex((o) => o.id === option.id);
  if (index <= 0) return { kind: "todo", fraction: 0 };
  const steps = open.length - 1;
  // Pie of ¼, ½, ¾: quantize so a 2-step workflow reads "half" not "full".
  const raw = index / (steps + 1);
  return { kind: "progress", fraction: Math.min(0.75, Math.max(0.25, Math.round(raw * 4) / 4)) };
}

export const optionColorVar = (color: OptionColor | null | undefined) =>
  `var(--color-option-${(color ?? "GRAY").toLowerCase()})`;

/** Priority rank for the bars glyph: 0 = urgent … 3 = low; null = none. */
export function priorityRank(field: Field, optionId: string | undefined): number | null {
  const index = field.options?.findIndex((o) => o.id === optionId) ?? -1;
  return index < 0 ? null : Math.min(index, 3);
}

export function fieldValueOf(item: Item, field: Field | null) {
  return field ? item.values[field.id] : undefined;
}

export function optionOf(item: Item, field: Field | null) {
  const v = fieldValueOf(item, field);
  return v?.kind === "option" ? (field?.options?.find((o) => o.id === v.optionId) ?? null) : null;
}

export function iterationOf(
  schema: ProjectSchema,
  item: Item,
  field: Field | null = schema.iteration,
) {
  const v = fieldValueOf(item, field);
  return v?.kind === "iteration" ? (schema.iterationById.get(v.iterationId) ?? null) : null;
}

export function numberOf(item: Item, field: Field | null) {
  const v = fieldValueOf(item, field);
  return v?.kind === "number" ? v.number : null;
}

export function dateOf(item: Item, field: Field | null) {
  const v = fieldValueOf(item, field);
  return v?.kind === "date" ? v.date : null;
}

/** Iteration window in ms (end exclusive). */
export function iterationRange(it: Iteration) {
  const start = Date.parse(`${it.startDate}T00:00:00Z`);
  return { start, end: start + it.duration * 86_400_000 };
}

/** "Current", "Next", "Previous" relative to `now`, else null. */
export function iterationPhase(
  field: Field,
  iterationId: string,
  now = Date.now(),
): "current" | "next" | "previous" | null {
  const open = [...(field.configuration?.iterations ?? [])].sort((a, b) =>
    a.startDate.localeCompare(b.startDate),
  );
  const done = [...(field.configuration?.completedIterations ?? [])].sort((a, b) =>
    b.startDate.localeCompare(a.startDate),
  );
  const currentIndex = open.findIndex((it) => {
    const r = iterationRange(it);
    return r.start <= now && now < r.end;
  });
  const i = open.findIndex((it) => it.id === iterationId);
  if (i >= 0) {
    if (i === currentIndex) return "current";
    if (currentIndex >= 0 ? i === currentIndex + 1 : i === 0) return "next";
    return null;
  }
  return done[0]?.id === iterationId ? "previous" : null;
}

export function isClosed(item: Item) {
  return item.content.state === "CLOSED" || item.content.state === "MERGED";
}

/**
 * Whether a closed or merged item needs its own glyph: only when its Status
 * doesn't already say so ("Done" on a closed issue would say it twice).
 */
export function closedWithoutStatus(schema: ProjectSchema, item: Item): boolean {
  if (!isClosed(item)) return false;
  if (!schema.status) return true;
  const value = item.values[schema.status.id];
  const { kind } = statusKind(schema.status, value?.kind === "option" ? value.optionId : undefined);
  return kind !== "done" && kind !== "canceled";
}
