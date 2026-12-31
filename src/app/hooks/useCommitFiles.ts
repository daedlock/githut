import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { invalidateRefs } from "@/app/hooks/useRepoRefs";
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

async function branchHead(owner: string, repo: string, branch: string): Promise<string | null> {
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

/** The first commit of an empty repository: there is no branch to commit onto yet. */
async function commitToEmpty(
  owner: string,
  repo: string,
  input: CommitInput,
): Promise<CommitResult> {
  let oid = "";
  for (const { path, bytes } of input.additions ?? []) {
    const res = await getGitHubClient().request("PUT /repos/{owner}/{repo}/contents/{path}", {
      owner,
      repo,
      path,
      message: [input.headline, input.body].filter(Boolean).join("\n\n"),
      content: bytesToBase64(bytes),
      branch: input.branch,
    });
    oid = res.data.commit.sha ?? "";
  }
  return { branch: input.branch, oid };
}

async function ensureBranch(owner: string, repo: string, name: string, sha: string) {
  try {
    await getGitHubClient().request("POST /repos/{owner}/{repo}/git/refs", {
      owner,
      repo,
      ref: `refs/heads/${name}`,
      sha,
    });
  } catch (error) {
    if (errorStatus(error) !== 422) throw error;
    const existing = await branchHead(owner, repo, name);
    // Left at this very commit by an attempt that failed after making the branch.
    if (existing === sha) return;
    if (existing) throw new Error(`A branch named ${name} already exists. Choose another name.`);
    throw error;
  }
}

export async function commitFiles(
  owner: string,
  repo: string,
  input: CommitInput,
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

  const paths = Object.keys(input.expected ?? {});
  if (input.expected && paths.length) {
    const actual = await blobsAt(owner, repo, head, paths);
    const changed = changedPaths(input.expected, actual);
    if (changed.length)
      throw new ConflictError(conflictMessage(changed, input.expected, actual), changed);
  }

  const branch = input.newBranch ?? input.branch;
  if (input.newBranch) await ensureBranch(owner, repo, input.newBranch, head);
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
          message: { headline: input.headline, body: input.body || undefined },
          fileChanges: {
            additions: (input.additions ?? []).map(({ path, bytes }) => ({
              path,
              contents: bytesToBase64(bytes),
            })),
            deletions: (input.deletions ?? []).map((path) => ({ path })),
          },
        },
      },
    );
    return { branch, oid: res.createCommitOnBranch.commit.oid };
  } catch (error) {
    throw commitError(error, branch);
  }
}

/** Everything read from a branch's files or history. */
const FILE_KEYS = [
  "repo-file",
  "repo-contents",
  "repo-tree",
  "repo-readme",
  "repo-blame",
  "path-commit",
  "directory-commits",
  "repo-commits-infinite",
  "repo-commit-count",
  "repo-languages",
  "repo",
];

export function useCommitFiles(owner: string, repo: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: CommitInput) => commitFiles(owner, repo, input),
    onSuccess: async () => {
      evictETagsForRepo(owner, repo);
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
