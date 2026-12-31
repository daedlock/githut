import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { branchHead, invalidateRefs, isBranchKey } from "@/app/hooks/useRepoRefs";
import { evictETagsForRepo, getGitHubClient } from "@/app/lib/github/client";
import { errorStatus } from "@/app/lib/github/errors";
import { bytesToBase64 } from "@/app/lib/github/fileBytes";
import { useAuthStore } from "@/app/stores/auth";

export type CommitInput = {
  /** The branch the change starts from. */
  branch: string;
  /** Commit to a new branch with this name instead. */
  newBranch?: string;
  headline: string;
  body?: string;
  additions?: Array<{ path: string; bytes: Uint8Array }>;
  deletions?: string[];
  /** What each path held when the change began: a blob SHA, or null when it must not exist. */
  expected?: Record<string, string | null>;
  /** The repository had no commits when the change began. */
  empty?: boolean;
};

export type CommitResult = { branch: string; oid: string };

/** The branch moved under an edit in a way that would lose somebody's work. */
export class ConflictError extends Error {
  paths: string[];
  constructor(message: string, paths: string[]) {
    super(message);
    this.name = "ConflictError";
    this.paths = paths;
  }
}

/** Paths whose content on the branch is no longer what the change was made against. */
export function changedPaths(
  expected: Record<string, string | null>,
  actual: Record<string, string | null>,
): string[] {
  return Object.keys(expected).filter((path) => expected[path] !== (actual[path] ?? null));
}

export function conflictMessage(
  paths: string[],
  expected: Record<string, string | null>,
  actual: Record<string, string | null>,
): string {
  const path = paths[0] ?? "";
  const more = paths.length > 1 ? ` (and ${paths.length - 1} more)` : "";
  if (expected[path] === null) return `${path}${more} already exists on this branch.`;
  if (!actual[path]) return `${path}${more} was deleted from this branch while you were editing.`;
  return `${path}${more} changed on this branch while you were editing.`;
}

function graphqlMessage(error: unknown): string {
  const errors = (error as { errors?: Array<{ message?: string }> } | null)?.errors;
  return errors?.[0]?.message ?? (error instanceof Error ? error.message : "");
}

/** GitHub's refusals in words that say what to do next. */
export function commitError(error: unknown, branch: string): Error {
  const message = graphqlMessage(error);
  if (/expected branch to point to|is at .* but expected/i.test(message))
    return new ConflictError(
      `Someone pushed to ${branch} at the same moment. Try again to commit on top of it.`,
      [],
    );
  if (/rule violations|protected branch|changes must be made through a pull request/i.test(message))
    return new Error(
      `${branch} is protected and doesn't take direct commits. Commit to a new branch and open a pull request.`,
    );
  return error instanceof Error ? error : new Error("The commit failed.");
}

async function blobsAt(
  owner: string,
  repo: string,
  sha: string,
  paths: string[],
): Promise<Record<string, string | null>> {
  const params = paths.map((_, i) => `$p${i}: String!`).join(", ");
  const fields = paths.map((_, i) => `f${i}: object(expression: $p${i}) { oid }`).join("\n");
  const res = await getGitHubClient().graphql<{
    repository: Record<string, { oid: string } | null>;
  }>(
    `query($owner: String!, $repo: String!, ${params}) {
      repository(owner: $owner, name: $repo) { ${fields} }
    }`,
    {
      owner,
      repo,
      ...Object.fromEntries(paths.map((path, i) => [`p${i}`, `${sha}:${path}`])),
    },
  );
  return Object.fromEntries(paths.map((path, i) => [path, res.repository[`f${i}`]?.oid ?? null]));
}

/** The name Git gives this content, for telling whether a file is already in place. */
export async function blobSha(bytes: Uint8Array): Promise<string> {
  const header = new TextEncoder().encode(`blob ${bytes.length}\0`);
  const all = new Uint8Array(header.length + bytes.length);
  all.set(header);
  all.set(bytes, header.length);
  const hash = await crypto.subtle.digest("SHA-1", all);
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

type Changes = Pick<CommitInput, "headline" | "body" | "additions" | "deletions">;

/** One commit on top of `head`, refused if the branch has moved. */
async function commitOnto(
  owner: string,
  repo: string,
  branch: string,
  head: string,
  { headline, body, additions = [], deletions = [] }: Changes,
): Promise<CommitResult> {
  try {
    const res = await getGitHubClient().graphql<{
      createCommitOnBranch: { commit: { oid: string } };
    }>(
      `mutation($input: CreateCommitOnBranchInput!) {
        createCommitOnBranch(input: $input) { commit { oid } }
      }`,
      {
        input: {
          branch: { repositoryNameWithOwner: `${owner}/${repo}`, branchName: branch },
          expectedHeadOid: head,
          message: { headline, body: body || undefined },
          fileChanges: {
            additions: additions.map(({ path, bytes }) => ({
              path,
              contents: bytesToBase64(bytes),
            })),
            deletions: deletions.map((path) => ({ path })),
          },
        },
      },
    );
    return { branch, oid: res.createCommitOnBranch.commit.oid };
  } catch (error) {
    throw commitError(error, branch);
  }
}

/**
 * An empty repository has no branch to commit onto. One file makes it, through
 * the only endpoint that can, and the rest follow in a single commit.
 */
async function commitToEmpty(
  owner: string,
  repo: string,
  input: CommitInput,
): Promise<CommitResult> {
  const [first, ...rest] = input.additions ?? [];
  if (!first) throw new Error("There is nothing to commit.");
  const res = await getGitHubClient().request("PUT /repos/{owner}/{repo}/contents/{path}", {
    owner,
    repo,
    path: first.path,
    message: [input.headline, input.body].filter(Boolean).join("\n\n"),
    content: bytesToBase64(first.bytes),
    branch: input.branch,
  });
  const oid = res.data.commit.sha ?? "";
  if (!rest.length) return { branch: input.branch, oid };
  return commitOnto(owner, repo, input.branch, oid, { ...input, additions: rest });
}

/** Branches one dialog has made, by name, with the commit each was made at. */
export type MadeBranches = Map<string, string>;

async function makeBranch(
  owner: string,
  repo: string,
  name: string,
  sha: string,
  made: MadeBranches,
) {
  // Left by this dialog's last attempt, which failed after making the branch.
  if (made.get(name) === sha && (await branchHead(owner, repo, name)) === sha) return;
  try {
    await getGitHubClient().request("POST /repos/{owner}/{repo}/git/refs", {
      owner,
      repo,
      ref: `refs/heads/${name}`,
      sha,
    });
  } catch (error) {
    if (errorStatus(error) === 422 && (await branchHead(owner, repo, name)))
      throw new Error(`A branch named ${name} already exists. Choose another name.`);
    throw error;
  }
  made.set(name, sha);
}

export async function commitFiles(
  owner: string,
  repo: string,
  input: CommitInput,
  made: MadeBranches = new Map(),
): Promise<CommitResult> {
  const head = await branchHead(owner, repo, input.branch);
  if (!head) {
    const { data } = await getGitHubClient().request("GET /repos/{owner}/{repo}/branches", {
      owner,
      repo,
      per_page: 1,
    });
    if (data.length) throw new Error(`The branch ${input.branch} no longer exists.`);
    return commitToEmpty(owner, repo, input);
  }

  let additions = input.additions ?? [];
  const { expected = {} } = input;
  const paths = Object.keys(expected);
  if (paths.length) {
    const actual = await blobsAt(owner, repo, head, paths);
    let changed = changedPaths(expected, actual);
    if (input.empty && changed.length) {
      // Files an earlier attempt got in before it failed are done, not in the way.
      const shas = await Promise.all(additions.map(({ bytes }) => blobSha(bytes)));
      const placed = new Set(
        additions.flatMap(({ path }, i) => (actual[path] === shas[i] ? [path] : [])),
      );
      changed = changed.filter((path) => !placed.has(path));
      additions = additions.filter(({ path }) => !placed.has(path));
    }
    if (changed.length)
      throw new ConflictError(conflictMessage(changed, expected, actual), changed);
    if (input.empty && !additions.length && !input.deletions?.length)
      return { branch: input.branch, oid: head };
  }

  if (input.newBranch) await makeBranch(owner, repo, input.newBranch, head, made);
  return commitOnto(owner, repo, input.newBranch ?? input.branch, head, { ...input, additions });
}

/** Everything read from a branch's files or history. */
const FILE_KEYS = [
  "repo-file",
  "repo-contents",
  "repo-tree",
  "repo-readme",
  "repo-blame",
  "path-commit",
  "repo-file-history",
  "directory-commits",
  "repo-commits-infinite",
  "repo-commit-count",
  "repo-languages",
  "repo",
];

export function useCommitFiles(owner: string, repo: string) {
  const client = useQueryClient();
  const [made] = useState<MadeBranches>(() => new Map());
  return useMutation({
    mutationFn: (input: CommitInput) => commitFiles(owner, repo, input, made),
    onSuccess: async ({ branch }) => {
      evictETagsForRepo(owner, repo);
      // Known before the counts are, or a first commit's page would say it isn't a branch.
      client.setQueryData(isBranchKey(owner, repo, branch), true);
      invalidateRefs(client, owner, repo);
      await Promise.all(
        FILE_KEYS.map((key) => client.invalidateQueries({ queryKey: [key, owner, repo] })),
      );
    },
  });
}

/** Whether a branch takes direct commits, as far as an ordinary reader may know. */
export const branchRulesQueryOptions = (owner: string, repo: string, branch: string) =>
  queryOptions({
    queryKey: ["branch-rules", owner, repo, branch] as const,
    staleTime: 60_000,
    queryFn: async () => {
      const client = getGitHubClient();
      const [rules, info] = await Promise.all([
        client
          .request("GET /repos/{owner}/{repo}/rules/branches/{branch}", { owner, repo, branch })
          .then((res) => (res.data as Array<{ type: string }>).map((rule) => rule.type))
          .catch(() => [] as string[]),
        client
          .request("GET /repos/{owner}/{repo}/branches/{branch}", { owner, repo, branch })
          .then((res) => res.data.protected)
          .catch(() => false),
      ]);
      return { isProtected: info, needsPullRequest: rules.includes("pull_request") };
    },
  });

export function useBranchRules(owner: string, repo: string, branch: string, enabled: boolean) {
  const token = useAuthStore((s) => s.token);
  return useQuery({
    ...branchRulesQueryOptions(owner, repo, branch),
    enabled: !!token && !!branch && enabled,
  });
}
