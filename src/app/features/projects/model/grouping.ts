/**
 * Group and order project items for List, Board lanes and Roadmap rows.
 */
import type { Field, Item, OptionColor } from "../data/types";
import { iterationPhase, iterationRange, numberOf, type ProjectSchema } from "./schema";

export type GroupBy =
  | { kind: "none" }
  | { kind: "field"; fieldId: string }
  | { kind: "assignee" }
  | { kind: "repository" }
  | { kind: "milestone" };

export interface ItemGroup {
  /** Stable key: option/iteration id, login, repo, or "__none". */
  key: string;
  label: string;
  /** For the header lead (glyph, avatar). */
  lead:
    | { kind: "status"; field: Field; optionId: string | undefined }
    | { kind: "priority"; field: Field; optionId: string | undefined }
    | { kind: "option"; color: OptionColor }
    | { kind: "iteration"; phase: "current" | "next" | "previous" | null; range: string }
    | { kind: "person"; avatarUrl: string | null }
    | { kind: "repo" }
    | { kind: "milestone" }
    | { kind: "none" };
  items: Item[];
  /** Field value a new item in this group should take (composer, drag). */
  value:
    | { fieldId: string; kind: "option"; optionId: string }
    | { fieldId: string; kind: "iteration"; iterationId: string }
    | { fieldId: string; kind: "clear" }
    | null;
  sum: number | null;
}

export const NONE = "__none";

export function groupByKey(g: GroupBy) {
  return g.kind === "field" ? `field:${g.fieldId}` : g.kind;
}

export function parseGroupBy(s: string | null | undefined): GroupBy {
  if (!s || s === "none") return { kind: "none" };
  if (s.startsWith("field:")) return { kind: "field", fieldId: s.slice(6) };
  if (s === "assignee" || s === "repository" || s === "milestone") return { kind: s };
  return { kind: "none" };
}

const fmtDay = (ms: number) =>
  new Date(ms).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

export function iterationRangeLabel(start: string, duration: number) {
  const r = iterationRange({ id: "", title: "", startDate: start, duration });
  return `${fmtDay(r.start)} – ${fmtDay(r.end - 86_400_000)}`;
}

/**
 * Group items. Every option/iteration is a group (empty ones are kept so
 * Board lanes and "Show empty groups" work); "No …" comes first, like GitHub.
 */
export function groupItems(
  schema: ProjectSchema,
  items: Item[],
  by: GroupBy,
  now = Date.now(),
): ItemGroup[] {
  const sumOf = (list: Item[]) => {
    if (!schema.sum) return null;
    let total = 0;
    let any = false;
    for (const i of list) {
      const n = numberOf(i, schema.sum);
      if (n != null) {
        total += n;
        any = true;
      }
    }
    return any ? total : null;
  };
  const finish = (groups: ItemGroup[]) => groups.map((g) => ({ ...g, sum: sumOf(g.items) }));

  if (by.kind === "none")
    return finish([
      { key: "__all", label: "All items", lead: { kind: "none" }, items, value: null, sum: null },
    ]);

  if (by.kind === "field") {
    const field = schema.byId.get(by.fieldId);
    if (!field) return groupItems(schema, items, { kind: "none" });
    if (field.dataType === "SINGLE_SELECT") {
      const buckets = new Map<string, Item[]>([[NONE, []]]);
      for (const o of field.options ?? []) buckets.set(o.id, []);
      for (const i of items) {
        const v = i.values[field.id];
        const k = v?.kind === "option" && buckets.has(v.optionId) ? v.optionId : NONE;
        buckets.get(k)!.push(i);
      }
      const isStatus = field.id === schema.status?.id;
      const isPriority = field.id === schema.priority?.id;
      return finish([
        {
          key: NONE,
          label: `No ${field.name}`,
          lead: isStatus
            ? { kind: "status", field, optionId: undefined }
            : isPriority
              ? { kind: "priority", field, optionId: undefined }
              : { kind: "option", color: "GRAY" },
          items: buckets.get(NONE)!,
          value: { fieldId: field.id, kind: "clear" },
          sum: null,
        },
        ...(field.options ?? []).map((o) => ({
          key: o.id,
          label: o.name,
          lead: isStatus
            ? ({ kind: "status", field, optionId: o.id } as const)
            : isPriority
              ? ({ kind: "priority", field, optionId: o.id } as const)
              : ({ kind: "option", color: o.color } as const),
          items: buckets.get(o.id)!,
          value: { fieldId: field.id, kind: "option" as const, optionId: o.id },
          sum: null,
        })),
      ]);
    }
    if (field.dataType === "ITERATION") {
      const open = [...(field.configuration?.iterations ?? [])].sort((a, b) =>
        a.startDate.localeCompare(b.startDate),
      );
      const done = [...(field.configuration?.completedIterations ?? [])].sort((a, b) =>
        b.startDate.localeCompare(a.startDate),
      );
      const buckets = new Map<string, Item[]>([[NONE, []]]);
      for (const it of [...open, ...done]) buckets.set(it.id, []);
      for (const i of items) {
        const v = i.values[field.id];
        const k = v?.kind === "iteration" && buckets.has(v.iterationId) ? v.iterationId : NONE;
        buckets.get(k)!.push(i);
      }
      // Current, Next, then later open iterations by date, then Previous and older (non-empty only).
      const phases = new Map(
        open.concat(done).map((it) => [it.id, iterationPhase(field, it.id, now)]),
      );
      const current = open.filter((it) => phases.get(it.id) === "current");
      const rest = open.filter((it) => phases.get(it.id) !== "current");
      const ordered = [
        ...current,
        ...rest,
        ...done.filter(
          (it) => (buckets.get(it.id)?.length ?? 0) > 0 || phases.get(it.id) === "previous",
        ),
      ];
      return finish([
        {
          key: NONE,
          label: `No ${field.name}`,
          lead: { kind: "iteration", phase: null, range: "" },
          items: buckets.get(NONE)!,
          value: { fieldId: field.id, kind: "clear" },
          sum: null,
        },
        ...ordered.map((it) => {
          const phase = phases.get(it.id) ?? null;
          return {
            key: it.id,
            label: phase ? `${phase[0]!.toUpperCase()}${phase.slice(1)} · ${it.title}` : it.title,
            lead: {
              kind: "iteration" as const,
              phase,
              range: iterationRangeLabel(it.startDate, it.duration),
            },
            items: buckets.get(it.id)!,
            value: { fieldId: field.id, kind: "iteration" as const, iterationId: it.id },
            sum: null,
          };
        }),
      ]);
    }
    return groupItems(schema, items, { kind: "none" });
  }

  // Content groupings (assignee / repository / milestone): order by first appearance.
  const buckets = new Map<string, { label: string; avatar: string | null; items: Item[] }>();
  const add = (key: string, label: string, avatar: string | null, item: Item) => {
    if (!buckets.has(key)) buckets.set(key, { label, avatar, items: [] });
    buckets.get(key)!.items.push(item);
  };
  for (const i of items) {
    const c = i.content;
    if (by.kind === "assignee") {
      if (!c.assignees.length) add(NONE, "No assignee", null, i);
      for (const a of c.assignees) add(a.login, a.login, a.avatarUrl, i);
    } else if (by.kind === "repository") {
      add(c.repository?.nameWithOwner ?? NONE, c.repository?.name ?? "No repository", null, i);
    } else {
      add(c.milestone?.id ?? NONE, c.milestone?.title ?? "No milestone", null, i);
    }
  }
  const entries = [...buckets.entries()].sort(([a], [b]) => (a === NONE ? -1 : b === NONE ? 1 : 0));
  return finish(
    entries.map(([key, b]) => ({
      key,
      label: b.label,
      lead:
        by.kind === "assignee"
          ? { kind: "person", avatarUrl: b.avatar }
          : by.kind === "repository"
            ? { kind: "repo" }
            : { kind: "milestone" },
      items: b.items,
      value: null,
      sum: null,
    })),
  );
}

export type SortBy = { fieldId: string; direction: "ASC" | "DESC" } | null;

/** Manual order (GitHub's project order) unless a sort is given. */
export function sortItems(schema: ProjectSchema, items: Item[], sort: SortBy): Item[] {
  if (!sort) return items;
  const field = schema.byId.get(sort.fieldId);
  const dir = sort.direction === "DESC" ? -1 : 1;
  const keyOf = (i: Item): string | number | null => {
    if (sort.fieldId === "title") return i.content.title.toLowerCase();
    if (sort.fieldId === "updated") return i.content.updatedAt || i.updatedAt;
    if (sort.fieldId === "created") return i.createdAt;
    if (!field) return null;
    const v = i.values[field.id];
    if (!v) return null;
    switch (v.kind) {
      case "option":
        return schema.optionById.get(v.optionId)?.index ?? null;
      case "iteration":
        return schema.iterationById.get(v.iterationId)?.iteration.startDate ?? null;
      case "number":
        return v.number;
      case "date":
        return v.date;
      case "text":
        return v.text.toLowerCase();
    }
  };
  return [...items]
    .map((item, index) => ({ item, index, key: keyOf(item) }))
    .sort((a, b) => {
      // Empty values last regardless of direction, then stable.
      if (a.key == null && b.key == null) return a.index - b.index;
      if (a.key == null) return 1;
      if (b.key == null) return -1;
      if (a.key < b.key) return -dir;
      if (a.key > b.key) return dir;
      return a.index - b.index;
    })
    .map((x) => x.item);
}
