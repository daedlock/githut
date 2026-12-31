import {
  infiniteQueryOptions,
  keepPreviousData,
  type QueryClient,
  queryOptions,
  useInfiniteQuery,
  useQuery,
} from "@tanstack/react-query";
import { useMemo } from "react";
import { useMe } from "@/app/hooks/useMe";
import { useLiveInterval } from "@/app/lib/freshness";
import { getGitHubClient } from "@/app/lib/github/client";
import { errorStatus } from "@/app/lib/github/errors";
import { useAuthStore } from "@/app/stores/auth";
import { issueDetailQueryOptions } from "./hooks";
import { issueKeys } from "./keys";
import { IssueListSchema, type RepoIssue } from "./schemas";
import { buildIssueQuery, type IssueListFilters, SORT_PARAMS } from "./search";
import { applyWrites, countDelta, useRepoWrites } from "./writes";

const PAGE_SIZE = 30;
/** GitHub's search returns at most this many results, however many match. */
export const SEARCH_LIMIT = 1000;

type SearchData = { total_count: number; items: unknown };

/** Names a renamed repository answers to in search, learned the first time search rejects it. */
const canonicalNames = new Map<string, string>();

/**
 * One issue search. REST paths follow a repository's redirect after a rename,
 * but search rejects the old name, so ask what it is called now and retry.
 */
async function searchIssues(
  owner: string,
  repo: string,
  list: IssueListFilters,
  state: "open" | "closed",
  page: { per_page: number; page: number },
): Promise<SearchData> {
  const client = getGitHubClient();
  const asked = `${owner}/${repo}`;
  const run = async (name: string) =>
    (
      await client.request("GET /search/issues", {
        q: buildIssueQuery(name, list, state),
        ...SORT_PARAMS[list.sort],
        ...page,
        advanced_search: "true",
      })
    ).data as SearchData;
  const known = canonicalNames.get(asked);
  if (known) return run(known);
  try {
    return await run(asked);
  } catch (error) {
    if (errorStatus(error) !== 422) throw error;
    const { data } = await client.request("GET /repos/{owner}/{repo}", { owner, repo });
    const name = (data as { full_name: string }).full_name;
    if (name.toLowerCase() === asked.toLowerCase()) throw error;
    const found = await run(name);
    canonicalNames.set(asked, name);
    return found;
  }
}

/** Identifies what a count depends on: everything but the sort. */
const scopeKey = (list: IssueListFilters) => JSON.stringify([list.typed.terms, list.active]);

const countKey = (owner: string, repo: string, list: IssueListFilters, state: "open" | "closed") =>
  [...issueKeys.counts(owner, repo), state, scopeKey(list)] as const;

export const issueListQueryOptions = (owner: string, repo: string, list: IssueListFilters) =>
  infiniteQueryOptions({
    queryKey: [...issueKeys.lists(owner, repo), list.state, list.sort, scopeKey(list)] as const,
    staleTime: 30_000,
    initialPageParam: 1,
    getNextPageParam: (last: RepoIssue[], _all, page: number) =>
      last.length < PAGE_SIZE || page * PAGE_SIZE >= SEARCH_LIMIT ? undefined : page + 1,
    queryFn: async ({ pageParam, client }): Promise<RepoIssue[]> => {
      const data = await searchIssues(owner, repo, list, list.state, {
        per_page: PAGE_SIZE,
        page: pageParam,
      });
      // The list's own total saves a request for this tab's count.
      client.setQueryData(countKey(owner, repo, list, list.state), data.total_count);
      return IssueListSchema.parse(data.items);
    },
  });

export const issueCountQueryOptions = (
  owner: string,
  repo: string,
  list: IssueListFilters,
  state: "open" | "closed",
) =>
  queryOptions({
    queryKey: countKey(owner, repo, list, state),
    staleTime: 60_000,
    queryFn: async () =>
      (await searchIssues(owner, repo, list, state, { per_page: 1, page: 1 })).total_count,
  });

export function prefetchIssueList(
  qc: QueryClient,
  owner: string,
  repo: string,
  list: IssueListFilters,
) {
  void qc.prefetchInfiniteQuery(issueListQueryOptions(owner, repo, list));
}

export type IssueCounts = { open?: number; closed?: number };

/** The list as it should look now: search results with recent writes laid over them. */
export function useIssueList(owner: string, repo: string, list: IssueListFilters) {
  const enabled = !!useAuthStore((s) => s.token) && !!owner && !!repo;
  const { data: me } = useMe();
  const live = useLiveInterval("search");
  const writes = useRepoWrites(owner, repo);

  const query = useInfiniteQuery({
    ...issueListQueryOptions(owner, repo, list),
    enabled,
    placeholderData: keepPreviousData,
    // Long lists would refetch every loaded page, so only a single page polls.
    refetchInterval: (q) => live((q.state.data?.pages.length ?? 0) <= 1 && "changing"),
  });

  // "464" means issue 464, whatever its state, before anything that mentions it.
  const named = useQuery({
    ...issueDetailQueryOptions(owner, repo, list.typed.number ?? 0),
    enabled: enabled && !!list.typed.number,
    retry: false,
  });
  const exact =
    list.typed.number && named.data && !named.data.pull_request ? named.data : undefined;

  const other = list.state === "open" ? "closed" : "open";
  const own = useQuery({
    ...issueCountQueryOptions(owner, repo, list, list.state),
    // Written by the list query; asking again would double the searches.
    enabled: false,
  });
  const across = useQuery({
    ...issueCountQueryOptions(owner, repo, list, other),
    // A typed state picks the list outright; the other tab has nothing to count.
    enabled: enabled && !list.typed.state && query.isSuccess,
  });

  const issues = useMemo(() => {
    const rows = [
      ...new Map((query.data?.pages ?? []).flat().map((issue) => [issue.number, issue])).values(),
    ];
    const current = applyWrites(rows, writes, list, {
      fetchedAt: query.dataUpdatedAt,
      complete: !query.hasNextPage && query.isSuccess,
      me: me?.login,
    });
    return exact ? [exact, ...current.filter((issue) => issue.number !== exact.number)] : current;
  }, [
    query.data,
    query.dataUpdatedAt,
    query.hasNextPage,
    query.isSuccess,
    writes,
    list,
    me?.login,
    exact,
  ]);

  const counts = useMemo((): IssueCounts => {
    const adjusted = (state: "open" | "closed", data: number | undefined, fetchedAt: number) =>
      data === undefined
        ? undefined
        : Math.max(0, data + countDelta(writes, list, state, { fetchedAt, me: me?.login }));
    return {
      [list.state]: adjusted(list.state, own.data, own.dataUpdatedAt),
      [other]: list.typed.state ? undefined : adjusted(other, across.data, across.dataUpdatedAt),
    };
  }, [
    list,
    other,
    own.data,
    own.dataUpdatedAt,
    across.data,
    across.dataUpdatedAt,
    writes,
    me?.login,
  ]);

  return { ...query, issues, counts, total: own.data };
}
