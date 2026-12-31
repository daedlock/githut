import { withoutTypeQualifier } from "@/app/lib/githubUrl";

/** The kinds of result, in tab order. The names are GitHub's own `type` values. */
export const SEARCH_TYPES = [
  "repositories",
  "code",
  "issues",
  "pulls",
  "users",
  "commits",
  "topics",
] as const;
export type SearchType = (typeof SEARCH_TYPES)[number];

export const TYPE_LABELS: Record<SearchType, string> = {
  repositories: "Repositories",
  code: "Code",
  issues: "Issues",
  pulls: "Pull requests",
  users: "People",
  commits: "Commits",
  topics: "Topics",
};

type Sort = { value: string; label: string };
const RECENT_FIRST: Sort[] = [
  { value: "created-desc", label: "Newest" },
  { value: "created-asc", label: "Oldest" },
  { value: "updated-desc", label: "Recently updated" },
  { value: "comments-desc", label: "Most commented" },
];
/** Orders GitHub supports beyond best match. */
export const SORTS: Record<SearchType, Sort[]> = {
  repositories: [
    { value: "stars-desc", label: "Most stars" },
    { value: "forks-desc", label: "Most forks" },
    { value: "updated-desc", label: "Recently updated" },
  ],
  code: [],
  issues: RECENT_FIRST,
  pulls: RECENT_FIRST,
  users: [
    { value: "followers-desc", label: "Most followers" },
    { value: "repositories-desc", label: "Most repositories" },
    { value: "joined-desc", label: "Recently joined" },
  ],
  commits: [
    { value: "author-date-desc", label: "Newest" },
    { value: "author-date-asc", label: "Oldest" },
  ],
  topics: [],
};

type Qualifier = { insert: string; label: string };
const IN_REPO: Qualifier = { insert: "repo:", label: "In one repository, as owner/name" };
const IN_ORG: Qualifier = { insert: "org:", label: "In an organization" };
const CONVERSATION: Qualifier[] = [
  { insert: "is:open", label: "Open" },
  { insert: "is:closed", label: "Closed" },
  { insert: "author:@me", label: "Opened by you" },
  { insert: "assignee:@me", label: "Assigned to you" },
  { insert: "label:", label: "With a label" },
  IN_REPO,
  IN_ORG,
];
/** Filters worth knowing for each kind; anything GitHub understands works too. */
export const QUALIFIERS: Record<SearchType, Qualifier[]> = {
  repositories: [
    { insert: "user:@me", label: "Your repositories" },
    IN_ORG,
    { insert: "language:", label: "Written in a language" },
    { insert: "topic:", label: "With a topic" },
    { insert: "stars:>100", label: "With more than 100 stars" },
    { insert: "archived:false", label: "Not archived" },
  ],
  code: [
    IN_REPO,
    IN_ORG,
    { insert: "language:", label: "Written in a language" },
    { insert: "path:", label: "In a folder" },
    { insert: "filename:", label: "In files with this name" },
    { insert: "extension:", label: "In files with this extension" },
  ],
  issues: CONVERSATION,
  pulls: [
    ...CONVERSATION.slice(0, 2),
    { insert: "is:merged", label: "Merged" },
    { insert: "is:draft", label: "Drafts" },
    { insert: "review-requested:@me", label: "Waiting for your review" },
    ...CONVERSATION.slice(2),
  ],
  users: [
    { insert: "type:user", label: "Only people" },
    { insert: "type:org", label: "Only organizations" },
    { insert: "location:", label: "From a place" },
    { insert: "followers:>100", label: "With more than 100 followers" },
  ],
  commits: [
    IN_REPO,
    IN_ORG,
    { insert: "author:@me", label: "Written by you" },
    { insert: "author-date:>2026-01-01", label: "Written after a date" },
    { insert: "merge:false", label: "Without merge commits" },
  ],
  topics: [{ insert: "is:featured", label: "Featured by GitHub" }],
};

export const PAGE_SIZE = 25;
/** GitHub never returns more than the first 1,000 results. */
const REACHABLE = 1000;

export const pageCount = (total: number) =>
  Math.max(1, Math.ceil(Math.min(total, REACHABLE) / PAGE_SIZE));

/** Splits on spaces, keeping quoted text and `label:"help wanted"` whole. */
export function queryTokens(q: string): string[] {
  return q.match(/(?:[^\s"]|"[^"]*"?)+/g) ?? [];
}

const SCOPE = /^(repo|org|user):(.+)$/i;

/** The repository or owner a query is limited to, when it names exactly one. */
export function searchScope(q: string): { token: string; name: string } | null {
  const scopes = queryTokens(q).filter((token) => SCOPE.test(token));
  if (scopes.length !== 1) return null;
  const token = scopes[0]!;
  return { token, name: SCOPE.exec(token)![2]! };
}

export const withoutToken = (q: string, token: string) =>
  queryTokens(q)
    .filter((other) => other !== token)
    .join(" ");

/** The words to look for inside a file, without GitHub's qualifiers. */
export function searchTerms(q: string): string {
  return queryTokens(q)
    .filter((token) => !/^-?[a-z-]+:/i.test(token) && !/^(?:AND|OR|NOT)$/.test(token))
    .map((token) => token.replace(/^"|"$/g, ""))
    .join(" ");
}

/** What GitHub is asked for one kind of result. */
export function apiQuery(type: SearchType, q: string): string {
  if (type === "issues") return `${withoutTypeQualifier(q)} is:issue`;
  if (type === "pulls") return `${withoutTypeQualifier(q)} is:pr`;
  return q;
}

export type Highlight = { text: string; hit: boolean };

/** A matched fragment cut into plain and matching pieces. Matches may touch or overlap. */
export function highlight(
  fragment: string,
  matches: readonly { indices?: number[] }[],
): Highlight[] {
  const ranges = matches
    .flatMap(({ indices }) =>
      indices?.length === 2 && indices[1]! > indices[0]! ? [indices as [number, number]] : [],
    )
    .sort((a, b) => a[0] - b[0]);
  const pieces: Highlight[] = [];
  let at = 0;
  for (const [start, end] of ranges) {
    if (end <= at || start >= fragment.length) continue;
    const from = Math.max(start, at);
    if (from > at) pieces.push({ text: fragment.slice(at, from), hit: false });
    pieces.push({ text: fragment.slice(from, end), hit: true });
    at = Math.min(end, fragment.length);
  }
  if (at < fragment.length) pieces.push({ text: fragment.slice(at), hit: false });
  return pieces;
}
