import { useInfiniteQuery, useQueries } from "@tanstack/react-query";
import { z } from "zod";
import { fetchWorkMeta } from "@/app/features/dashboard/workMeta";
import { PrListItemSchema } from "@/app/features/pulls/hooks";
import type { PrRowMeta } from "@/app/features/pulls/listMeta";
import { useLiveInterval } from "@/app/lib/freshness";
import { getGitHubClient } from "@/app/lib/github/client";
import { useAuthStore } from "@/app/stores/auth";

// `/search/issues` is cross-repo, so its rows also need their repository and
// the node id that fetches CI, reviews and conflicts in one query.
const DashboardItemSchema = PrListItemSchema.extend({
  node_id: z.string(),
  repository_url: z.string(),
});

const SearchResponseSchema = z.object({
  total_count: z.number(),
  incomplete_results: z.boolean(),
  items: z.array(DashboardItemSchema),
});

export type DashboardItem = z.infer<typeof DashboardItemSchema> & {
  ownerRepo: { owner: string; repo: string };
  isPr: boolean;
};

export type WorkPage = {
  items: DashboardItem[];
  total: number;
  /** GitHub gave up before it finished looking, so rows may be missing. */
  incomplete: boolean;
};

const REPO_URL_RE = /\/repos\/([^/]+)\/([^/]+)\/?$/;

export function parseWorkPage(data: unknown): WorkPage {
  const parsed = SearchResponseSchema.parse(data);
  return {
    total: parsed.total_count,
    incomplete: parsed.incomplete_results,
    items: parsed.items.flatMap((raw) => {
      const repo = REPO_URL_RE.exec(raw.repository_url);
      if (!repo) return [];
      return [{ ...raw, ownerRepo: { owner: repo[1]!, repo: repo[2]! }, isPr: !!raw.pull_request }];
    }),
  };
}

export const PAGE_SIZE = 30;
/** GitHub's search never returns more than this many rows. */
const SEARCH_CAP = 1000;

/** The next page to ask for, or undefined when the list is complete. */
export function nextWorkPage(last: WorkPage, pages: WorkPage[]): number | undefined {
  const reachable = Math.min(last.total, SEARCH_CAP);
  return last.items.length > 0 && pages.length * PAGE_SIZE < reachable
    ? pages.length + 1
    : undefined;
}

/** Rows shift between page requests, so a row can arrive twice. */
export function flattenWork({ pages }: { pages: WorkPage[] }): WorkPage {
  const seen = new Set<number>();
  return {
    total: pages.at(-1)?.total ?? 0,
    incomplete: pages.some((page) => page.incomplete),
    items: pages
      .flatMap((page) => page.items)
      .filter((item) => !seen.has(item.id) && !!seen.add(item.id)),
  };
}

/**
 * Each open item shows once: your review first, then what's assigned to you,
 * then your own pull requests, then conversations that only mention you.
 * `review-requested:@me` includes requests to your teams.
 */
export const WORK_QUERIES = {
  review: "is:open is:pr archived:false review-requested:@me",
  assigned: "is:open archived:false assignee:@me (is:issue OR (is:pr -author:@me))",
  mine: "is:open is:pr archived:false author:@me",
  mentioned:
    "is:open archived:false mentions:@me -author:@me -assignee:@me -review-requested:@me (is:issue OR is:pr)",
} as const;

export type WorkSectionKey = keyof typeof WORK_QUERIES;

// Search allows 30 requests a minute, shared by every list here: about once a
// minute each, and slower as more pages are open.
const SEARCH_FLOOR = 60_000;

export function useWorkSection(section: WorkSectionKey, enabled = true) {
  const token = useAuthStore((s) => s.token);
  const live = useLiveInterval("search");
  return useInfiniteQuery({
    queryKey: ["dashboard", "work", section] as const,
    enabled: !!token && enabled,
    staleTime: 30_000,
    initialPageParam: 1,
    queryFn: async ({ pageParam }) => {
      const res = await getGitHubClient().request("GET /search/issues", {
        q: WORK_QUERIES[section],
        advanced_search: "true",
        sort: "updated",
        order: "desc",
        per_page: PAGE_SIZE,
        page: pageParam,
      });
      return parseWorkPage(res.data);
    },
    getNextPageParam: nextWorkPage,
    select: flattenWork,
    refetchInterval: (query) =>
      live("changing", SEARCH_FLOOR * Math.max(1, query.state.data?.pages.length ?? 1)),
  });
}

/** `enabled: false` lets the Inbox ask only once a Who filter needs it. */
export const useMyOpenPrs = ({ enabled = true }: { enabled?: boolean } = {}) =>
  useWorkSection("mine", enabled);

export type WorkMeta = PrRowMeta & { teams: string[] };

/** CI, review and merge state for the pull requests on screen, a page per query. */
export function useWorkMeta(items: readonly DashboardItem[]): Map<string, WorkMeta> {
  const token = useAuthStore((s) => s.token);
  const live = useLiveInterval("graphql");
  const ids = items.filter((item) => item.isPr).map((item) => item.node_id);
  const batches: string[][] = [];
  for (let i = 0; i < ids.length; i += PAGE_SIZE) batches.push(ids.slice(i, i + PAGE_SIZE));
  return useQueries({
    queries: batches.map((batch) => ({
      queryKey: ["dashboard", "work-meta", batch.join(",")] as const,
      enabled: !!token,
      staleTime: 15_000,
      placeholderData: (previous: Map<string, WorkMeta> | undefined) => previous,
      queryFn: () => fetchWorkMeta(batch),
      refetchInterval: (query: { state: { data?: Map<string, WorkMeta> } }) => {
        const rows = [...(query.state.data?.values() ?? [])];
        return live(
          rows.some((row) => row.checks.pending > 0 || row.mergeabilityUnknown) && "changing",
          30_000,
        );
      },
    })),
    combine: mergeMeta,
  });
}

// Module-level, so TanStack only recombines when a batch's data changes.
function mergeMeta(results: { data?: Map<string, WorkMeta> }[]): Map<string, WorkMeta> {
  return new Map(results.flatMap(({ data }) => [...(data ?? [])]));
}
