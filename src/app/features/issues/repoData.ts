import { queryOptions, useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { getGitHubClient } from "@/app/lib/github/client";
import { fetchAllPages } from "@/app/lib/github/paginate";
import { useAuthStore } from "@/app/stores/auth";
import { issueGraph } from "./graph";
import { issueKeys } from "./keys";

// What an issue in this repository can be given: people, milestones, types.

const AssignableSchema = z.array(
  z.object({ id: z.number(), login: z.string(), avatar_url: z.string() }),
);
export type AssignableUser = z.infer<typeof AssignableSchema>[number];

/** Everyone who can be assigned here. Unlike collaborators, any reader may list them. */
export function useAssignableUsers(owner: string, repo: string, enabled = true) {
  const token = useAuthStore((s) => s.token);
  return useQuery({
    queryKey: issueKeys.assignable(owner, repo),
    enabled: enabled && !!token && !!owner && !!repo,
    staleTime: 5 * 60_000,
    queryFn: () =>
      fetchAllPages(
        (page) =>
          getGitHubClient().request("GET /repos/{owner}/{repo}/assignees", {
            owner,
            repo,
            per_page: 100,
            page,
          }),
        (data) => AssignableSchema.parse(data),
      ),
  });
}

const MilestonesSchema = z.array(
  z.object({
    id: z.number(),
    number: z.number(),
    title: z.string(),
    state: z.enum(["open", "closed"]),
    due_on: z.string().nullable(),
    open_issues: z.number(),
    closed_issues: z.number(),
  }),
);
export type Milestone = z.infer<typeof MilestonesSchema>[number];

/** Every milestone, open ones first. */
export const milestonesQueryOptions = (owner: string, repo: string) =>
  queryOptions({
    queryKey: issueKeys.milestones(owner, repo),
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const all = await fetchAllPages(
        (page) =>
          getGitHubClient().request("GET /repos/{owner}/{repo}/milestones", {
            owner,
            repo,
            state: "all",
            per_page: 100,
            page,
          }),
        (data) => MilestonesSchema.parse(data),
      );
      return all.sort((a, b) => Number(a.state === "closed") - Number(b.state === "closed"));
    },
  });

export function useMilestones(owner: string, repo: string, enabled = true) {
  const token = useAuthStore((s) => s.token);
  return useQuery({
    ...milestonesQueryOptions(owner, repo),
    enabled: enabled && !!token && !!owner && !!repo,
  });
}

export type IssueType = {
  id: string;
  name: string;
  /** GitHub's colour name, e.g. "RED". */
  color: string;
  description: string | null;
};

/** The repository's issue types; empty where the owner hasn't set any up. */
export function useIssueTypes(owner: string, repo: string, enabled = true) {
  const token = useAuthStore((s) => s.token);
  return useQuery({
    queryKey: issueKeys.types(owner, repo),
    enabled: enabled && !!token && !!owner && !!repo,
    staleTime: 10 * 60_000,
    queryFn: async (): Promise<IssueType[]> => {
      const data = await issueGraph<{
        repository: { issueTypes: { nodes: (IssueType & { isEnabled: boolean })[] } | null } | null;
      }>(
        owner,
        repo,
        `query($owner: String!, $repo: String!) {
          repository(owner: $owner, name: $repo) {
            issueTypes(first: 50) { nodes { id name color description isEnabled } }
          }
        }`,
        { owner, repo },
      );
      return (data.repository?.issueTypes?.nodes ?? []).filter((type) => type.isEnabled);
    },
  });
}

export type PinnedIssue = {
  number: number;
  title: string;
  state: "OPEN" | "CLOSED";
  stateReason: string | null;
};

export function usePinnedIssues(owner: string, repo: string) {
  const token = useAuthStore((s) => s.token);
  return useQuery({
    queryKey: issueKeys.pinned(owner, repo),
    enabled: !!token && !!owner && !!repo,
    staleTime: 60_000,
    queryFn: async (): Promise<PinnedIssue[]> => {
      const data = await issueGraph<{
        repository: { pinnedIssues: { nodes: { issue: PinnedIssue }[] } | null } | null;
      }>(
        owner,
        repo,
        `query($owner: String!, $repo: String!) {
          repository(owner: $owner, name: $repo) {
            pinnedIssues(first: 3) { nodes { issue { number title state stateReason } } }
          }
        }`,
        { owner, repo },
      );
      return (data.repository?.pinnedIssues?.nodes ?? []).map((node) => node.issue);
    },
  });
}
