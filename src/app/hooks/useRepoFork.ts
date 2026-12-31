import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { invalidateRefs } from "@/app/hooks/useRepoRefs";
import { evictETagsForRepo, getGitHubClient } from "@/app/lib/github/client";
import { errorStatus } from "@/app/lib/github/errors";
import { fetchAllPages } from "@/app/lib/github/paginate";
import { useAuthStore } from "@/app/stores/auth";

const OwnerSchema = z.object({ login: z.string(), avatar_url: z.string() });
export type RepoOwner = z.infer<typeof OwnerSchema>;

/** Organizations the viewer belongs to, for choosing where a repository goes. */
export function useMyOrganizations(enabled = true) {
  const accountId = useAuthStore((s) => s.accountId);
  return useQuery({
    queryKey: ["my-organizations", accountId],
    enabled: !!accountId && enabled,
    staleTime: 5 * 60_000,
    queryFn: ({ signal }) =>
      fetchAllPages(
        (page) =>
          getGitHubClient().request("GET /user/orgs", {
            per_page: 100,
            page,
            request: { signal },
          }),
        z.array(OwnerSchema).parse,
      ),
  });
}

const ForksSchema = z.object({
  repository: z.object({
    forks: z.object({
      nodes: z.array(
        z.object({
          nameWithOwner: z.string(),
          viewerPermission: z.string().nullable(),
          defaultBranchRef: z.object({ name: z.string() }).nullable(),
        }),
      ),
    }),
  }),
});

export type MyFork = { fullName: string; defaultBranch: string };

/** The viewer's own forks of a repository that they can push to. */
export function useMyForks(owner: string, repo: string, enabled: boolean) {
  const accountId = useAuthStore((s) => s.accountId);
  return useQuery({
    queryKey: ["my-forks", accountId, owner, repo],
    enabled: !!accountId && enabled,
    staleTime: 60_000,
    queryFn: async (): Promise<MyFork[]> => {
      const data = ForksSchema.parse(
        await getGitHubClient().graphql(
          `query($owner: String!, $repo: String!) {
            repository(owner: $owner, name: $repo) {
              forks(first: 20, affiliations: [OWNER, ORGANIZATION_MEMBER]) {
                nodes { nameWithOwner viewerPermission defaultBranchRef { name } }
              }
            }
          }`,
          { owner, repo },
        ),
      );
      return data.repository.forks.nodes
        .filter((fork) => /^(ADMIN|MAINTAIN|WRITE)$/.test(fork.viewerPermission ?? ""))
        .map((fork) => ({
          fullName: fork.nameWithOwner,
          defaultBranch: fork.defaultBranchRef?.name ?? "main",
        }));
    },
  });
}

const NewRepoSchema = z.object({
  name: z.string(),
  full_name: z.string(),
  default_branch: z.string(),
  owner: z.object({ login: z.string() }),
});
export type NewRepo = z.infer<typeof NewRepoSchema>;

const FORK_READY_TRIES = 15;

/** GitHub copies a fork after answering, so wait until it has a branch to show. */
async function waitForFork(fork: NewRepo) {
  for (let i = 0; i < FORK_READY_TRIES; i++) {
    const branches = await getGitHubClient()
      .request("GET /repos/{owner}/{repo}/branches", {
        owner: fork.owner.login,
        repo: fork.name,
        per_page: 1,
      })
      .then((res) => res.data.length)
      .catch(() => 0);
    if (branches) return;
    await new Promise((resolve) => setTimeout(resolve, 2_000));
  }
}

export function useForkRepo(owner: string, repo: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      organization?: string;
      name?: string;
      defaultBranchOnly: boolean;
    }) => {
      const res = await getGitHubClient().request("POST /repos/{owner}/{repo}/forks", {
        owner,
        repo,
        organization: input.organization,
        name: input.name,
        default_branch_only: input.defaultBranchOnly,
      });
      const fork = NewRepoSchema.parse(res.data);
      await waitForFork(fork);
      return fork;
    },
    onSuccess: () => {
      evictETagsForRepo(owner, repo);
      void client.invalidateQueries({ queryKey: ["my-forks"] });
      void client.invalidateQueries({ queryKey: ["repo", owner, repo] });
      void client.invalidateQueries({ queryKey: ["sidebar"] });
    },
  });
}

/** Bring a fork's branch up to date with the repository it came from. */
export function useSyncFork(owner: string, repo: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (branch: string) => {
      try {
        const res = await getGitHubClient().request("POST /repos/{owner}/{repo}/merge-upstream", {
          owner,
          repo,
          branch,
        });
        return res.data.merge_type ?? "none";
      } catch (error) {
        if (errorStatus(error) === 409)
          throw new Error(
            `${branch} has commits that conflict with the original. Merge them with git or a pull request.`,
          );
        throw error;
      }
    },
    onSuccess: () => {
      evictETagsForRepo(owner, repo);
      invalidateRefs(client, owner, repo);
      void client.invalidateQueries({
        predicate: ({ queryKey }) => queryKey[1] === owner && queryKey[2] === repo,
      });
    },
  });
}

/** How a fork's branch stands against the original's default branch. */
export function useForkStatus(
  owner: string,
  repo: string,
  branch: string | undefined,
  parent: { owner: string; branch: string } | undefined,
) {
  const token = useAuthStore((s) => s.token);
  return useQuery({
    queryKey: ["fork-status", owner, repo, branch, parent?.owner, parent?.branch],
    enabled: !!token && !!branch && !!parent,
    staleTime: 60_000,
    queryFn: async () => {
      const res = await getGitHubClient().request("GET /repos/{owner}/{repo}/compare/{basehead}", {
        owner,
        repo,
        basehead: `${parent?.owner}:${parent?.branch}...${branch}`,
        per_page: 1,
        // The files come with the first page only.
        page: 2,
      });
      return { ahead: res.data.ahead_by, behind: res.data.behind_by };
    },
  });
}

export type NewRepoInput = {
  /** Empty for the viewer's own account. */
  organization?: string;
  name: string;
  description?: string;
  visibility: "public" | "private" | "internal";
  autoInit: boolean;
  gitignore?: string;
  license?: string;
  template?: { owner: string; repo: string; allBranches: boolean };
};

export function useCreateRepo() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (input: NewRepoInput) => {
      const github = getGitHubClient();
      const shared = {
        name: input.name,
        description: input.description || undefined,
        private: input.visibility !== "public",
      };
      if (input.template) {
        const res = await github.request("POST /repos/{template_owner}/{template_repo}/generate", {
          template_owner: input.template.owner,
          template_repo: input.template.repo,
          owner: input.organization,
          include_all_branches: input.template.allBranches,
          ...shared,
        });
        return NewRepoSchema.parse(res.data);
      }
      const options = {
        ...shared,
        auto_init: input.autoInit || !!input.gitignore || !!input.license,
        gitignore_template: input.gitignore || undefined,
        license_template: input.license || undefined,
      };
      const res = input.organization
        ? await github.request("POST /orgs/{org}/repos", {
            org: input.organization,
            ...options,
            // GitHub knows "internal" but its published types don't.
            visibility: input.visibility as "private",
          })
        : await github.request("POST /user/repos", options);
      return NewRepoSchema.parse(res.data);
    },
    onSuccess: () => void client.invalidateQueries({ queryKey: ["sidebar"] }),
  });
}

/** Letters, digits, dot, dash and underscore; GitHub turns anything else into dashes. */
export function repoNameProblem(name: string): string | null {
  if (!name) return null;
  if (name.length > 100) return "Names can be up to 100 characters.";
  if (/^\.{1,2}$/.test(name) || /\.(git|wiki)$/i.test(name))
    return "GitHub reserves this name. Choose another.";
  if (!/^[\w.-]+$/.test(name)) return "Use letters, numbers, dots, dashes and underscores.";
  return null;
}
