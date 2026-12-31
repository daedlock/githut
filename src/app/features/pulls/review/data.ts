import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo } from "react";
import { toast } from "sonner";
import { z } from "zod";
import type { FileViewedState } from "@/app/components/code/FileDiff";
import { pullsKeys } from "@/app/features/pulls/hooks";
import { type PrFile, PrFileSchema } from "@/app/features/pulls/schemas";
import { getGitHubClient } from "@/app/lib/github/client";
import { describeError } from "@/app/lib/github/errors";
import { useAuthStore } from "@/app/stores/auth";
import type { ThreadMeta } from "./threads";

// ─── Threads: what REST leaves out ─────────────────────────────────────────

const THREAD_META_QUERY = `
  query($owner: String!, $repo: String!, $number: Int!, $after: String) {
    repository(owner: $owner, name: $repo) {
      pullRequest(number: $number) {
        reviewThreads(first: 100, after: $after) {
          pageInfo { hasNextPage endCursor }
          nodes {
            id isOutdated subjectType originalLine originalStartLine
            viewerCanReply viewerCanResolve viewerCanUnresolve
            resolvedBy { login }
            comments(first: 1) { nodes { databaseId } }
          }
        }
      }
    }
  }
`;

type ThreadMetaResponse = {
  repository?: {
    pullRequest?: {
      reviewThreads?: {
        pageInfo: { hasNextPage: boolean; endCursor: string | null };
        nodes: {
          id: string;
          isOutdated: boolean;
          subjectType: "LINE" | "FILE";
          originalLine: number | null;
          originalStartLine: number | null;
          viewerCanReply: boolean;
          viewerCanResolve: boolean;
          viewerCanUnresolve: boolean;
          resolvedBy: { login: string } | null;
          comments: { nodes: { databaseId: number }[] };
        }[];
      };
    } | null;
  } | null;
};

/**
 * Thread details by root comment id. The key sits under the resolution query's,
 * so resolving a thread refreshes both.
 */
export function useThreadMeta(owner: string, repo: string, number: number) {
  const token = useAuthStore((s) => s.token);
  return useQuery({
    queryKey: [...pullsKeys.threadResolution(owner, repo, number), "meta"],
    staleTime: 30_000,
    enabled: !!token && Number.isFinite(number),
    queryFn: async (): Promise<Map<number, ThreadMeta>> => {
      const out = new Map<number, ThreadMeta>();
      let after: string | null = null;
      do {
        const res: ThreadMetaResponse = await getGitHubClient().graphql(THREAD_META_QUERY, {
          owner,
          repo,
          number,
          after,
        });
        const threads = res.repository?.pullRequest?.reviewThreads;
        for (const t of threads?.nodes ?? []) {
          const root = t.comments.nodes[0]?.databaseId;
          if (root == null) continue;
          out.set(root, {
            threadId: t.id,
            isOutdated: t.isOutdated,
            isFile: t.subjectType === "FILE",
            resolvedBy: t.resolvedBy?.login ?? null,
            canReply: t.viewerCanReply,
            canResolve: t.viewerCanResolve || t.viewerCanUnresolve,
            originalLine: t.originalLine,
            originalStartLine: t.originalStartLine,
          });
        }
        after = threads?.pageInfo.hasNextPage ? threads.pageInfo.endCursor : null;
      } while (after);
      return out;
    },
  });
}

// ─── Viewed files ──────────────────────────────────────────────────────────

export type ViewedState = FileViewedState;

const VIEWED_QUERY = `
  query($owner: String!, $repo: String!, $number: Int!, $after: String) {
    repository(owner: $owner, name: $repo) {
      pullRequest(number: $number) {
        files(first: 100, after: $after) {
          pageInfo { hasNextPage endCursor }
          nodes { path viewerViewedState }
        }
      }
    }
  }
`;

type ViewedResponse = {
  repository?: {
    pullRequest?: {
      files?: {
        pageInfo: { hasNextPage: boolean; endCursor: string | null };
        nodes: { path: string; viewerViewedState: ViewedState }[];
      } | null;
    } | null;
  } | null;
};

const viewedKey = (owner: string, repo: string, number: number) =>
  [...pullsKeys.files(owner, repo, number), "viewed"] as const;

export function useViewedFiles(owner: string, repo: string, number: number) {
  const token = useAuthStore((s) => s.token);
  return useQuery({
    queryKey: viewedKey(owner, repo, number),
    staleTime: 60_000,
    enabled: !!token && Number.isFinite(number),
    queryFn: async (): Promise<Map<string, ViewedState>> => {
      const out = new Map<string, ViewedState>();
      let after: string | null = null;
      do {
        const res: ViewedResponse = await getGitHubClient().graphql(VIEWED_QUERY, {
          owner,
          repo,
          number,
          after,
        });
        const files = res.repository?.pullRequest?.files;
        for (const f of files?.nodes ?? []) out.set(f.path, f.viewerViewedState);
        after = files?.pageInfo.hasNextPage ? files.pageInfo.endCursor : null;
      } while (after);
      return out;
    },
  });
}

export function useSetFileViewed(
  owner: string,
  repo: string,
  number: number,
  pullRequestId: string | undefined,
) {
  const queryClient = useQueryClient();
  const key = viewedKey(owner, repo, number);
  const put = (path: string, state: ViewedState) =>
    queryClient.setQueryData<Map<string, ViewedState>>(key, (prev) =>
      prev ? new Map(prev).set(path, state) : prev,
    );
  return useMutation({
    mutationFn: ({ path, viewed }: { path: string; viewed: boolean }) =>
      getGitHubClient().graphql(
        `mutation($id: ID!, $path: String!) {
          ${viewed ? "markFileAsViewed" : "unmarkFileAsViewed"}(input: { pullRequestId: $id, path: $path }) {
            clientMutationId
          }
        }`,
        { id: pullRequestId, path },
      ),
    onMutate: async ({ path, viewed }) => {
      await queryClient.cancelQueries({ queryKey: key });
      const prev = queryClient.getQueryData<Map<string, ViewedState>>(key)?.get(path);
      put(path, viewed ? "VIEWED" : "UNVIEWED");
      return { prev };
    },
    // Only this file goes back: others may have been ticked meanwhile.
    onError: (error, { path, viewed }, ctx) => {
      put(path, ctx?.prev ?? "UNVIEWED");
      toast.error(`Couldn't mark the file as ${viewed ? "viewed" : "not viewed"}`, {
        description: describeError(error),
      });
    },
  });
}

// ─── Comparisons ───────────────────────────────────────────────────────────

const CompareSchema = z.object({
  status: z.enum(["ahead", "behind", "diverged", "identical"]),
  merge_base_commit: z.object({ sha: z.string() }),
  files: z.array(PrFileSchema).optional(),
});

/** The compare API lists at most this many files, and has no next page for them. */
export const COMPARE_FILE_LIMIT = 300;

export type Comparison = {
  files: PrFile[];
  /** The base isn't an ancestor of the head: the branch was rebased or reset. */
  rewritten: boolean;
  mergeBase: string;
};

export type CommitRange = { base: string; head: string };

const RANGE = /^([0-9a-f]{40})\.\.([0-9a-f]{40})$/;

/** The `range` search param: `<base sha>..<head sha>`. */
export function parseRange(value: string | undefined): CommitRange | null {
  const m = RANGE.exec(value ?? "");
  return m ? { base: m[1]!, head: m[2]! } : null;
}

export const formatRange = (r: CommitRange) => `${r.base}..${r.head}`;

export function useCompareFiles(owner: string, repo: string, range: CommitRange | null) {
  const token = useAuthStore((s) => s.token);
  return useQuery({
    queryKey: ["pulls", "compare", owner, repo, range?.base, range?.head],
    enabled: !!token && !!range,
    staleTime: Number.POSITIVE_INFINITY,
    queryFn: async (): Promise<Comparison> => {
      const res = await getGitHubClient().request("GET /repos/{owner}/{repo}/compare/{basehead}", {
        owner,
        repo,
        basehead: `${range!.base}...${range!.head}`,
        per_page: 1,
      });
      const data = CompareSchema.parse(res.data);
      return {
        files: data.files ?? [],
        rewritten: data.status === "diverged" || data.status === "behind",
        mergeBase: data.merge_base_commit.sha,
      };
    },
  });
}

/**
 * The commit a pull request's diff starts from. `base.sha` is the tip of the
 * base branch, which has usually moved past it.
 */
export function mergeBaseQueryOptions(owner: string, repo: string, base: string, head: string) {
  return queryOptions({
    queryKey: ["pulls", "merge-base", owner, repo, base, head],
    staleTime: Number.POSITIVE_INFINITY,
    queryFn: async (): Promise<string> => {
      // Files come only with the first page, so the second keeps this small.
      const res = await getGitHubClient().request("GET /repos/{owner}/{repo}/compare/{basehead}", {
        owner,
        repo,
        basehead: `${base}...${head}`,
        per_page: 1,
        page: 2,
      });
      return CompareSchema.parse(res.data).merge_base_commit.sha;
    },
  });
}

export function useMergeBase(owner: string, repo: string, base?: string, head?: string) {
  const token = useAuthStore((s) => s.token);
  return useQuery({
    ...mergeBaseQueryOptions(owner, repo, base ?? "", head ?? ""),
    enabled: !!token && !!base && !!head,
  });
}

// ─── Whether the head branch takes our commits ─────────────────────────────

type HeadAccessResponse = {
  repository?: {
    pullRequest?: {
      viewerCanApplySuggestion: boolean;
      headRepository: { nameWithOwner: string } | null;
    } | null;
  } | null;
};

export type HeadAccess = { writable: boolean; reason?: string };

export function useHeadAccess(owner: string, repo: string, number: number, enabled: boolean) {
  const token = useAuthStore((s) => s.token);
  const query = useQuery({
    queryKey: ["pulls", "head-access", owner, repo, number],
    enabled: !!token && enabled,
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<HeadAccess> => {
      const res: HeadAccessResponse = await getGitHubClient().graphql(
        `query($owner: String!, $repo: String!, $number: Int!) {
          repository(owner: $owner, name: $repo) {
            pullRequest(number: $number) {
              viewerCanApplySuggestion
              headRepository { nameWithOwner }
            }
          }
        }`,
        { owner, repo, number },
      );
      const pr = res.repository?.pullRequest;
      if (!pr?.headRepository)
        return { writable: false, reason: "The branch's repository was deleted." };
      return pr.viewerCanApplySuggestion
        ? { writable: true }
        : {
            writable: false,
            reason: `You can't push to ${pr.headRepository.nameWithOwner}.`,
          };
    },
  });
  return useMemo(
    () =>
      query.data ?? {
        writable: false,
        reason: query.isError ? "Couldn't check whether you can push to this branch." : undefined,
      },
    [query.data, query.isError],
  );
}
