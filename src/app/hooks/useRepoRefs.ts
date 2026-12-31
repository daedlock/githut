import {
  infiniteQueryOptions,
  type QueryClient,
  queryOptions,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { z } from "zod";
import type { CheckState } from "@/app/hooks/useRepoCommits";
import { evictETagsForRepo, getGitHubClient } from "@/app/lib/github/client";
import { errorStatus } from "@/app/lib/github/errors";
import { useAuthStore } from "@/app/stores/auth";

export type RefKind = "branch" | "tag";

const PREFIX: Record<RefKind, string> = { branch: "refs/heads/", tag: "refs/tags/" };

// ─── Search ────────────────────────────────────────────────────────────────

const SEARCH_LIMIT = 50;

const RefSearchSchema = z.object({
  repository: z
    .object({
      refs: z
        .object({ totalCount: z.number(), nodes: z.array(z.object({ name: z.string() })) })
        .nullable(),
    })
    .nullable(),
});

export type RefSearch = { names: string[]; total: number };

/**
 * Branches or tags whose name contains `query`, searched by GitHub, so a
 * repository's 900th branch is as easy to reach as its first.
 */
export function useRefSearch(
  owner: string,
  repo: string,
  kind: RefKind,
  query: string,
  enabled = true,
) {
  const token = useAuthStore((s) => s.token);
  return useQuery<RefSearch>({
    queryKey: ["repo-refs", owner, repo, kind, query],
    enabled: !!token && !!owner && !!repo && enabled,
    staleTime: 60_000,
    // Keep the last results up while typing, but never another repository's.
    placeholderData: (prev, query) =>
      query?.queryKey[1] === owner && query.queryKey[2] === repo && query.queryKey[3] === kind
        ? prev
        : undefined,
    queryFn: async ({ signal }): Promise<RefSearch> => {
      const data = RefSearchSchema.parse(
        await getGitHubClient().graphql(
          `query RefSearch($owner: String!, $repo: String!, $prefix: String!, $q: String) {
            repository(owner: $owner, name: $repo) {
              refs(refPrefix: $prefix, first: ${SEARCH_LIMIT}, query: $q, orderBy: {field: TAG_COMMIT_DATE, direction: DESC}) {
                totalCount
                nodes { name }
              }
            }
          }`,
          { owner, repo, prefix: PREFIX[kind], q: query || null, request: { signal } },
        ),
      );
      const refs = data.repository?.refs;
      return { names: refs?.nodes.map((n) => n.name) ?? [], total: refs?.totalCount ?? 0 };
    },
  });
}

// ─── Counts ────────────────────────────────────────────────────────────────

const CountsSchema = z.object({
  repository: z
    .object({
      branches: z.object({ totalCount: z.number() }).nullable(),
      tags: z.object({ totalCount: z.number() }).nullable(),
      releases: z.object({ totalCount: z.number() }),
    })
    .nullable(),
});

export type RefCounts = { branches: number; tags: number; releases: number };

export const refCountsQueryOptions = (owner: string, repo: string) =>
  queryOptions({
    queryKey: ["repo-ref-counts", owner, repo] as const,
    staleTime: 5 * 60_000,
    queryFn: async ({ signal }): Promise<RefCounts> => {
      const { repository } = CountsSchema.parse(
        await getGitHubClient().graphql(
          `query RefCounts($owner: String!, $repo: String!) {
            repository(owner: $owner, name: $repo) {
              branches: refs(refPrefix: "refs/heads/") { totalCount }
              tags: refs(refPrefix: "refs/tags/") { totalCount }
              releases { totalCount }
            }
          }`,
          { owner, repo, request: { signal } },
        ),
      );
      return {
        branches: repository?.branches?.totalCount ?? 0,
        tags: repository?.tags?.totalCount ?? 0,
        releases: repository?.releases.totalCount ?? 0,
      };
    },
  });

export function useRefCounts(owner: string, repo: string) {
  const token = useAuthStore((s) => s.token);
  return useQuery({
    ...refCountsQueryOptions(owner, repo),
    enabled: !!token && !!owner && !!repo,
  });
}

// ─── Branch overview ───────────────────────────────────────────────────────

const BranchNodeSchema = z.object({
  name: z.string(),
  branchProtectionRule: z.object({ id: z.string() }).nullable(),
  associatedPullRequests: z.object({
    nodes: z.array(
      z.object({
        number: z.number(),
        title: z.string(),
        state: z.enum(["OPEN", "CLOSED", "MERGED"]),
        isDraft: z.boolean(),
      }),
    ),
  }),
  openPulls: z.object({ nodes: z.array(z.object({ number: z.number() })) }),
  target: z
    .object({
      oid: z.string(),
      committedDate: z.string().optional(),
      messageHeadline: z.string().optional(),
      author: z
        .object({
          name: z.string().nullable(),
          user: z.object({ login: z.string(), avatarUrl: z.string() }).nullable(),
        })
        .nullish(),
      statusCheckRollup: z
        .object({ state: z.enum(["SUCCESS", "FAILURE", "ERROR", "PENDING", "EXPECTED"]) })
        .nullish(),
    })
    .nullable(),
});

const PageInfoSchema = z.object({ hasNextPage: z.boolean(), endCursor: z.string().nullable() });

const BranchPageSchema = z.object({
  repository: z
    .object({
      defaultBranchRef: BranchNodeSchema.nullish(),
      refs: z
        .object({
          totalCount: z.number(),
          pageInfo: PageInfoSchema,
          nodes: z.array(BranchNodeSchema),
        })
        .nullable(),
    })
    .nullable(),
});

export type BranchOverview = {
  name: string;
  sha: string;
  isProtected: boolean;
  date: string | null;
  headline: string;
  author: { name: string; login?: string; avatarUrl?: string } | null;
  checks: CheckState | null;
  pull: {
    number: number;
    title: string;
    state: "OPEN" | "CLOSED" | "MERGED";
    isDraft: boolean;
  } | null;
  /** Open pull requests from this branch, which deleting it would close. */
  openPulls: number[];
};

export type BranchPage = {
  /** The default branch, on the first page only, so it needn't wait for its turn by name. */
  main: BranchOverview | null;
  branches: BranchOverview[];
  total: number;
  next: string | null;
};

function toBranch(node: z.infer<typeof BranchNodeSchema>): BranchOverview {
  return {
    name: node.name,
    sha: node.target?.oid ?? "",
    isProtected: node.branchProtectionRule !== null,
    date: node.target?.committedDate ?? null,
    headline: node.target?.messageHeadline ?? "",
    author: node.target?.author
      ? {
          name: node.target.author.user?.login ?? node.target.author.name ?? "unknown",
          login: node.target.author.user?.login,
          avatarUrl: node.target.author.user?.avatarUrl,
        }
      : null,
    checks: node.target?.statusCheckRollup?.state ?? null,
    pull: node.associatedPullRequests.nodes[0] ?? null,
    openPulls: node.openPulls.nodes.map((pull) => pull.number),
  };
}

export const branchPagesQueryOptions = (owner: string, repo: string) =>
  infiniteQueryOptions({
    queryKey: ["repo-branch-overview", owner, repo] as const,
    staleTime: 60_000,
    initialPageParam: null as string | null,
    getNextPageParam: (page: BranchPage) => page.next,
    queryFn: async ({ pageParam, signal }): Promise<BranchPage> => {
      const data = BranchPageSchema.parse(
        await getGitHubClient().graphql(
          `query Branches($owner: String!, $repo: String!, $after: String, $first: Boolean!) {
            repository(owner: $owner, name: $repo) {
              defaultBranchRef @include(if: $first) { ...branch }
              refs(refPrefix: "refs/heads/", first: 100, after: $after) {
                totalCount
                pageInfo { hasNextPage endCursor }
                nodes { ...branch }
              }
            }
          }
          fragment branch on Ref {
            name
            branchProtectionRule { id }
            associatedPullRequests(first: 1, orderBy: {field: CREATED_AT, direction: DESC}) {
              nodes { number title state isDraft }
            }
            openPulls: associatedPullRequests(first: 10, states: OPEN) { nodes { number } }
            target {
              oid
              ... on Commit {
                committedDate
                messageHeadline
                author { name user { login avatarUrl(size: 48) } }
                statusCheckRollup { state }
              }
            }
          }`,
          { owner, repo, after: pageParam, first: pageParam === null, request: { signal } },
        ),
      );
      const refs = data.repository?.refs;
      if (!refs) return { main: null, branches: [], total: 0, next: null };
      const main = data.repository?.defaultBranchRef;
      return {
        main: main ? toBranch(main) : null,
        total: refs.totalCount,
        next: refs.pageInfo.hasNextPage ? refs.pageInfo.endCursor : null,
        branches: refs.nodes.map(toBranch),
      };
    },
  });

export function useBranchPages(owner: string, repo: string) {
  const token = useAuthStore((s) => s.token);
  return useInfiniteQuery({
    ...branchPagesQueryOptions(owner, repo),
    enabled: !!token && !!owner && !!repo,
  });
}

/** Same threshold as GitHub: no commit in three months. */
const STALE_AFTER_MS = 90 * 24 * 60 * 60 * 1000;

export type BranchGroup = "yours" | "active" | "stale" | "all";

/** Newest first; `group` narrows it, and the default branch always leads "all". */
export function selectBranches(
  branches: BranchOverview[],
  group: BranchGroup,
  { me, defaultBranch, query, now }: SelectBranchesOptions,
): BranchOverview[] {
  const q = query.trim().toLowerCase();
  const time = (b: BranchOverview) => (b.date ? Date.parse(b.date) : 0);
  return branches
    .filter((b) => {
      if (q && !b.name.toLowerCase().includes(q)) return false;
      if (group === "all") return true;
      if (b.name === defaultBranch) return false;
      if (group === "yours") return !!me && b.author?.login === me;
      return now - time(b) > STALE_AFTER_MS === (group === "stale");
    })
    .sort((a, b) => {
      if (a.name === defaultBranch) return -1;
      if (b.name === defaultBranch) return 1;
      return time(b) - time(a) || a.name.localeCompare(b.name);
    });
}

type SelectBranchesOptions = {
  me: string | undefined;
  defaultBranch: string | undefined;
  query: string;
  now: number;
};

export type Divergence = { ahead: number; behind: number };

const COMPARES_PER_REQUEST = 20;

/** Commits each branch has that `base` lacks, and the other way round. */
export function useDivergence(
  owner: string,
  repo: string,
  base: string | undefined,
  names: string[],
) {
  const token = useAuthStore((s) => s.token);
  return useQuery<Record<string, Divergence>>({
    queryKey: ["repo-divergence", owner, repo, base, names],
    enabled: !!token && !!base && names.length > 0,
    staleTime: 5 * 60_000,
    placeholderData: (prev, query) =>
      query?.queryKey[1] === owner && query.queryKey[2] === repo && query.queryKey[3] === base
        ? prev
        : undefined,
    queryFn: async ({ signal }): Promise<Record<string, Divergence>> => {
      const out: Record<string, Divergence> = {};
      for (let i = 0; i < names.length; i += COMPARES_PER_REQUEST) {
        const batch = names.slice(i, i + COMPARES_PER_REQUEST);
        const vars = batch.map((_, n) => `$r${n}: String!`).join(", ");
        const fields = batch
          .map(
            (_, n) =>
              `r${n}: ref(qualifiedName: $r${n}) { compare(headRef: $base) { aheadBy behindBy } }`,
          )
          .join("\n");
        const data = z
          .object({
            repository: z.record(
              z.string(),
              z
                .object({
                  compare: z.object({ aheadBy: z.number(), behindBy: z.number() }).nullable(),
                })
                .nullable(),
            ),
          })
          .parse(
            await getGitHubClient().graphql(
              `query Divergence($owner: String!, $repo: String!, $base: String!, ${vars}) { repository(owner: $owner, name: $repo) { ${fields} } }`,
              {
                owner,
                repo,
                base,
                ...Object.fromEntries(batch.map((name, n) => [`r${n}`, PREFIX.branch + name])),
                request: { signal },
              },
            ),
          );
        batch.forEach((name, n) => {
          const compare = data.repository[`r${n}`]?.compare;
          // GitHub compares from the branch to the base, so the sides swap.
          if (compare) out[name] = { ahead: compare.behindBy, behind: compare.aheadBy };
        });
      }
      return out;
    },
  });
}

/** What deleting a branch would take with it, as sentences for the dialog that asks. */
export function deleteWarning(
  branch: Pick<BranchOverview, "pull" | "openPulls">,
  divergence: Divergence | undefined,
  base: string | undefined,
): string {
  const out: string[] = [];
  const pulls = branch.openPulls.map((number) => `#${number}`);
  if (pulls.length === 1) out.push(`Pull request ${pulls[0]} is open from it and will be closed.`);
  else if (pulls.length)
    out.push(`Pull requests ${pulls.join(", ")} are open from it and will be closed.`);
  if (!divergence)
    out.push(
      `It hasn't been compared with ${base ?? "the default branch"}, so it may have commits that aren't there.`,
    );
  // A squash merge leaves the branch's own commits behind on purpose.
  else if (divergence.ahead && (branch.pull?.state !== "MERGED" || pulls.length))
    out.push(
      divergence.ahead === 1
        ? `It has 1 commit that isn't in ${base}.`
        : `It has ${divergence.ahead.toLocaleString()} commits that aren't in ${base}.`,
    );
  return out.join(" ");
}

// ─── Tags ──────────────────────────────────────────────────────────────────

const TagPageSchema = z.object({
  repository: z
    .object({
      refs: z
        .object({
          totalCount: z.number(),
          pageInfo: PageInfoSchema,
          nodes: z.array(
            z.object({
              name: z.string(),
              target: z
                .object({
                  __typename: z.string(),
                  oid: z.string(),
                  committedDate: z.string().optional(),
                  messageHeadline: z.string().optional(),
                  message: z.string().nullish(),
                  tagger: z.object({ date: z.string().nullable() }).nullish(),
                  tagTarget: z.object({ oid: z.string() }).optional(),
                })
                .nullable(),
            }),
          ),
        })
        .nullable(),
    })
    .nullable(),
});

export type TagOverview = {
  name: string;
  sha: string;
  date: string | null;
  message: string;
  hasRelease: boolean;
};

export type TagPage = { tags: TagOverview[]; total: number; next: string | null };

export function useTagPages(owner: string, repo: string, query: string) {
  const token = useAuthStore((s) => s.token);
  return useInfiniteQuery({
    queryKey: ["repo-tags", owner, repo, query],
    enabled: !!token && !!owner && !!repo,
    staleTime: 60_000,
    initialPageParam: null as string | null,
    getNextPageParam: (page: TagPage) => page.next,
    queryFn: async ({ pageParam, signal }): Promise<TagPage> => {
      const client = getGitHubClient();
      const data = TagPageSchema.parse(
        await client.graphql(
          `query Tags($owner: String!, $repo: String!, $after: String, $q: String) {
            repository(owner: $owner, name: $repo) {
              refs(refPrefix: "refs/tags/", first: 50, after: $after, query: $q, orderBy: {field: TAG_COMMIT_DATE, direction: DESC}) {
                totalCount
                pageInfo { hasNextPage endCursor }
                nodes {
                  name
                  target {
                    __typename
                    oid
                    ... on Commit { committedDate messageHeadline }
                    ... on Tag { message tagger { date } tagTarget: target { oid } }
                  }
                }
              }
            }
          }`,
          { owner, repo, after: pageParam, q: query || null, request: { signal } },
        ),
      );
      const refs = data.repository?.refs;
      if (!refs?.nodes.length) return { tags: [], total: refs?.totalCount ?? 0, next: null };

      const releases = z
        .object({
          repository: z.record(z.string(), z.object({ tagName: z.string() }).nullable()),
        })
        .parse(
          await client.graphql(
            `query TagReleases($owner: String!, $repo: String!, ${refs.nodes.map((_, i) => `$t${i}: String!`).join(", ")}) {
              repository(owner: $owner, name: $repo) {
                ${refs.nodes.map((_, i) => `t${i}: release(tagName: $t${i}) { tagName }`).join("\n")}
              }
            }`,
            {
              owner,
              repo,
              ...Object.fromEntries(refs.nodes.map((tag, i) => [`t${i}`, tag.name])),
              request: { signal },
            },
          ),
        ).repository;

      return {
        total: refs.totalCount,
        next: refs.pageInfo.hasNextPage ? refs.pageInfo.endCursor : null,
        tags: refs.nodes.map((tag, i) => ({
          name: tag.name,
          sha: tag.target?.tagTarget?.oid ?? tag.target?.oid ?? "",
          date: tag.target?.committedDate ?? tag.target?.tagger?.date ?? null,
          message: (tag.target?.message ?? tag.target?.messageHeadline ?? "").split("\n")[0] ?? "",
          hasRelease: !!releases[`t${i}`],
        })),
      };
    },
  });
}

// ─── Changes ───────────────────────────────────────────────────────────────

/** Refetch everything that lists a repository's branches and tags. */
export function invalidateRefs(client: QueryClient, owner: string, repo: string) {
  evictETagsForRepo(owner, repo);
  for (const key of [
    "repo-refs",
    "repo-branches",
    "repo-branch-overview",
    "repo-tags",
    "repo-ref-counts",
    "repo-divergence",
    "fork-status",
  ])
    void client.invalidateQueries({ queryKey: [key, owner, repo] });
}

/** Git's own rules, for telling people before GitHub refuses the name. */
export function refNameProblem(name: string): string | null {
  if (!name) return "Enter a name.";
  if (/[\s\p{Cc}~^:?*[\\]/u.test(name))
    return "Names can't contain spaces or any of ~ ^ : ? * [ \\";
  if (name.includes("..") || name.includes("@{") || name.includes("//"))
    return "Names can't contain .., @{ or //";
  if (/^[-/]|[/.]$|\.lock$|(^|\/)\.|^@$/.test(name))
    return "Names can't start with - or /, end with / or .lock, or have a part starting with a dot.";
  return null;
}

/** Create a branch at a commit. Also how a deleted branch comes back. */
export function useCreateBranch(owner: string, repo: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ name, sha, from }: { name: string; sha?: string; from?: string }) => {
      const client = getGitHubClient();
      const at =
        sha ??
        (
          await client.request("GET /repos/{owner}/{repo}/commits/{ref}", {
            owner,
            repo,
            ref: from ?? "HEAD",
          })
        ).data.sha;
      try {
        await client.request("POST /repos/{owner}/{repo}/git/refs", {
          owner,
          repo,
          ref: `refs/heads/${name}`,
          sha: at,
        });
      } catch (error) {
        if (
          errorStatus(error) === 422 &&
          /already exists/i.test(error instanceof Error ? error.message : "")
        )
          throw new Error(`A branch named ${name} already exists.`);
        throw error;
      }
      return name;
    },
    onSettled: () => invalidateRefs(queryClient, owner, repo),
  });
}

/** The commit a branch is at now, or null when there is no such branch. */
export async function branchHead(
  owner: string,
  repo: string,
  branch: string,
): Promise<string | null> {
  try {
    const res = await getGitHubClient().request("GET /repos/{owner}/{repo}/git/ref/{ref}", {
      owner,
      repo,
      ref: `heads/${branch}`,
    });
    return res.data.object.sha;
  } catch (error) {
    // 409 is an empty repository.
    if (errorStatus(error) === 404 || errorStatus(error) === 409) return null;
    throw error;
  }
}

/**
 * Deletes a branch only while it is at `sha`, the commit on show. Answers with
 * that commit, for putting the branch back, or null when it was already gone.
 */
export async function deleteBranch(
  owner: string,
  repo: string,
  { name, sha }: { name: string; sha: string },
): Promise<string | null> {
  const head = await branchHead(owner, repo, name);
  if (!head) return null;
  if (head !== sha)
    throw new Error(
      `${name} has changed since this page loaded, so it wasn't deleted. Close this and look at it again.`,
    );
  await deleteRef(owner, repo, `heads/${name}`);
  return head;
}

async function deleteRef(owner: string, repo: string, ref: string) {
  await getGitHubClient().request("DELETE /repos/{owner}/{repo}/git/refs/{ref}", {
    owner,
    repo,
    ref,
  });
}

export function useDeleteBranch(owner: string, repo: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (branch: { name: string; sha: string }) => deleteBranch(owner, repo, branch),
    onSettled: () => invalidateRefs(queryClient, owner, repo),
  });
}

export function useDeleteTag(owner: string, repo: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (name: string) => deleteRef(owner, repo, `tags/${name}`),
    onSettled: () => invalidateRefs(queryClient, owner, repo),
  });
}

/** The key `useIsBranch` reads, for a caller that has just made the branch. */
export const isBranchKey = (owner: string, repo: string, name: string | undefined) =>
  ["repo-refs", owner, repo, "is-branch", name] as const;

/** Tells a branch from a tag or commit: only a branch can take new commits. */
export function useIsBranch(owner: string, repo: string, name: string | undefined) {
  const token = useAuthStore((s) => s.token);
  return useQuery({
    queryKey: isBranchKey(owner, repo, name),
    enabled: !!token && !!name,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const data = await getGitHubClient().graphql<{ repository: { ref: object | null } }>(
        `query($owner: String!, $repo: String!, $ref: String!) {
          repository(owner: $owner, name: $repo) { ref(qualifiedName: $ref) { name } }
        }`,
        { owner, repo, ref: `refs/heads/${name}` },
      );
      return !!data.repository.ref;
    },
  });
}
