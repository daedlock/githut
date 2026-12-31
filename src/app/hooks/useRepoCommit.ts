import { queryOptions, useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { getGitHubClient } from "@/app/lib/github/client";
import { hasNextPage } from "@/app/lib/github/paginate";
import { useAuthStore } from "@/app/stores/auth";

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

// GitHub's file-status values from the commit details endpoint. Matches the
// FileStatus union FileDiff expects, so we pass these through directly.
const CommitFileSchema = z.object({
  sha: z.string().optional(),
  filename: z.string(),
  previous_filename: z.string().optional(),
  status: z.enum(["added", "removed", "modified", "renamed", "copied", "changed", "unchanged"]),
  additions: z.number(),
  deletions: z.number(),
  changes: z.number(),
  // `patch` is omitted for binaries and very large diffs; keep nullable so the
  // FileDiff component can surface a "binary / unavailable" state.
  patch: z
    .string()
    .nullish()
    .transform((p) => p ?? null),
  blob_url: z.string().optional(),
  raw_url: z.string().optional(),
});

const CommitDetailSchema = z.object({
  sha: z.string(),
  html_url: z.string(),
  commit: z.object({
    author: GitAuthor,
    committer: GitAuthor,
    message: z.string(),
    comment_count: z.number().default(0),
    verification: z
      .object({
        verified: z.boolean(),
        reason: z.string(),
        signature: z.string().nullable(),
      })
      .optional(),
  }),
  author: MaybeGitHubUser,
  committer: MaybeGitHubUser,
  parents: z.array(z.object({ sha: z.string(), html_url: z.string() })),
  stats: z
    .object({
      total: z.number(),
      additions: z.number(),
      deletions: z.number(),
    })
    .optional(),
  files: z.array(CommitFileSchema).default([]),
});

export type CommitDetail = z.infer<typeof CommitDetailSchema> & {
  /** GitHub lists at most 3,000 files of a commit; true when it stopped there. */
  filesTruncated: boolean;
};
export type CommitFile = z.infer<typeof CommitFileSchema>;

const MAX_COMMIT_FILES = 3000;

export const repoCommitQueryOptions = (owner: string, repo: string, ref: string) =>
  queryOptions({
    queryKey: ["repo-commit", owner, repo, ref] as const,
    // Commits are immutable — once fetched a SHA's detail never changes.
    // Infinite staleTime means navigating away and back never re-fetches.
    staleTime: Infinity,
    gcTime: 10 * 60_000,
    queryFn: async ({ signal }): Promise<CommitDetail> => {
      const client = getGitHubClient();
      const fetchPage = (page: number) =>
        client.request("GET /repos/{owner}/{repo}/commits/{ref}", {
          owner,
          repo,
          ref,
          page,
          request: { signal },
        });
      const first = await fetchPage(1);
      const detail = CommitDetailSchema.parse(first.data);
      // Only the file list is paged; every page repeats the commit itself.
      let link = first.headers.link;
      for (let page = 2; hasNextPage(link); page++) {
        const res = await fetchPage(page);
        detail.files.push(...CommitDetailSchema.parse(res.data).files);
        link = res.headers.link;
      }
      return { ...detail, filesTruncated: detail.files.length >= MAX_COMMIT_FILES };
    },
  });

export function useRepoCommit(owner: string, repo: string, ref: string | undefined) {
  const token = useAuthStore((s) => s.token);
  return useQuery({
    ...repoCommitQueryOptions(owner, repo, ref ?? ""),
    enabled: !!token && !!owner && !!repo && !!ref,
  });
}
