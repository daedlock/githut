import { queryOptions, useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { getGitHubClient } from "@/app/lib/github/client";
import { useAuthStore } from "@/app/stores/auth";

const BlameSchema = z.object({
  repository: z
    .object({
      object: z
        .object({
          blame: z
            .object({
              ranges: z.array(
                z.object({
                  startingLine: z.number(),
                  endingLine: z.number(),
                  age: z.number(),
                  commit: z.object({
                    oid: z.string(),
                    abbreviatedOid: z.string(),
                    messageHeadline: z.string(),
                    committedDate: z.string(),
                    author: z
                      .object({
                        name: z.string().nullish(),
                        email: z.string().nullish(),
                        user: z.object({ login: z.string(), avatarUrl: z.string() }).nullish(),
                      })
                      .nullable(),
                    parents: z.object({ nodes: z.array(z.object({ oid: z.string() })) }),
                  }),
                }),
              ),
            })
            .optional(),
        })
        .nullable(),
    })
    .nullable(),
});

export type BlameRange = {
  startingLine: number;
  endingLine: number;
  /** 1 (newest) to 10 (oldest), relative to the rest of the file. */
  age: number;
  commit: {
    oid: string;
    abbreviatedOid: string;
    messageHeadline: string;
    committedDate: string;
    author: {
      name?: string | null;
      email?: string | null;
      user?: {
        login: string;
        avatarUrl?: string;
      } | null;
    };
    /** The file before this commit, to keep following a line's history. */
    parentOid: string | null;
  };
};

export type RepoBlame = { ranges: BlameRange[] };

const BLAME_QUERY = `query FileBlame($owner: String!, $repo: String!, $rev: String!, $path: String!) {
  repository(owner: $owner, name: $repo) {
    object(expression: $rev) {
      ... on Commit {
        blame(path: $path) {
          ranges {
            startingLine
            endingLine
            age
            commit {
              oid
              abbreviatedOid
              messageHeadline
              committedDate
              author { name email user { login avatarUrl(size: 48) } }
              parents(first: 1) { nodes { oid } }
            }
          }
        }
      }
    }
  }
}`;

/**
 * GitHub's own blame, in line order, with neighbouring ranges from the same
 * commit joined (it splits them where the lines moved separately).
 */
export function parseBlame(data: unknown): RepoBlame {
  const blame = BlameSchema.parse(data).repository?.object?.blame;
  if (!blame) throw new Error("GitHub couldn't blame this file.");
  const ranges: BlameRange[] = [];
  for (const { commit, ...range } of [...blame.ranges].sort(
    (a, b) => a.startingLine - b.startingLine,
  )) {
    const last = ranges.at(-1);
    if (last && last.commit.oid === commit.oid && last.endingLine + 1 === range.startingLine) {
      last.endingLine = range.endingLine;
      continue;
    }
    const { parents, author, ...rest } = commit;
    ranges.push({
      ...range,
      commit: { ...rest, author: author ?? {}, parentOid: parents.nodes[0]?.oid ?? null },
    });
  }
  return { ranges };
}

export const repoBlameQueryOptions = (owner: string, repo: string, path: string, ref: string) =>
  queryOptions({
    queryKey: ["repo-blame", owner, repo, path, ref] as const,
    staleTime: 5 * 60_000,
    queryFn: async ({ signal }): Promise<RepoBlame> =>
      parseBlame(
        // `^{commit}` turns an annotated tag into the commit it names.
        await getGitHubClient().graphql(BLAME_QUERY, {
          owner,
          repo,
          rev: `${ref}^{commit}`,
          path,
          request: { signal },
        }),
      ),
  });

export function useRepoBlame(owner: string, repo: string, path: string, ref: string | undefined) {
  const token = useAuthStore((s) => s.token);
  return useQuery({
    ...repoBlameQueryOptions(owner, repo, path, ref ?? ""),
    enabled: !!token && !!owner && !!repo && !!path && !!ref,
  });
}
