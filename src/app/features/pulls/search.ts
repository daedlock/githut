import type { ActiveFilter } from "@/app/components/ui/filter-bar";

export type PullsSort = "newest" | "oldest" | "updated" | "comments";
export type PullsState = "open" | "merged" | "closed" | "all";

export const REVIEW_STATES = ["none", "required", "approved", "changes_requested"] as const;
export type PullsReview = (typeof REVIEW_STATES)[number];
export const CHECK_STATES = ["success", "failure", "pending"] as const;
export type PullsChecks = (typeof CHECK_STATES)[number];

export type PullsFilters = {
  /** Free text as typed, GitHub qualifiers included. */
  q?: string;
  state?: PullsState;
  draft?: "true" | "false";
  review?: PullsReview;
  checks?: PullsChecks;
  base?: string[];
  author?: string[];
  label?: string[];
  /** Asked for a review, or has given one. */
  reviewer?: string[];
  /** Asked for a review and hasn't given it yet. */
  requested?: string[];
  assignee?: string[];
  excludeBase?: string[];
  excludeAuthor?: string[];
  excludeLabel?: string[];
  excludeReviewer?: string[];
  excludeRequested?: string[];
  excludeAssignee?: string[];
  sort?: PullsSort;
};

/** The one mapping from URL params to a query, so the route loader and the page share a cache key. */
export function searchToFilters(search: PullsFilters): PullsFilters {
  return {
    ...search,
    q: search.q?.trim() || undefined,
    state: search.state ?? "open",
    sort: search.sort ?? "newest",
  };
}

/** Bare words need no quotes; anything else does, or it splits into two terms. */
const value = (v: string) => (/^[\w@/.-]+$/.test(v) ? v : `"${v.replaceAll('"', "")}"`);

const STATE_QUALIFIER = /(?:^|\s)-?(?:is|state):(?:open|closed|merged|unmerged)\b/i;

/** "#123" and "123" look for that pull request; everything else passes through as typed. */
export function normalizeQuery(q: string | undefined): string {
  const text = (q ?? "").trim().replace(/\s+/g, " ");
  return /^#\d+$/.test(text) ? text.slice(1) : text;
}

/** The pull request a query names outright, if that is all it does. */
export function queryNumber(q: string | undefined): number | null {
  const text = normalizeQuery(q);
  return /^\d+$/.test(text) && Number.isSafeInteger(Number(text)) ? Number(text) : null;
}

/**
 * Build the GitHub search query. Several values of one field all have to hold,
 * except where a pull request can only have one (author, base): there any of
 * them does. `advanced` uses OR and parentheses, which GitHub only understands
 * with `advanced_search=true` (REST) or `ISSUE_ADVANCED` (GraphQL).
 */
export function buildSearchQuery(
  owner: string,
  repo: string,
  f: PullsFilters,
  { advanced = false }: { advanced?: boolean } = {},
): string {
  const parts: string[] = [`repo:${owner}/${repo}`, "is:pr"];
  const text = normalizeQuery(f.q);
  // A state typed into the search box wins over the tab.
  if (!STATE_QUALIFIER.test(text)) {
    const state = f.state ?? "open";
    if (state === "open") parts.push("is:open");
    else if (state === "merged") parts.push("is:merged");
    else if (state === "closed") parts.push("is:closed", "is:unmerged");
  }
  if (f.draft) parts.push(`draft:${f.draft}`);
  if (f.review) parts.push(`review:${f.review}`);
  if (f.checks) parts.push(`status:${f.checks}`);

  const all = (qualifier: string, values: string[] | undefined, negate = "") => {
    for (const v of values ?? []) parts.push(`${negate}${qualifier}:${value(v)}`);
  };
  const any = (qualifier: string, values: string[] | undefined) => {
    if (!advanced || !values || values.length < 2) return all(qualifier, values);
    parts.push(`(${values.map((v) => `${qualifier}:${value(v)}`).join(" OR ")})`);
  };
  any("author", f.author);
  all("author", f.excludeAuthor, "-");
  any("base", f.base);
  all("base", f.excludeBase, "-");
  for (const v of f.label ?? []) parts.push(`label:"${v}"`);
  for (const v of f.excludeLabel ?? []) parts.push(`-label:"${v}"`);
  for (const v of f.reviewer ?? [])
    parts.push(
      advanced
        ? `(review-requested:${value(v)} OR reviewed-by:${value(v)})`
        : `reviewed-by:${value(v)}`,
    );
  all("reviewed-by", f.excludeReviewer, "-");
  if (advanced) all("review-requested", f.excludeReviewer, "-");
  all("review-requested", f.requested);
  all("review-requested", f.excludeRequested, "-");
  all("assignee", f.assignee);
  all("assignee", f.excludeAssignee, "-");
  if (text) parts.push(text);
  return parts.join(" ");
}

export function matchesPullText(
  pr: { title: string; user?: { login: string } | null; labels: { name: string }[] },
  text: string,
) {
  const q = text.trim().toLowerCase();
  return (
    !q ||
    pr.title.toLowerCase().includes(q) ||
    !!pr.user?.login.toLowerCase().includes(q) ||
    pr.labels.some((l) => l.name.toLowerCase().includes(q))
  );
}

// ─── URL params and filter pills ───────────────────────────────────────────

type ListField = "label" | "author" | "assignee" | "reviewer" | "requested" | "base";
type SingleField = "draft" | "review" | "checks";

const LIST_FIELDS: Record<ListField, { is: keyof PullsFilters; isNot: keyof PullsFilters }> = {
  label: { is: "label", isNot: "excludeLabel" },
  author: { is: "author", isNot: "excludeAuthor" },
  assignee: { is: "assignee", isNot: "excludeAssignee" },
  reviewer: { is: "reviewer", isNot: "excludeReviewer" },
  requested: { is: "requested", isNot: "excludeRequested" },
  base: { is: "base", isNot: "excludeBase" },
};
const SINGLE_FIELDS: SingleField[] = ["draft", "review", "checks"];

export function filtersToActive(f: PullsFilters): ActiveFilter[] {
  const out: ActiveFilter[] = [];
  for (const id of SINGLE_FIELDS) {
    const v = f[id];
    if (v) out.push({ fieldId: id, op: "is", value: v });
  }
  for (const [id, keys] of Object.entries(LIST_FIELDS)) {
    for (const v of (f[keys.is] as string[] | undefined) ?? [])
      out.push({ fieldId: id, op: "is", value: v });
    for (const v of (f[keys.isNot] as string[] | undefined) ?? [])
      out.push({ fieldId: id, op: "is_not", value: v });
  }
  return out;
}

/** Every filter param, cleared or set, so removing the last pill also clears the URL. */
export function activeToFilters(active: ActiveFilter[]): Partial<PullsFilters> {
  const patch: Record<string, string | string[] | undefined> = {};
  for (const id of SINGLE_FIELDS) patch[id] = undefined;
  for (const keys of Object.values(LIST_FIELDS)) {
    patch[keys.is] = undefined;
    patch[keys.isNot] = undefined;
  }
  for (const { fieldId, op, value: v } of active) {
    if ((SINGLE_FIELDS as string[]).includes(fieldId)) {
      patch[fieldId] = v;
      continue;
    }
    const keys = LIST_FIELDS[fieldId as ListField];
    if (!keys) continue;
    const slot = op === "is" ? keys.is : keys.isNot;
    const values = (patch[slot] as string[] | undefined) ?? [];
    if (!values.includes(v)) patch[slot] = [...values, v];
  }
  return patch as Partial<PullsFilters>;
}

export type QuickView = "requested" | "mine" | "draft";

/** The filters a quick view sets; a view is on when they are exactly the active ones. */
export function quickViewFilters(view: QuickView, me: string): Partial<PullsFilters> {
  if (view === "requested") return { requested: [me] };
  if (view === "mine") return { author: [me] };
  return { draft: "true" };
}

export function isQuickView(f: PullsFilters, view: QuickView, me: string): boolean {
  const key = (active: ActiveFilter[]) => JSON.stringify(active);
  return key(filtersToActive(f)) === key(filtersToActive(quickViewFilters(view, me)));
}
