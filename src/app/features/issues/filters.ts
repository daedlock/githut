import type { ActiveFilter } from "@/app/components/ui/filter-bar";

export type IssueFilters = { state: "open" | "closed"; text: string; filters: ActiveFilter[] };
export const defaultIssueFilters: IssueFilters = { state: "open", text: "", filters: [] };

/** Filter value for "has none of these": no label, no assignee, no milestone, no type. */
export const NONE = "@none";
/** Filter value for the signed-in user. GitHub's own search spelling. */
export const ME = "@me";

export type FilterableIssue = {
  state: string;
  title: string;
  body?: string | null;
  labels: { name: string }[];
  user: { login: string };
  assignees: { login: string }[];
  milestone?: { title: string } | null;
  type?: { name: string } | null;
};

/** The values an issue holds for a filter field, or null for a field issues don't have. */
function fieldValues(issue: FilterableIssue, fieldId: string): string[] | null {
  if (fieldId === "label") return issue.labels.map((l) => l.name);
  if (fieldId === "author") return [issue.user.login];
  if (fieldId === "assignee") return issue.assignees.map((a) => a.login);
  if (fieldId === "milestone") return issue.milestone ? [issue.milestone.title] : [];
  if (fieldId === "type") return issue.type ? [issue.type.name] : [];
  return null;
}

/** An issue has one author, one milestone and one type, so several of those mean "any of". */
const SINGLE_VALUED = new Set(["author", "milestone", "type"]);

/** Whether the pill filters hold, ignoring state and text. `me` resolves "@me". */
export function matchesPills(issue: FilterableIssue, filters: ActiveFilter[], me?: string) {
  const has = (f: ActiveFilter) => {
    const values = fieldValues(issue, f.fieldId);
    if (!values) return false;
    if (f.value === NONE) return values.length === 0;
    // An unknown viewer can't be compared; leave the row to the server's answer.
    if (f.value === ME && !me) return f.op === "is";
    const wanted = (f.value === ME ? me! : f.value).toLowerCase();
    return values.some((v) => v.toLowerCase() === wanted);
  };
  const anyOf = new Map<string, boolean>();
  for (const f of filters) {
    const ok = has(f);
    if (f.op === "is_not") {
      if (ok) return false;
    } else if (SINGLE_VALUED.has(f.fieldId)) {
      anyOf.set(f.fieldId, (anyOf.get(f.fieldId) ?? false) || ok);
    } else if (!ok) return false;
  }
  return [...anyOf.values()].every(Boolean);
}

/** Used by the visible list and its background activity signal. */
export function matchesIssue(
  issue: FilterableIssue,
  { state, text, filters }: IssueFilters,
  me?: string,
) {
  if (issue.state !== state) return false;
  if (!matchesPills(issue, filters, me)) return false;
  const q = text.trim().toLowerCase();
  return (
    !q ||
    issue.title.toLowerCase().includes(q) ||
    !!issue.body?.toLowerCase().includes(q) ||
    issue.user.login.toLowerCase().includes(q)
  );
}

// Quote anything GitHub's parser could split, and never let a value close its own quotes.
const quote = (value: string) =>
  value === ME ? value : `"${value.replaceAll('"', "").replaceAll("\\", "")}"`;

/** Search knows an app's bot account as `app/<name>`. */
const searchLogin = (login: string) => login.replace(/^(.+)\[bot\]$/, "app/$1");

/**
 * Pill filters as search qualifiers. `-no:label` is silently ignored by
 * GitHub, so "has some" is spelled `has:label`, and several values of a
 * single-valued field need an OR group. Both only work in advanced search
 * (`advanced_search=true`, or type ISSUE_ADVANCED in GraphQL).
 */
export function pillQualifiers(filters: ActiveFilter[], advanced = true): string[] {
  const parts: string[] = [];
  const groups = new Map<string, string[]>();
  for (const { fieldId, op, value } of filters) {
    if (!["label", "author", "assignee", "milestone", "type"].includes(fieldId)) continue;
    if (value === NONE) {
      if (op === "is") parts.push(`no:${fieldId}`);
      else parts.push(advanced ? `has:${fieldId}` : `-no:${fieldId}`);
      continue;
    }
    const isUser = fieldId === "author" || fieldId === "assignee";
    const term = `${fieldId}:${quote(isUser ? searchLogin(value) : value)}`;
    if (op === "is_not") parts.push(`-${term}`);
    else if (advanced && SINGLE_VALUED.has(fieldId))
      groups.set(fieldId, [...(groups.get(fieldId) ?? []), term]);
    else parts.push(term);
  }
  for (const terms of groups.values())
    parts.push(terms.length > 1 ? `(${terms.join(" OR ")})` : terms[0]!);
  return parts;
}

/** Search narrows the candidate set before applying the UI's literal text match. */
export function issueActivitySearch(owner: string, repo: string, filters: IssueFilters) {
  return [
    `repo:${owner}/${repo}`,
    "is:issue",
    `is:${filters.state}`,
    ...pillQualifiers(filters.filters, false),
  ].join(" ");
}
