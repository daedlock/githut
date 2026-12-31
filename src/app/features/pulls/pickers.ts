import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { z } from "zod";
import { invalidatePrLists, pullsKeys } from "@/app/features/pulls/hooks";
import type { PullRequest } from "@/app/features/pulls/schemas";
import { assertCanMutate } from "@/app/lib/connectivity";
import {
  githubAvatarUrl,
  isLikelyGitHubLogin,
  knownGitHubAppActorForInput,
  knownGitHubAppActorsForQuery,
} from "@/app/lib/github/appActors";
import { evictETagsForRepo, getGitHubClient } from "@/app/lib/github/client";
import { describeError, errorStatus } from "@/app/lib/github/errors";
import { fetchAllPages } from "@/app/lib/github/paginate";
import { useAuthStore } from "@/app/stores/auth";

const RepoLabelSchema = z.object({
  id: z.number(),
  name: z.string(),
  color: z.string(),
  description: z.string().nullable().optional(),
});
export type RepoLabel = z.infer<typeof RepoLabelSchema>;

const RepoLabelsResponseSchema = z.array(RepoLabelSchema);

const CollaboratorSchema = z.object({
  id: z.number(),
  login: z.string(),
  avatar_url: z.string(),
  type: z.string().optional(),
});
export type Collaborator = z.infer<typeof CollaboratorSchema>;

const CollaboratorsResponseSchema = z.array(CollaboratorSchema);

const TeamSchema = z.object({ slug: z.string(), name: z.string() });
export type RepoTeam = z.infer<typeof TeamSchema>;

const MilestoneSchema = z.object({
  id: z.number(),
  number: z.number(),
  title: z.string(),
  state: z.string(),
  due_on: z.string().nullish(),
});
export type RepoMilestone = z.infer<typeof MilestoneSchema>;

const GitHubUserSearchResultSchema = z.object({
  login: z.string(),
  avatar_url: z.string(),
  type: z.string().optional(),
});
export type GitHubUserSearchResult = z.infer<typeof GitHubUserSearchResultSchema>;

const GitHubUserSearchResponseSchema = z.object({
  items: z.array(GitHubUserSearchResultSchema),
});

const REQUEST_REVIEWS_BY_LOGIN_MUTATION = /* GraphQL */ `
  mutation RequestReviewsByLogin(
    $pullRequestId: ID!
    $userLogins: [String!]
    $botLogins: [String!]
  ) {
    requestReviewsByLogin(
      input: {
        pullRequestId: $pullRequestId
        userLogins: $userLogins
        botLogins: $botLogins
        union: true
      }
    ) {
      pullRequest { id }
    }
  }
`;

export const repoLabelsKey = (owner: string, repo: string) => ["repo-labels", owner, repo] as const;

export const repoCollaboratorsKey = (owner: string, repo: string) =>
  ["repo-collaborators", owner, repo] as const;

export const githubUserSearchKey = (query: string) =>
  ["github-user-search", query.trim().toLowerCase()] as const;

export const repoLabelsQueryOptions = (owner: string, repo: string) =>
  queryOptions({
    queryKey: repoLabelsKey(owner, repo),
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<RepoLabel[]> => {
      const client = getGitHubClient();
      return fetchAllPages(
        (page) =>
          client.request("GET /repos/{owner}/{repo}/labels", { owner, repo, per_page: 100, page }),
        RepoLabelsResponseSchema.parse,
      );
    },
  });

export function useRepoLabels(owner: string, repo: string) {
  const token = useAuthStore((s) => s.token);
  return useQuery({
    ...repoLabelsQueryOptions(owner, repo),
    enabled: !!token && !!owner && !!repo,
  });
}

/** Everyone who can be assigned. Unlike the collaborator list, anyone who can read the repo may ask. */
export const repoCollaboratorsQueryOptions = (owner: string, repo: string) =>
  queryOptions({
    queryKey: repoCollaboratorsKey(owner, repo),
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<Collaborator[]> => {
      const client = getGitHubClient();
      return fetchAllPages(
        (page) =>
          client.request("GET /repos/{owner}/{repo}/assignees", {
            owner,
            repo,
            per_page: 100,
            page,
          }),
        CollaboratorsResponseSchema.parse,
      );
    },
  });

export function useRepoCollaborators(owner: string, repo: string) {
  const token = useAuthStore((s) => s.token);
  return useQuery({
    ...repoCollaboratorsQueryOptions(owner, repo),
    enabled: !!token && !!owner && !!repo,
  });
}

/** Teams that can review; none for a personal repository or without access to the org's teams. */
export function useRepoTeams(owner: string, repo: string) {
  const token = useAuthStore((s) => s.token);
  return useQuery({
    queryKey: ["repo-teams", owner, repo] as const,
    enabled: !!token && !!owner && !!repo,
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<RepoTeam[]> => {
      const client = getGitHubClient();
      try {
        return await fetchAllPages(
          (page) =>
            client.request("GET /repos/{owner}/{repo}/teams", { owner, repo, per_page: 100, page }),
          z.array(TeamSchema).parse,
        );
      } catch (error) {
        const status = errorStatus(error);
        if (status === 403 || status === 404) return [];
        throw error;
      }
    },
  });
}

export function useRepoMilestones(owner: string, repo: string, enabled = true) {
  const token = useAuthStore((s) => s.token);
  return useQuery({
    queryKey: ["repo-open-milestones", owner, repo] as const,
    enabled: !!token && !!owner && !!repo && enabled,
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<RepoMilestone[]> => {
      const client = getGitHubClient();
      return fetchAllPages(
        (page) =>
          client.request("GET /repos/{owner}/{repo}/milestones", {
            owner,
            repo,
            state: "open",
            sort: "due_on",
            per_page: 100,
            page,
          }),
        z.array(MilestoneSchema).parse,
      );
    },
  });
}

export function useGitHubUserSearch(query: string) {
  const token = useAuthStore((s) => s.token);
  const q = query.trim();

  return useQuery({
    queryKey: githubUserSearchKey(q),
    enabled: !!token && q.length >= 2,
    staleTime: 60_000,
    queryFn: async (): Promise<GitHubUserSearchResult[]> => {
      const client = getGitHubClient();
      const res = await client.request("GET /search/users", {
        q: `${q} in:login`,
        per_page: 10,
      });
      return GitHubUserSearchResponseSchema.parse(res.data).items;
    },
  });
}

export function reviewerLoginForInput(input: string) {
  const q = input.trim();
  return knownGitHubAppActorForInput(q)?.reviewerLogin ?? (isLikelyGitHubLogin(q) ? q : null);
}

export function reviewerAvatarForLogin(login: string) {
  const known = knownGitHubAppActorForInput(login);
  return known?.avatarUrl ?? githubAvatarUrl(login);
}

export function reviewerDisplayLogin(login: string) {
  return knownGitHubAppActorForInput(login)?.reviewerLogin ?? login;
}

function reviewerAliases(login: string) {
  const known = knownGitHubAppActorForInput(login);
  return [login, known?.reviewerLogin, known?.botLogin, known?.mentionLogin].filter(
    (value): value is string => !!value,
  );
}

function splitReviewRequestLogins(logins: string[]) {
  const userLogins: string[] = [];
  const botLogins: string[] = [];

  for (const login of logins) {
    const known = knownGitHubAppActorForInput(login);
    const botLogin = known?.botLogin ?? (login.endsWith("[bot]") ? login : null);
    if (botLogin) botLogins.push(botLogin);
    else userLogins.push(login);
  }

  return { userLogins, botLogins };
}

export function knownReviewerItemsForQuery(query: string) {
  return knownGitHubAppActorsForQuery(query).map((actor) => ({
    id: actor.reviewerLogin,
    label: actor.displayLogin,
    description: actor.description,
    avatarUrl: actor.avatarUrl,
  }));
}

// ─── Mutations ─────────────────────────────────────────────────────────────
//
// Every sidebar edit shows at once, then reads the pull request back. A failed
// one goes back to what it was and says why. Edits to one pull request are sent
// one at a time, in the order they were made.

type Snapshot = { prev: PullRequest | undefined };

function usePrEdit<Vars>(
  owner: string,
  repo: string,
  number: number,
  {
    run,
    patch,
    failed,
  }: {
    run: (vars: Vars) => Promise<unknown>;
    patch: (pr: PullRequest, vars: Vars) => PullRequest;
    failed: string;
  },
) {
  const queryClient = useQueryClient();
  const key = pullsKeys.detail(owner, repo, number);
  const mutationKey = ["pulls", "edit", owner, repo, number];
  // This edit counts too until it has settled.
  const last = () => queryClient.isMutating({ mutationKey }) <= 1;
  return useMutation<unknown, Error, Vars, Snapshot>({
    mutationKey,
    scope: { id: mutationKey.join("/") },
    mutationFn: async (vars) => {
      assertCanMutate();
      return run(vars);
    },
    onMutate: async (vars) => {
      await queryClient.cancelQueries({ queryKey: key });
      const prev = queryClient.getQueryData<PullRequest>(key);
      if (prev) queryClient.setQueryData<PullRequest>(key, patch(prev, vars));
      return { prev };
    },
    onError: (error, _vars, ctx) => {
      // With others on their way, going back would undo those as well.
      if (ctx?.prev && last()) queryClient.setQueryData(key, ctx.prev);
      toast.error(failed, { description: describeError(error) });
    },
    onSettled: () => {
      evictETagsForRepo(owner, repo);
      // An answer from between two edits would show the next one undone.
      if (!last()) return;
      return Promise.all([
        queryClient.invalidateQueries({ queryKey: key }),
        queryClient.invalidateQueries({ queryKey: pullsKeys.timeline(owner, repo, number) }),
        queryClient.invalidateQueries({ queryKey: pullsKeys.mergeStatus(owner, repo, number) }),
        invalidatePrLists(queryClient, owner, repo),
      ]);
    },
  });
}

export type ListEdit = { add: string[]; remove: string[] };

export async function setAssignees(
  owner: string,
  repo: string,
  number: number,
  { add, remove }: ListEdit,
) {
  const client = getGitHubClient();
  const target = { owner, repo, issue_number: number };
  if (add.length)
    await client.request("POST /repos/{owner}/{repo}/issues/{issue_number}/assignees", {
      ...target,
      assignees: add,
    });
  if (remove.length)
    await client.request("DELETE /repos/{owner}/{repo}/issues/{issue_number}/assignees", {
      ...target,
      assignees: remove,
    });
}

export function useSetPrAssignees(owner: string, repo: string, number: number) {
  return usePrEdit<ListEdit>(owner, repo, number, {
    failed: "Couldn't change the assignees",
    run: (vars) => setAssignees(owner, repo, number, vars),
    patch: (pr, { add, remove }) => ({
      ...pr,
      assignees: [
        ...pr.assignees.filter((a) => !remove.includes(a.login)),
        ...add
          .filter((login) => !pr.assignees.some((a) => a.login === login))
          .map((login) => ({ login, avatar_url: githubAvatarUrl(login) })),
      ],
    }),
  });
}

export type ReviewerEdit = ListEdit & { addTeams?: RepoTeam[]; removeTeams?: string[] };

/** Asking someone who already reviewed asks them again. */
export async function setReviewers(
  owner: string,
  repo: string,
  pr: { number: number; nodeId: string },
  { add, remove, addTeams = [], removeTeams = [] }: ReviewerEdit,
) {
  const client = getGitHubClient();
  const target = { owner, repo, pull_number: pr.number };
  // By login over GraphQL: REST can't request a review from an app.
  if (add.length)
    await client.graphql(REQUEST_REVIEWS_BY_LOGIN_MUTATION, {
      pullRequestId: pr.nodeId,
      ...splitReviewRequestLogins(add),
    });
  if (addTeams.length)
    await client.request("POST /repos/{owner}/{repo}/pulls/{pull_number}/requested_reviewers", {
      ...target,
      team_reviewers: addTeams.map((team) => team.slug),
    });
  if (remove.length || removeTeams.length)
    await client.request("DELETE /repos/{owner}/{repo}/pulls/{pull_number}/requested_reviewers", {
      ...target,
      reviewers: remove,
      team_reviewers: removeTeams,
    });
}

export function useSetPrReviewers(
  owner: string,
  repo: string,
  number: number,
  pullRequestId: string,
) {
  return usePrEdit<ReviewerEdit>(owner, repo, number, {
    failed: "Couldn't change the reviewers",
    run: (vars) => setReviewers(owner, repo, { number, nodeId: pullRequestId }, vars),
    patch: (pr, { add, remove, addTeams = [], removeTeams = [] }) => ({
      ...pr,
      requested_reviewers: [
        ...pr.requested_reviewers.filter(
          (r) => !reviewerAliases(r.login).some((alias) => remove.includes(alias)),
        ),
        ...add
          .filter(
            (login) =>
              !pr.requested_reviewers.some((r) => reviewerAliases(r.login).includes(login)),
          )
          .map((login) => ({
            login: reviewerDisplayLogin(login),
            avatar_url: reviewerAvatarForLogin(login),
          })),
      ],
      requested_teams: [
        ...(pr.requested_teams ?? []).filter((team) => !removeTeams.includes(team.slug)),
        ...addTeams.filter((team) => !pr.requested_teams?.some((t) => t.slug === team.slug)),
      ],
    }),
  });
}

/** By name, never as a whole list: that would drop labels someone else just added. */
export async function setLabels(
  owner: string,
  repo: string,
  number: number,
  { add, remove }: ListEdit,
  client: Pick<ReturnType<typeof getGitHubClient>, "request"> = getGitHubClient(),
) {
  const target = { owner, repo, issue_number: number };
  if (add.length)
    await client.request("POST /repos/{owner}/{repo}/issues/{issue_number}/labels", {
      ...target,
      labels: add,
    });
  for (const name of remove) {
    try {
      await client.request("DELETE /repos/{owner}/{repo}/issues/{issue_number}/labels/{name}", {
        ...target,
        name,
      });
    } catch (error) {
      // Someone else removed it first.
      const message = (error as { response?: { data?: { message?: string } } }).response?.data
        ?.message;
      if (!/label does not exist/i.test(message ?? "")) throw error;
    }
  }
}

/** The labels after an edit, with colors from the repository's own list. */
export function editLabels(
  labels: PullRequest["labels"],
  { add, remove }: ListEdit,
  known: RepoLabel[] = [],
): PullRequest["labels"] {
  return [
    ...labels.filter((label) => !remove.includes(label.name)),
    ...add
      .filter((name) => !labels.some((label) => label.name === name))
      .map(
        (name, i) =>
          known.find((label) => label.name === name) ?? {
            id: Math.min(0, ...labels.map((label) => label.id)) - 1 - i,
            name,
            color: "cccccc",
            description: null,
          },
      ),
  ];
}

export function useSetPrLabels(owner: string, repo: string, number: number) {
  const queryClient = useQueryClient();
  return usePrEdit<ListEdit>(owner, repo, number, {
    failed: "Couldn't change the labels",
    run: (vars) => setLabels(owner, repo, number, vars),
    patch: (pr, vars) => ({
      ...pr,
      labels: editLabels(
        pr.labels,
        vars,
        queryClient.getQueryData<RepoLabel[]>(repoLabelsKey(owner, repo)),
      ),
    }),
  });
}

export function setMilestone(
  owner: string,
  repo: string,
  number: number,
  milestone: number | null,
) {
  return getGitHubClient().request("PATCH /repos/{owner}/{repo}/issues/{issue_number}", {
    owner,
    repo,
    issue_number: number,
    milestone,
  });
}

export function useSetPrMilestone(owner: string, repo: string, number: number) {
  return usePrEdit<{ milestone: RepoMilestone | null }>(owner, repo, number, {
    failed: "Couldn't change the milestone",
    run: ({ milestone }) => setMilestone(owner, repo, number, milestone?.number ?? null),
    patch: (pr, { milestone }) => ({ ...pr, milestone }),
  });
}
