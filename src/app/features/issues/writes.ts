import type { QueryClient } from "@tanstack/react-query";
import { create } from "zustand";
import { useAuthStore } from "@/app/stores/auth";
import { matchesPills } from "./filters";
import { issueKeys } from "./keys";
import type { RepoIssue } from "./schemas";
import { belongsInList, compareIssues, type IssueListFilters } from "./search";

// ─── Recent writes ─────────────────────────────────────────────────────────
//
// The list comes from GitHub's search, which lags a write by anywhere from a
// second to a minute. Patching every cached list would be undone by the next
// refetch, so writes are remembered here and laid over whatever search returns
// until search has had time to catch up.

export type RecentWrite = {
  issue: RepoIssue;
  /** The issue before the first of these writes; null when it was just created. */
  before: RepoIssue | null;
  at: number;
};

/** How long search may still return the old version of an issue. */
export const SEARCH_LAG_MS = 60_000;
/** Counts catch up sooner, and can't be told apart from a stale one. */
export const COUNT_LAG_MS = 6_000;

const EMPTY: ReadonlyMap<number, RecentWrite> = new Map();
const repoKey = (owner: string, repo: string) => `${owner}/${repo}`.toLowerCase();

export const useRecentWrites = create<{
  repos: Record<string, ReadonlyMap<number, RecentWrite>>;
}>(() => ({ repos: {} }));

// One account's edits must not show through on another's lists.
useAuthStore.subscribe((state, previous) => {
  if (state.token !== previous.token) useRecentWrites.setState({ repos: {} });
});

export function useRepoWrites(owner: string, repo: string): ReadonlyMap<number, RecentWrite> {
  return useRecentWrites((s) => s.repos[repoKey(owner, repo)] ?? EMPTY);
}

function remember(owner: string, repo: string, issue: RepoIssue, before: RepoIssue | null) {
  const key = repoKey(owner, repo);
  const now = Date.now();
  useRecentWrites.setState((s) => {
    const next = new Map(s.repos[key]);
    const earlier = next.get(issue.number);
    const fresh = earlier && now - earlier.at < SEARCH_LAG_MS;
    next.set(issue.number, { issue, before: fresh ? earlier.before : before, at: now });
    return { repos: { ...s.repos, [key]: next } };
  });
}

/** Forget an issue's local version, e.g. once it is deleted or transferred. */
export function forgetWrite(owner: string, repo: string, number: number) {
  const key = repoKey(owner, repo);
  useRecentWrites.setState((s) => {
    const next = new Map(s.repos[key]);
    next.delete(number);
    return { repos: { ...s.repos, [key]: next } };
  });
}

/** The most current version of an issue this device holds. */
export function readIssue(
  qc: QueryClient,
  owner: string,
  repo: string,
  number: number,
): RepoIssue | undefined {
  const detail = qc.getQueryData<RepoIssue>(issueKeys.detail(owner, repo, number));
  if (detail) return detail;
  const recent = useRecentWrites.getState().repos[repoKey(owner, repo)]?.get(number);
  if (recent && Date.now() - recent.at < SEARCH_LAG_MS) return recent.issue;
  for (const [, data] of qc.getQueriesData<RepoIssue[] | { pages: RepoIssue[][] }>({
    queryKey: issueKeys.all(owner, repo),
  })) {
    const rows = Array.isArray(data) ? data : Array.isArray(data?.pages) ? data.pages.flat() : [];
    const row = rows.find((issue) => issue.number === number);
    if (row) return row;
  }
  return recent?.issue;
}

function store(
  qc: QueryClient,
  owner: string,
  repo: string,
  issue: RepoIssue,
  before: RepoIssue | null,
) {
  qc.setQueryData<RepoIssue>(issueKeys.detail(owner, repo, issue.number), (old) => old && issue);
  qc.setQueryData<RepoIssue[]>(issueKeys.all(owner, repo), (rows) =>
    rows?.map((row) => (row.number === issue.number ? issue : row)),
  );
  remember(owner, repo, issue, before);
}

/** Put back only the fields this write changed, so a later write to others survives. */
export function revertPatch(current: RepoIssue, before: RepoIssue, after: RepoIssue): RepoIssue {
  const out: Record<string, unknown> = { ...current };
  // By value: the query cache rebuilds changed lists, so they lose their identity.
  const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);
  for (const key of Object.keys(after) as (keyof RepoIssue)[]) {
    if (!same(after[key], before[key]) && same(current[key], after[key])) out[key] = before[key];
  }
  return out as RepoIssue;
}

/**
 * Change an issue everywhere it is cached, at once. Returns the way back for a
 * write that fails; it does nothing when the issue isn't cached anywhere.
 */
export function patchIssue(
  qc: QueryClient,
  owner: string,
  repo: string,
  number: number,
  change: (issue: RepoIssue) => RepoIssue,
): () => void {
  const before = readIssue(qc, owner, repo, number);
  if (!before) return () => {};
  const after = change(before);
  store(qc, owner, repo, after, before);
  return () => {
    const current = readIssue(qc, owner, repo, number);
    if (current) store(qc, owner, repo, revertPatch(current, before, after), before);
  };
}

/** Take the server's answer to a write as the issue's current version. */
export function commitIssue(qc: QueryClient, owner: string, repo: string, issue: RepoIssue) {
  store(qc, owner, repo, issue, readIssue(qc, owner, repo, issue.number) ?? null);
}

/** A new issue: show it in the lists it belongs to before search knows about it. */
export function addCreatedIssue(qc: QueryClient, owner: string, repo: string, issue: RepoIssue) {
  qc.setQueryData(issueKeys.detail(owner, repo, issue.number), issue);
  qc.setQueryData<RepoIssue[]>(issueKeys.all(owner, repo), (rows) => rows && [issue, ...rows]);
  remember(owner, repo, issue, null);
}

const refreshTimers = new Map<string, ReturnType<typeof setTimeout>>();

/** Reconcile the lists and counts once search has had a moment to index a write. */
export function refreshListsSoon(qc: QueryClient, owner: string, repo: string) {
  const key = repoKey(owner, repo);
  clearTimeout(refreshTimers.get(key));
  refreshTimers.set(
    key,
    setTimeout(() => {
      refreshTimers.delete(key);
      void qc.invalidateQueries({ queryKey: issueKeys.counts(owner, repo) });
      void qc.invalidateQueries({ queryKey: issueKeys.lists(owner, repo) });
    }, COUNT_LAG_MS),
  );
}

// ─── Laying writes over search results ─────────────────────────────────────

export function applyWrites(
  rows: RepoIssue[],
  writes: ReadonlyMap<number, RecentWrite>,
  list: IssueListFilters,
  { fetchedAt, complete, me }: { fetchedAt: number; complete: boolean; me?: string },
): RepoIssue[] {
  const live = [...writes.values()].filter((w) => fetchedAt < w.at + SEARCH_LAG_MS);
  if (!live.length) return rows;
  const byNumber = new Map(live.map((w) => [w.issue.number, w]));
  const seen = new Set<number>();
  let changed = false;
  const out = rows.flatMap((row) => {
    seen.add(row.number);
    const write = byNumber.get(row.number);
    if (!write || Date.parse(row.updated_at) > Date.parse(write.issue.updated_at)) return [row];
    changed = true;
    // Only state and pills are judged here; text matching stays GitHub's call.
    return write.issue.state === list.state && matchesPills(write.issue, list.active, me)
      ? [write.issue]
      : [];
  });
  const compare = compareIssues(list.sort);
  const last = out.at(-1);
  const added = live
    .map((w) => w.issue)
    .filter(
      (issue) =>
        !seen.has(issue.number) &&
        belongsInList(issue, list, me) &&
        (complete || (last && compare(issue, last) < 0)),
    );
  if (!added.length) return changed ? out : rows;
  for (const issue of added.sort(compare)) {
    const index = out.findIndex((row) => compare(issue, row) < 0);
    if (index < 0) out.push(issue);
    else out.splice(index, 0, issue);
  }
  return out;
}

/** How far recent writes move a count that was read before search saw them. */
export function countDelta(
  writes: ReadonlyMap<number, RecentWrite>,
  list: IssueListFilters,
  state: "open" | "closed",
  { fetchedAt, me }: { fetchedAt: number; me?: string },
): number {
  let delta = 0;
  const scope = { ...list, state };
  for (const { issue, before, at } of writes.values()) {
    if (fetchedAt >= at + COUNT_LAG_MS) continue;
    delta += Number(belongsInList(issue, scope, me));
    if (before) delta -= Number(belongsInList(before, scope, me));
  }
  return delta;
}
