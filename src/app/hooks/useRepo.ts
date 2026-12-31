import { queryOptions, useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { getGitHubClient } from "@/app/lib/github/client";
import { useAuthStore } from "@/app/stores/auth";

const RepoSchema = z.object({
  id: z.number(),
  name: z.string(),
  full_name: z.string(),
  private: z.boolean(),
  visibility: z.string().optional(),
  archived: z.boolean().default(false),
  disabled: z.boolean().default(false),
  is_template: z.boolean().default(false),
  fork: z.boolean(),
  allow_forking: z.boolean().optional(),
  has_discussions: z.boolean().default(false),
  has_wiki: z.boolean().default(false),
  /** Kilobytes; 0 for a repository nobody has pushed to. */
  size: z.number().default(0),
  html_url: z.string(),
  description: z.string().nullable(),
  homepage: z.string().nullable(),
  language: z.string().nullable(),
  default_branch: z.string(),
  allow_auto_merge: z.boolean().optional(),
  allow_merge_commit: z.boolean().optional(),
  allow_squash_merge: z.boolean().optional(),
  allow_rebase_merge: z.boolean().optional(),
  delete_branch_on_merge: z.boolean().optional(),
  permissions: z
    .object({
      admin: z.boolean().optional(),
      maintain: z.boolean().optional(),
      push: z.boolean().optional(),
      triage: z.boolean().optional(),
      pull: z.boolean().optional(),
    })
    .optional(),
  stargazers_count: z.number(),
  subscribers_count: z.number().optional(),
  watchers_count: z.number(),
  forks_count: z.number(),
  open_issues_count: z.number(),
  topics: z.array(z.string()).default([]),
  /** Null until the first push. */
  pushed_at: z.string().nullable(),
  updated_at: z.string(),
  license: z
    .object({
      key: z.string(),
      name: z.string(),
      spdx_id: z.string().nullable(),
    })
    .nullable(),
  owner: z.object({
    login: z.string(),
    avatar_url: z.string(),
    html_url: z.string(),
    type: z.enum(["User", "Organization"]),
  }),
  parent: z
    .object({
      name: z.string(),
      full_name: z.string(),
      html_url: z.string(),
      default_branch: z.string(),
      owner: z.object({ login: z.string(), avatar_url: z.string() }),
    })
    .optional(),
  template_repository: z.object({ full_name: z.string(), html_url: z.string() }).nullish(),
  source: z
    .object({
      full_name: z.string(),
      html_url: z.string(),
    })
    .optional(),
});

export type Repo = z.infer<typeof RepoSchema>;

export const repoQueryOptions = (owner: string, repo: string) =>
  queryOptions({
    queryKey: ["repo", owner, repo] as const,
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<Repo> => {
      const client = getGitHubClient();
      const res = await client.request("GET /repos/{owner}/{repo}", { owner, repo });
      return RepoSchema.parse(res.data);
    },
  });

export function useRepo(owner: string, repo: string) {
  const token = useAuthStore((s) => s.token);
  return useQuery({
    ...repoQueryOptions(owner, repo),
    enabled: !!token && !!owner && !!repo,
  });
}
