/**
 * GitHub Projects filter syntax: parse, format and evaluate locally.
 *
 * What we can evaluate here matches GitHub's own engine (checked against
 * items(query:) on real projects); every other term makes the whole filter go
 * to GitHub, so a term is never silently ignored (docs/design/projects.md §10).
 */
import type { ActiveFilter } from "@/app/components/ui/filter-bar";
import type { Field, Item, Iteration } from "../data/types";
import { iterationOf, iterationRange, type ProjectSchema } from "./schema";

export interface Term {
  key: string | null;
  negate: boolean;
  values: string[];
  raw: string;
}

/** Split on whitespace outside quotes. */
export function tokenize(query: string): string[] {
  const out: string[] = [];
  let cur = "";
  let quoted = false;
  for (const ch of query.trim()) {
    if (ch === '"') quoted = !quoted;
    if (/\s/.test(ch) && !quoted) {
      if (cur) out.push(cur);
      cur = "";
    } else cur += ch;
  }
  if (cur) out.push(cur);
  return out;
}

const unquote = (s: string) => s.replace(/^"(.*)"$/, "$1");

/** Split comma-separated values, respecting quotes. */
export function splitValues(s: string) {
  const out: string[] = [];
  let cur = "";
  let quoted = false;
  for (const ch of s) {
    if (ch === '"') {
      quoted = !quoted;
      continue;
    }
    if (ch === "," && !quoted) {
      out.push(cur);
      cur = "";
    } else cur += ch;
  }
  out.push(cur);
  return out.map((v) => v.trim()).filter(Boolean);
}

export function parseFilter(query: string | null | undefined): Term[] {
  return tokenize(query ?? "").map((raw) => {
    const negate = raw.startsWith("-") && raw.includes(":");
    const body = negate ? raw.slice(1) : raw;
    const colon = body.indexOf(":");
    if (colon <= 0) return { key: null, negate: false, values: [unquote(body)], raw };
    return {
      key: body.slice(0, colon).toLowerCase(),
      negate,
      values: splitValues(body.slice(colon + 1)),
      raw,
    };
  });
}

export const quote = (v: string) => (/[\s,"]/.test(v) ? `"${v.replace(/"/g, "")}"` : v);

export function formatTerm(t: Term) {
  if (!t.key) return t.values.map(quote).join(" ");
  return `${t.negate ? "-" : ""}${t.key}:${t.values.map(quote).join(",")}`;
}

export const formatFilter = (terms: Term[]) => terms.map(formatTerm).join(" ").trim();

const norm = (s: string) => s.toLowerCase().replace(/[\s_-]+/g, "");

/** The schema field a qualifier names, if any. */
export function fieldForKey(schema: ProjectSchema, key: string) {
  const k = norm(key);
  return schema.custom.find((f) => norm(f.name) === k) ?? null;
}

/** The qualifier GitHub uses for a field name. */
export const qualifier = (name: string) => name.trim().toLowerCase().replace(/\s+/g, "-");

const ALIAS: Record<string, string> = {
  assignees: "assignee",
  labels: "label",
  repository: "repo",
};

const IS = new Set(["open", "closed", "merged", "draft", "issue", "pr"]);
const PRESENCE = new Set(["assignee", "label", "milestone", "status", "title", "repo"]);

/** Can we evaluate this term in the browser exactly as GitHub would? */
export function supported(schema: ProjectSchema, t: Term): boolean {
  // Free text also searches fields we don't load.
  if (!t.key || !t.values.length) return false;
  const key = ALIAS[t.key] ?? t.key;
  switch (key) {
    case "is":
      return t.values.every((v) => IS.has(v.toLowerCase()));
    case "assignee":
    case "label":
    case "repo":
    case "milestone":
    case "title":
    case "reason":
      return true;
    case "last-updated":
      return t.values.every((v) => /^\d+\s*days?$/i.test(v));
    case "updated":
    case "created":
      return t.values.every((v) => parseRange(v, dateValue) !== null);
    case "no":
    case "has":
      return t.values.every((v) => {
        const k = ALIAS[v.toLowerCase()] ?? v.toLowerCase();
        return PRESENCE.has(k) || !!fieldForKey(schema, k);
      });
  }
  const f = fieldForKey(schema, key);
  switch (f?.dataType) {
    case "TEXT":
    case "SINGLE_SELECT":
      return true;
    case "ITERATION":
      return t.values.every((v) => parseRange(v, iterationValue(f)) !== null);
    case "NUMBER":
      return t.values.every((v) => parseRange(v, numberValue) !== null);
    case "DATE":
      return t.values.every((v) => parseRange(v, dateValue) !== null);
    default:
      return false;
  }
}

/** GitHub compares whole values, ignoring case, with `*` as a wildcard. */
function matches(value: string | null | undefined, want: string) {
  if (value == null) return false;
  if (!want.includes("*")) return value.toLowerCase() === want.toLowerCase();
  const pattern = want
    .split("*")
    .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .join(".*");
  return new RegExp(`^${pattern}$`, "is").test(value);
}

// ─── Comparisons and ranges ─────────────────────────────────────────────────

type Comparable = string | number;
/** Bounds of `>x`, `<=x`, `x..y`, `*..y` or a plain value. */
interface Range {
  min: Comparable | null;
  max: Comparable | null;
  minOpen: boolean;
  maxOpen: boolean;
}

function parseRange(raw: string, read: (s: string) => Comparable | null): Range | null {
  const s = raw.trim();
  const closed = { minOpen: false, maxOpen: false };
  if (s.includes("..")) {
    const [a = "", b = ""] = s.split("..").map((x) => x.trim());
    const min = a === "*" ? null : read(a);
    const max = b === "*" ? null : read(b);
    if ((a !== "*" && min === null) || (b !== "*" && max === null)) return null;
    return { min, max, ...closed };
  }
  const [, op = "", rest = ""] = /^(>=|<=|>|<)?(.*)$/s.exec(s) ?? [];
  const value = read(rest.trim());
  if (value === null) return null;
  if (op.startsWith(">")) return { min: value, max: null, minOpen: op === ">", maxOpen: false };
  if (op.startsWith("<")) return { min: null, max: value, minOpen: false, maxOpen: op === "<" };
  return { min: value, max: value, ...closed };
}

function inRange(value: Comparable | null | undefined, r: Range | null) {
  if (value == null || !r) return false;
  if (r.min !== null && (r.minOpen ? value <= r.min : value < r.min)) return false;
  if (r.max !== null && (r.maxOpen ? value >= r.max : value > r.max)) return false;
  return true;
}

const numberValue = (s: string) => (s !== "" && Number.isFinite(Number(s)) ? Number(s) : null);

/** The local calendar day of a moment, as YYYY-MM-DD. */
export function localDay(date = new Date()) {
  const two = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

/** `2026-03-01` or `@today`, `@today-7d`, `@today+2w`, `@today-1m`. */
function dateValue(s: string): string | null {
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const m = /^@today(?:([+-])(\d+)([dwmqy])?)?$/i.exec(s);
  if (!m) return null;
  const d = new Date();
  const n = (m[1] === "-" ? -1 : 1) * Number(m[2] ?? 0);
  const unit = (m[3] ?? "d").toLowerCase();
  if (unit === "d" || unit === "w") d.setDate(d.getDate() + n * (unit === "w" ? 7 : 1));
  else {
    const date = d.getDate();
    d.setDate(1);
    d.setMonth(d.getMonth() + n * (unit === "y" ? 12 : unit === "q" ? 3 : 1));
    // Dec 31 minus a month is Nov 30, not Dec 1.
    d.setDate(Math.min(date, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
  }
  return localDay(d);
}

const NOWHERE = "none";
/** An iteration name or `@current`, `@next`, `@previous`, `@current+2`, as its start date. */
const iterationValue = (field: Field) => (s: string) => {
  const all: Iteration[] = [
    ...(field.configuration?.completedIterations ?? []),
    ...(field.configuration?.iterations ?? []),
  ].sort((a, b) => a.startDate.localeCompare(b.startDate));
  const m = /^@(current|next|previous)(?:([+-])(\d+))?$/i.exec(s);
  if (!m) return all.find((it) => matches(it.title, s))?.startDate ?? null;
  const now = Date.now();
  const at = all.findIndex((it) => {
    const r = iterationRange(it);
    return r.start <= now && now < r.end;
  });
  // Between iterations, "next" is the first one still ahead and "previous" the last one behind.
  const upcoming = all.findIndex((it) => iterationRange(it).start > now);
  const ahead = upcoming < 0 ? all.length : upcoming;
  const word = m[1]!.toLowerCase();
  const base = word === "current" ? at : word === "next" ? ahead : at >= 0 ? at - 1 : ahead - 1;
  if (word === "current" && at < 0) return NOWHERE;
  return all[base + (m[2] === "-" ? -1 : 1) * Number(m[3] ?? 0)]?.startDate ?? NOWHERE;
};

// ─── Evaluation ─────────────────────────────────────────────────────────────

/** Evaluate one term; null if only GitHub can. */
export function evaluateTerm(
  schema: ProjectSchema,
  item: Item,
  t: Term,
  viewer: string | null,
): boolean | null {
  if (!supported(schema, t)) return null;
  const result = positive(schema, item, t, viewer);
  return t.negate ? !result : result;
}

function positive(schema: ProjectSchema, item: Item, t: Term, viewer: string | null): boolean {
  const c = item.content;
  const any = (pred: (v: string) => boolean) => t.values.some(pred);
  const key = ALIAS[t.key!] ?? t.key!;
  // The item's own timestamps, not the issue's; GitHub buckets them by UTC day.
  const day = (iso: string) => iso.slice(0, 10) || null;
  const has = (raw: string) => {
    const k = ALIAS[raw.toLowerCase()] ?? raw.toLowerCase();
    const f = fieldForKey(schema, k);
    if (f) return item.values[f.id] != null;
    switch (k) {
      case "assignee":
        return c.assignees.length > 0;
      case "label":
        return c.labels.length > 0;
      case "milestone":
        return !!c.milestone;
      case "repo":
        return !!c.repository;
      default:
        return true;
    }
  };
  switch (key) {
    case "is":
      return any((v) => {
        switch (v.toLowerCase()) {
          // Draft issues are open issues to GitHub.
          case "open":
            return c.state === "OPEN" || c.type === "DraftIssue";
          case "closed":
            return c.state === "CLOSED" || c.state === "MERGED";
          case "merged":
            return c.state === "MERGED";
          case "draft":
            return c.type === "DraftIssue" || c.isDraftPr;
          case "issue":
            return c.type === "Issue" || c.type === "DraftIssue";
          default:
            return c.type === "PullRequest";
        }
      });
    case "assignee":
      return any((v) => {
        const login = v === "@me" ? viewer : v;
        return !!login && c.assignees.some((a) => matches(a.login, login));
      });
    case "label":
      return any((v) => c.labels.some((l) => matches(l.name, v)));
    case "repo":
      return any((v) => matches(c.repository?.nameWithOwner, v));
    case "milestone":
      return any((v) => matches(c.milestone?.title, v));
    case "title":
      return any((v) => matches(c.title, v));
    case "reason":
      return any((v) => !!c.stateReason && norm(c.stateReason) === norm(v));
    case "last-updated":
      // "Not updated in the last N days".
      return any((v) =>
        inRange(day(item.updatedAt), parseRange(`<=@today-${Number.parseInt(v, 10)}d`, dateValue)),
      );
    case "updated":
      return any((v) => inRange(day(item.updatedAt), parseRange(v, dateValue)));
    case "created":
      return any((v) => inRange(day(item.createdAt), parseRange(v, dateValue)));
    case "no":
      return any((v) => !has(v));
    case "has":
      return any(has);
  }
  const f = fieldForKey(schema, key)!;
  const v = item.values[f.id];
  switch (f.dataType) {
    case "SINGLE_SELECT": {
      const name =
        v?.kind === "option" ? f.options?.find((o) => o.id === v.optionId)?.name : undefined;
      return any((want) => matches(name, want));
    }
    case "ITERATION": {
      const start = iterationOf(schema, item, f)?.iteration.startDate;
      return any((want) => inRange(start, parseRange(want, iterationValue(f))));
    }
    case "NUMBER":
      return any((want) =>
        inRange(v?.kind === "number" ? v.number : null, parseRange(want, numberValue)),
      );
    case "DATE":
      return any((want) =>
        inRange(v?.kind === "date" ? v.date : null, parseRange(want, dateValue)),
      );
    default:
      return any((want) => matches(v?.kind === "text" ? v.text : null, want));
  }
}

/** Evaluate a whole filter: terms AND together. null if any term needs GitHub. */
export function evaluate(
  schema: ProjectSchema,
  item: Item,
  terms: Term[],
  viewer: string | null,
): boolean | null {
  let ok = true;
  for (const t of terms) {
    const r = evaluateTerm(schema, item, t, viewer);
    if (r === null) return null;
    ok &&= r;
  }
  return ok;
}

// ─── Filter pills ⇄ syntax ──────────────────────────────────────────────────

/** Pill field for a term the filter menu has no editor for: its value is the raw text. */
export const RAW = "~raw";

/**
 * One pill per term, in order, so editing one pill never reorders or drops the
 * rest of the filter. Pill field ids are qualifiers; several values are comma-separated.
 */
export function termsToPills(terms: Term[], known: (key: string) => boolean): ActiveFilter[] {
  return terms.map((t) => {
    const key = t.key ? (ALIAS[t.key] ?? t.key) : null;
    if (!key || !t.values.length || !known(key)) return { fieldId: RAW, op: "is", value: t.raw };
    const [only] = t.values;
    return {
      fieldId: key,
      op: t.negate ? "is_not" : "is",
      value: t.values.length === 1 && !only!.includes(",") ? only! : t.values.map(quote).join(","),
    };
  });
}

export const pillsToTerms = (pills: ActiveFilter[]): Term[] =>
  pills.flatMap((p) =>
    p.fieldId === RAW
      ? parseFilter(p.value)
      : [{ key: p.fieldId, negate: p.op === "is_not", values: splitValues(p.value), raw: "" }],
  );
