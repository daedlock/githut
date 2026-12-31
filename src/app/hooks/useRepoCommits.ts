import {
  infiniteQueryOptions,
  queryOptions,
  useInfiniteQuery,
  useQueries,
  useQuery,
} from "@tanstack/react-query";
import { z } from "zod";
import { getGitHubClient } from "@/app/lib/github/client";
import { lastPage } from "@/app/lib/github/paginate";
import { useAuthStore } from "@/app/stores/auth";

// `author` / `committer` on a commit can be null when GitHub can't map the
// git author email to a GitHub user account. The git-native author inside
// `commit.author` is always present.
const MaybeGitHubUser = z
  .object({
    login: z.string(),
    avatar_url: z.string(),
    html_url: z.string().optional(),
  })
  .nullable();

const GitAuthor = z.object({
  name: z.string(),
  email: z.string(),
  date: z.string(),
});

export const CommitSummarySchema = z.object({
  sha: z.string(),
  html_url: z.string(),
  commit: z.object({
    author: GitAuthor,
    committer: GitAuthor,
    message: z.string(),
    verification: z.object({ verified: z.boolean() }).optional(),
  }),
  author: MaybeGitHubUser,
  committer: MaybeGitHubUser,
  parents: z.array(z.object({ sha: z.string(), html_url: z.string() })),
});

export const CommitListSchema = z.array(CommitSummarySchema);

export type CommitSummary = z.infer<typeof CommitSummarySchema>;

const COMMITS_PER_PAGE = 100;

export type CommitFilters = {
  /** GitHub login or commit email. */
  author?: string;
  path?: string;
  /** Local days, `YYYY-MM-DD`, both inclusive. */
  since?: string;
  until?: string;
};

/** A local day's first or last moment, as the instant GitHub filters by. */
export function dayBoundary(day: string, end: boolean): string | undefined {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!m) return undefined;
  const date = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  if (end) date.setHours(23, 59, 59);
  return date.toISOString().replace(/\.\d+Z$/, "Z");
}

function commitParams(owner: string, repo: string, ref: string, filters: CommitFilters) {
  const since = filters.since && dayBoundary(filters.since, false);
  const until = filters.until && dayBoundary(filters.until, true);
  return {
    owner,
    repo,
    sha: ref,
    ...(filters.author ? { author: filters.author } : {}),
    ...(filters.path ? { path: filters.path } : {}),
    ...(since ? { since } : {}),
    ...(until ? { until } : {}),
  };
}

export const repoCommitsInfiniteQueryOptions = (
  owner: string,
  repo: string,
  ref: string,
  filters: CommitFilters = {},
) =>
  infiniteQueryOptions({
    queryKey: ["repo-commits-infinite", owner, repo, ref, filters] as const,
    staleTime: 2 * 60_000,
    initialPageParam: 1,
    getNextPageParam: (page: CommitSummary[], _allPages, lastPageParam) =>
      page.length < COMMITS_PER_PAGE ? undefined : (lastPageParam as number) + 1,
    queryFn: async ({ pageParam, signal }): Promise<CommitSummary[]> => {
      const res = await getGitHubClient().request("GET /repos/{owner}/{repo}/commits", {
        ...commitParams(owner, repo, ref, filters),
        per_page: COMMITS_PER_PAGE,
        page: pageParam as number,
        request: { signal },
      });
      return CommitListSchema.parse(res.data);
    },
  });

export function useInfiniteRepoCommits(
  owner: string,
  repo: string,
  ref: string | undefined,
  filters?: CommitFilters,
) {
  const token = useAuthStore((s) => s.token);
  return useInfiniteQuery({
    ...repoCommitsInfiniteQueryOptions(owner, repo, ref ?? "", filters),
    enabled: !!token && !!owner && !!repo && !!ref,
  });
}

/** How many commits a listing holds in all: with one per page, the page count. */
export function useCommitCount(
  owner: string,
  repo: string,
  ref: string | undefined,
  filters: CommitFilters = {},
) {
  const token = useAuthStore((s) => s.token);
  return useQuery({
    queryKey: ["repo-commit-count", owner, repo, ref, filters],
    enabled: !!token && !!owner && !!repo && !!ref,
    staleTime: 2 * 60_000,
    queryFn: async ({ signal }): Promise<number> => {
      const res = await getGitHubClient().request("GET /repos/{owner}/{repo}/commits", {
        ...commitParams(owner, repo, ref ?? "", filters),
        per_page: 1,
        request: { signal },
      });
      return lastPage(res.headers.link) ?? (res.data as unknown[]).length;
    },
  });
}

export type CheckState = "SUCCESS" | "FAILURE" | "ERROR" | "PENDING" | "EXPECTED";

const RollupSchema = z.object({
  repository: z
    .record(
      z.string(),
      z
        .object({
          oid: z.string().optional(),
          statusCheckRollup: z
            .object({ state: z.enum(["SUCCESS", "FAILURE", "ERROR", "PENDING", "EXPECTED"]) })
            .nullish(),
        })
        .nullable(),
    )
    .nullable(),
});

const ROLLUPS_PER_REQUEST = 50;

/** The combined check state of each commit; commits without checks are absent. */
export function useCommitChecks(owner: string, repo: string, shas: string[]) {
  const token = useAuthStore((s) => s.token);
  const batches: string[][] = [];
  for (let i = 0; i < shas.length; i += ROLLUPS_PER_REQUEST)
    batches.push(shas.slice(i, i + ROLLUPS_PER_REQUEST));
  return useQueries({
    // One query per batch: loading older commits leaves the earlier ones cached.
    queries: batches.map((batch) =>
      queryOptions({
        queryKey: ["commit-checks", owner, repo, batch] as const,
        enabled: !!token,
        staleTime: 60_000,
        // Checks finish minutes after a push; settled batches stop asking.
        refetchInterval: (query: { state: { data?: Record<string, CheckState> } }) =>
          Object.values(query.state.data ?? {}).some((s) => s === "PENDING") ? 30_000 : false,
        queryFn: async ({ signal }): Promise<Record<string, CheckState>> => {
          const fields = batch
            .map(
              (sha, i) =>
                `c${i}: object(oid: "${sha}") { ... on Commit { oid statusCheckRollup { state } } }`,
            )
            .join("\n");
          const data = RollupSchema.parse(
            await getGitHubClient().graphql(
              `query CommitChecks($owner: String!, $repo: String!) { repository(owner: $owner, name: $repo) { ${fields} } }`,
              { owner, repo, request: { signal } },
            ),
          );
          const out: Record<string, CheckState> = {};
          for (const commit of Object.values(data.repository ?? {}))
            if (commit?.oid && commit.statusCheckRollup)
              out[commit.oid] = commit.statusCheckRollup.state;
          return out;
        },
      }),
    ),
    combine: mergeChecks,
  });
}

function mergeChecks(results: { data?: Record<string, CheckState> }[]): Record<string, CheckState> {
  return Object.assign({}, ...results.map((r) => r.data));
}
