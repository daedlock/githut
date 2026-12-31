import { z } from "zod";
import type { ActiveFilter } from "@/app/components/ui/filter-bar";
import { type IssueFilters, matchesPills, pillQualifiers } from "./filters";
import type { RepoIssue } from "./schemas";

// ─── The issue list's URL ──────────────────────────────────────────────────
//
// Everything that decides which issues show lives in the URL, so links, Back
// and reload bring the same list back.

export const ISSUE_SORTS = ["newest", "oldest", "comments", "updated", "reactions"] as const;
export type IssueSort = (typeof ISSUE_SORTS)[number];

/** `?label=x` and `?label=["x","y"]` both read as a list; numbers in a URL are text here. */
const text = z.union([z.string(), z.number(), z.boolean()]).transform(String);
const list = z
  .union([text, z.array(text)])
  .optional()
  .transform((v) => {
    const values = (Array.isArray(v) ? v : v === undefined ? [] : [v]).filter(Boolean);
    return values.length ? values : undefined;
  })
  .catch(undefined);

const FIELDS = ["label", "author", "assignee", "milestone", "type"] as const;
type Field = (typeof FIELDS)[number];
const excludeKey = (field: Field) =>
  `exclude${field[0]!.toUpperCase()}${field.slice(1)}` as `exclude${Capitalize<Field>}`;

export const issueSearchSchema = z.object({
  q: text.optional().catch(undefined),
  state: z.enum(["open", "closed"]).optional().catch(undefined),
  sort: z.enum(ISSUE_SORTS).optional().catch(undefined),
  label: list,
  author: list,
  assignee: list,
  milestone: list,
  type: list,
  excludeLabel: list,
  excludeAuthor: list,
  excludeAssignee: list,
  excludeMilestone: list,
  excludeType: list,
});
export type IssueSearch = z.input<typeof issueSearchSchema> & z.output<typeof issueSearchSchema>;

export function searchToActive(search: IssueSearch): ActiveFilter[] {
  return FIELDS.flatMap((field) => [
    ...(search[field] ?? []).map((value): ActiveFilter => ({ fieldId: field, op: "is", value })),
    ...(search[excludeKey(field)] ?? []).map(
      (value): ActiveFilter => ({ fieldId: field, op: "is_not", value }),
    ),
  ]);
}

/** Every filter param, set or cleared, so removing the last pill also clears the URL. */
export function activeToSearch(active: ActiveFilter[]): Partial<IssueSearch> {
  const patch: Partial<IssueSearch> = {};
  for (const field of FIELDS) {
    const values = (op: ActiveFilter["op"]) => {
      const out = new Set(
        active.filter((f) => f.fieldId === field && f.op === op).map((f) => f.value),
      );
      return out.size ? [...out] : undefined;
    };
    patch[field] = values("is");
    patch[excludeKey(field)] = values("is_not");
  }
  return patch;
}

// ─── What was typed ────────────────────────────────────────────────────────

export type TypedQuery = {
  /** Words without qualifiers, for matching rows on this device. */
  words: string;
  /** What to send to GitHub: everything typed except the state. */
  terms: string;
  /** A typed `is:open`, `state:closed`… wins over the tab. */
  state: "open" | "closed" | null;
  /** Qualifiers other than the state, which only GitHub can evaluate. */
  qualified: boolean;
  /** The issue the text names outright, if that is all it does. */
  number: number | null;
};

export function parseTyped(q: string | undefined): TypedQuery {
  const tokens = (q ?? "").match(/-?[\w-]+:"[^"]*"|"[^"]*"|\S+/g) ?? [];
  let state: TypedQuery["state"] = null;
  let qualified = false;
  const words: string[] = [];
  const terms: string[] = [];
  for (const token of tokens) {
    const stateToken = /^(-)?(?:is|state):(open|closed)$/i.exec(token);
    if (stateToken) {
      const value = stateToken[2]!.toLowerCase() as "open" | "closed";
      state = stateToken[1] ? (value === "open" ? "closed" : "open") : value;
      continue;
    }
    // Already part of every query here.
    if (/^(?:is|type):issues?$/i.test(token)) continue;
    terms.push(token);
    if (/^-?[a-z][\w-]*:\S/i.test(token) || /^(?:OR|AND|NOT)$/.test(token) || /[()]/.test(token))
      qualified = true;
    else words.push(token.replaceAll('"', ""));
  }
  const only = /^#?(\d+)$/.exec(terms.join(" "));
  const number = only ? Number(only[1]) : null;
  return {
    words: words.join(" "),
    terms: number ? String(number) : terms.join(" "),
    state,
    qualified,
    number: number && Number.isSafeInteger(number) ? number : null,
  };
}

// ─── The query ─────────────────────────────────────────────────────────────

/** A list as the page shows it: URL defaults filled in and typed state applied. */
export type IssueListFilters = {
  state: "open" | "closed";
  sort: IssueSort;
  typed: TypedQuery;
  active: ActiveFilter[];
};

/** The one mapping from the URL to a list, so the route loader and page share a cache key. */
export function resolveListFilters(search: IssueSearch): IssueListFilters {
  const typed = parseTyped(search.q);
  return {
    state: typed.state ?? search.state ?? "open",
    sort: search.sort ?? "newest",
    typed,
    active: searchToActive(search),
  };
}

export function buildIssueQuery(
  repository: string,
  { typed, active }: IssueListFilters,
  state: "open" | "closed",
): string {
  return [`repo:${repository}`, "is:issue", `is:${state}`, ...pillQualifiers(active), typed.terms]
    .filter(Boolean)
    .join(" ");
}

export const SORT_PARAMS: Record<
  IssueSort,
  { sort: "created" | "comments" | "updated" | "reactions"; order: "asc" | "desc" }
> = {
  newest: { sort: "created", order: "desc" },
  oldest: { sort: "created", order: "asc" },
  comments: { sort: "comments", order: "desc" },
  updated: { sort: "updated", order: "desc" },
  reactions: { sort: "reactions", order: "desc" },
};

const reactionTotal = (issue: RepoIssue) =>
  Object.values(issue.reactions).reduce((sum, n) => sum + n, 0);

export function compareIssues(sort: IssueSort) {
  return (a: RepoIssue, b: RepoIssue): number => {
    const newest = Date.parse(b.created_at) - Date.parse(a.created_at) || b.number - a.number;
    if (sort === "oldest") return -newest;
    if (sort === "comments") return b.comments - a.comments || newest;
    if (sort === "reactions") return reactionTotal(b) - reactionTotal(a) || newest;
    if (sort === "updated") return Date.parse(b.updated_at) - Date.parse(a.updated_at) || newest;
    return newest;
  };
}

/** Whether this device can tell that `issue` belongs in the list, text included. */
export function belongsInList(issue: RepoIssue, list: IssueListFilters, me?: string): boolean {
  if (list.typed.qualified) return false;
  const haystack = `${issue.number} ${issue.title} ${issue.body}`.toLowerCase();
  return (
    issue.state === list.state &&
    matchesPills(issue, list.active, me) &&
    list.typed.words
      .toLowerCase()
      .split(/\s+/)
      .every((word) => haystack.includes(word))
  );
}

/** The filters the background activity check understands. */
export function activityFilters(list: IssueListFilters): IssueFilters {
  return { state: list.state, text: list.typed.words, filters: list.active };
}
