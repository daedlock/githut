/**
 * GitHub Projects filter syntax: parse, format and evaluate locally.
 *
 * A saved view's filter is evaluated by GitHub itself (items(query:)) so the
 * membership is exact. Locally we evaluate the same syntax for temporary
 * filters and instant feedback; anything we can't evaluate is reported as
 * `unsupported` and shown as a raw pill (docs/design/projects.md §10).
 */
import type { ActiveFilter } from "@/app/components/ui/filter-bar";
import type { Item } from "../data/types";
import { iterationOf, iterationPhase, type ProjectSchema } from "./schema";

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
function splitValues(s: string) {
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

const quote = (v: string) => (/[\s,"]/.test(v) ? `"${v.replace(/"/g, "")}"` : v);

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

const BUILTIN = new Set([
  "is",
  "no",
  "has",
  "assignee",
  "assignees",
  "label",
  "labels",
  "repo",
  "repository",
  "milestone",
  "title",
  "type",
]);

/** Can we evaluate this term in the browser? */
export function supported(schema: ProjectSchema, t: Term) {
  if (!t.key) return true;
  if (BUILTIN.has(t.key)) return true;
  const f = fieldForKey(schema, t.key);
  return !!f && f.dataType !== "DATE" && f.dataType !== "NUMBER";
}

function matchText(hay: string | null | undefined, needle: string) {
  return !!hay && hay.toLowerCase().includes(needle.toLowerCase());
}

/** Evaluate one term; null if it can't be evaluated locally. */
export function evaluateTerm(
  schema: ProjectSchema,
  item: Item,
  t: Term,
  viewer: string | null,
): boolean | null {
  const c = item.content;
  const any = (pred: (v: string) => boolean) => t.values.some(pred);
  let result: boolean | null;
  if (!t.key) {
    const q = t.values[0] ?? "";
    result =
      matchText(c.title, q) ||
      (c.number != null && `#${c.number}`.startsWith(q.startsWith("#") ? q : `#${q}`) && q !== "");
  } else
    switch (t.key) {
      case "is":
        result = any((v) => {
          switch (v.toLowerCase()) {
            case "open":
              return c.state === "OPEN";
            case "closed":
              return c.state === "CLOSED" || c.state === "MERGED";
            case "merged":
              return c.state === "MERGED";
            case "draft":
              return c.type === "DraftIssue" || c.isDraftPr;
            case "issue":
              return c.type === "Issue";
            case "pr":
              return c.type === "PullRequest";
            case "archived":
              return item.isArchived;
            default:
              return false;
          }
        });
        break;
      case "assignee":
      case "assignees":
        result = any((v) => {
          const login = v === "@me" ? viewer : v;
          return c.assignees.some((a) => a.login.toLowerCase() === login?.toLowerCase());
        });
        break;
      case "label":
      case "labels":
        result = any((v) => c.labels.some((l) => l.name.toLowerCase() === v.toLowerCase()));
        break;
      case "repo":
      case "repository":
        result = any((v) => {
          const r = c.repository?.nameWithOwner.toLowerCase();
          return !!r && (r === v.toLowerCase() || r.endsWith(`/${v.toLowerCase()}`));
        });
        break;
      case "milestone":
        result = any((v) => c.milestone?.title.toLowerCase() === v.toLowerCase());
        break;
      case "title":
        result = any((v) => matchText(c.title, v));
        break;
      case "type":
        result = any((v) => {
          const s = v.toLowerCase();
          return (
            (s === "issue" && c.type === "Issue") ||
            (s === "pr" && c.type === "PullRequest") ||
            (s === "draft" && c.type === "DraftIssue")
          );
        });
        break;
      case "no":
      case "has": {
        const present = (key: string) => {
          switch (key) {
            case "assignee":
            case "assignees":
              return c.assignees.length > 0;
            case "label":
            case "labels":
              return c.labels.length > 0;
            case "milestone":
              return !!c.milestone;
            default: {
              const f = fieldForKey(schema, key);
              return f ? item.values[f.id] != null : null;
            }
          }
        };
        const checks = t.values.map((v) => present(v.toLowerCase()));
        if (checks.some((x) => x === null)) return null;
        result = t.key === "has" ? checks.some(Boolean) : checks.some((x) => !x);
        break;
      }
      default: {
        const f = fieldForKey(schema, t.key);
        if (!f) return null;
        const v = item.values[f.id];
        if (f.dataType === "SINGLE_SELECT") {
          const name =
            v?.kind === "option" ? f.options?.find((o) => o.id === v.optionId)?.name : undefined;
          result = any((want) => !!name && name.toLowerCase() === want.toLowerCase());
        } else if (f.dataType === "ITERATION") {
          const it = iterationOf(schema, item, f);
          result = any((want) => {
            if (!it) return false;
            const w = want.toLowerCase();
            if (w === "@current" || w === "@next" || w === "@previous")
              return iterationPhase(f, it.iteration.id) === w.slice(1);
            return it.iteration.title.toLowerCase() === w;
          });
        } else if (f.dataType === "TEXT") {
          result = any((want) => v?.kind === "text" && matchText(v.text, want));
        } else return null;
      }
    }
  return t.negate ? !result : result;
}

/** Evaluate a whole filter: terms AND together. null if any term is unsupported. */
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

/** Pill field ids are qualifier keys; values are single. */
export function termsToPills(terms: Term[]): { pills: ActiveFilter[]; rest: Term[] } {
  const pills: ActiveFilter[] = [];
  const rest: Term[] = [];
  for (const t of terms) {
    if (t.key && t.key !== "no" && t.key !== "has" && t.values.length === 1)
      pills.push({ fieldId: t.key, op: t.negate ? "is_not" : "is", value: t.values[0]! });
    else rest.push(t);
  }
  return { pills, rest };
}

export const pillsToTerms = (pills: ActiveFilter[]): Term[] =>
  pills.map((p) => ({ key: p.fieldId, negate: p.op === "is_not", values: [p.value], raw: "" }));
