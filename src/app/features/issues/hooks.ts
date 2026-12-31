import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  EMPTY_REACTIONS,
  IssueCommentSchema,
  IssueCommentsSchema,
  IssueDetailSchema,
  IssueListSchema,
  type RepoIssue,
  type RepoIssueComment,
} from "@/app/features/issues/schemas";
import { type RepoLabel, repoLabelsKey } from "@/app/features/pulls/pickers";
import {
  bumpReaction,
  type ReactionToggleVars,
  useViewerReactionToggle,
} from "@/app/features/reactions/viewerReactions";
import { useLiveInterval } from "@/app/lib/freshness";
import { githubAvatarUrl } from "@/app/lib/github/appActors";
import { getGitHubClient } from "@/app/lib/github/client";
import { describeError, errorStatus } from "@/app/lib/github/errors";
import { fetchAllPages } from "@/app/lib/github/paginate";
import { useAuthStore } from "@/app/stores/auth";
import { clearSentDraft, type SentDraft } from "@/app/stores/drafts";
import { closeAsDuplicate, issueGraph } from "./graph";
import { issueKeys } from "./keys";
import {
  addCreatedIssue,
  beginWrite,
  patchIssue,
  readIssue,
  refreshListsSoon,
  takeTurn,
} from "./writes";

export { issueKeys };

// ─── Queries ────────────────────────────────────────────────────────────────

export const repoIssuesQueryOptions = (owner: string, repo: string) =>
  queryOptions({
    queryKey: issueKeys.all(owner, repo),
    staleTime: 30_000,
    queryFn: async (): Promise<RepoIssue[]> => {
      const client = getGitHubClient();
      const res = await client.request("GET /repos/{owner}/{repo}/issues", {
        owner,
        repo,
        state: "all",
        per_page: 100,
        sort: "updated",
        direction: "desc",
      });
      return IssueListSchema.parse(res.data).filter((i) => !i.pull_request);
    },
  });

export function useRepoIssues(owner: string, repo: string) {
  const token = useAuthStore((s) => s.token);
  const live = useLiveInterval();
  return useQuery({
    ...repoIssuesQueryOptions(owner, repo),
    enabled: !!token && !!owner && !!repo,
    refetchInterval: () => live("changing"),
  });
}

export const issueDetailQueryOptions = (owner: string, repo: string, issueNumber: number) =>
  queryOptions({
    queryKey: issueKeys.detail(owner, repo, issueNumber),
    queryFn: async (): Promise<RepoIssue> => {
      const client = getGitHubClient();
      const res = await client.request("GET /repos/{owner}/{repo}/issues/{issue_number}", {
        owner,
        repo,
        issue_number: issueNumber,
      });
      return IssueDetailSchema.parse(res.data);
    },
  });

export function useRepoIssue(owner: string, repo: string, issueNumber: number | undefined) {
  const token = useAuthStore((s) => s.token);
  const live = useLiveInterval();
  return useQuery({
    // enabled guard ensures issueNumber is defined before the query runs
    ...issueDetailQueryOptions(owner, repo, issueNumber ?? 0),
    queryKey: issueKeys.detail(owner, repo, issueNumber),
    enabled: !!token && !!owner && !!repo && !!issueNumber,
    refetchInterval: () => live("changing"),
  });
}

export const issueCommentsQueryOptions = (owner: string, repo: string, issueNumber: number) =>
  queryOptions({
    queryKey: issueKeys.comments(owner, repo, issueNumber),
    queryFn: (): Promise<RepoIssueComment[]> =>
      fetchAllPages(
        (page) =>
          getGitHubClient().request("GET /repos/{owner}/{repo}/issues/{issue_number}/comments", {
            owner,
            repo,
            issue_number: issueNumber,
            per_page: 100,
            page,
          }),
        (data) => IssueCommentsSchema.parse(data),
      ),
  });

export function useRepoIssueComments(owner: string, repo: string, issueNumber: number | undefined) {
  const token = useAuthStore((s) => s.token);
  const live = useLiveInterval();
  return useQuery({
    // enabled guard ensures issueNumber is defined before the query runs
    ...issueCommentsQueryOptions(owner, repo, issueNumber ?? 0),
    queryKey: issueKeys.comments(owner, repo, issueNumber),
    enabled: !!token && !!owner && !!repo && !!issueNumber,
    refetchInterval: () => live("changing"),
  });
}

// ─── Mutations ──────────────────────────────────────────────────────────────
//
// Every write is optimistic: the change shows at once wherever the issue is
// cached (see writes.ts), a failure puts back what it changed and says why, and
// success takes GitHub's own answer. GET lags a write for a moment, so nothing
// here refetches an issue right after changing it. Changes to one issue are sent
// one after another, whichever hook or bulk action they come from.

const ISSUE = "/repos/{owner}/{repo}/issues/{issue_number}" as const;

type IssuePatch = {
  title?: string;
  body?: string;
  state?: "open" | "closed";
  state_reason?: "completed" | "not_planned" | "duplicate" | "reopened";
  milestone?: number | null;
  type?: string | null;
};

/**
 * One optimistic write to one issue. `apply` is the change, `send` the request.
 * `apply` may run again, on a version that has the change or one that doesn't.
 */
function useIssueWrite<Vars>(
  owner: string,
  repo: string,
  {
    numberOf,
    apply,
    send,
    failure,
  }: {
    numberOf: (vars: Vars) => number;
    apply: (issue: RepoIssue, vars: Vars) => RepoIssue;
    /** Resolves to GitHub's version of the issue, or nothing if it doesn't send one. */
    send: (vars: Vars) => Promise<RepoIssue | undefined>;
    failure: (vars: Vars) => string;
  },
) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (vars: Vars) => takeTurn(owner, repo, numberOf(vars))(() => send(vars)),
    onMutate: (vars) => {
      const number = numberOf(vars);
      // Write before cancelling: awaiting first would delay the change by a tick.
      const write = beginWrite(qc, owner, repo, number, (issue) => ({
        ...apply(issue, vars),
        updated_at: new Date().toISOString(),
      }));
      void qc.cancelQueries({ queryKey: issueKeys.detail(owner, repo, number) });
      void qc.cancelQueries({ queryKey: issueKeys.all(owner, repo), exact: true });
      return { write };
    },
    onError: (error, vars, ctx) => {
      ctx?.write.revert();
      toast.error(failure(vars), { description: describeError(error) });
    },
    onSuccess: (issue, vars, ctx) => {
      ctx.write.commit(issue);
      const number = numberOf(vars);
      void qc.invalidateQueries({ queryKey: issueKeys.timeline(owner, repo, number) });
      void qc.invalidateQueries({ queryKey: issueKeys.meta(owner, repo, number) });
      refreshListsSoon(qc, owner, repo);
    },
  });
}

async function patchRequest(owner: string, repo: string, number: number, patch: IssuePatch) {
  const res = await getGitHubClient().request(`PATCH ${ISSUE}`, {
    owner,
    repo,
    issue_number: number,
    ...patch,
  } as never);
  return IssueDetailSchema.parse((res as { data: unknown }).data);
}

export type NewIssue = {
  title: string;
  body: string;
  labels?: string[];
  assignees?: string[];
  milestone?: number | null;
  type?: string | null;
};

export function useCreateIssue(owner: string, repo: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ title, body, labels, assignees, milestone, type }: NewIssue) => {
      const res = await getGitHubClient().request("POST /repos/{owner}/{repo}/issues", {
        owner,
        repo,
        title,
        body,
        ...(labels?.length && { labels }),
        ...(assignees?.length && { assignees }),
        ...(milestone && { milestone }),
        ...(type && { type }),
      });
      return IssueDetailSchema.parse(res.data);
    },
    onSuccess: (created) => {
      addCreatedIssue(qc, owner, repo, created);
      refreshListsSoon(qc, owner, repo);
    },
    onError: (error) =>
      toast.error("Couldn't create the issue. Your text is still here.", {
        description: describeError(error),
      }),
  });
}

/** Put GitHub's version of a comment in place of its temporary row. */
export function placeCreatedComment(
  list: RepoIssueComment[],
  tempId: number,
  created: RepoIssueComment,
): RepoIssueComment[] {
  // A poll can replace the list while the request runs, with or without the new comment.
  if (list.some((c) => c.id === created.id)) return list.filter((c) => c.id !== tempId);
  if (list.some((c) => c.id === tempId)) return list.map((c) => (c.id === tempId ? created : c));
  return [...list, created];
}

export function useCreateIssueComment(
  owner: string,
  repo: string,
  me: { id: number; login: string; avatar_url: string } | undefined,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      issueNumber: n,
      body,
    }: {
      issueNumber: number;
      body: string;
      draft?: SentDraft;
    }) => {
      const res = await getGitHubClient().request(`POST ${ISSUE}/comments`, {
        owner,
        repo,
        issue_number: n,
        body,
      });
      return IssueCommentSchema.parse(res.data);
    },
    onMutate: async ({ issueNumber: n, body }) => {
      const key = issueKeys.comments(owner, repo, n);
      await queryClient.cancelQueries({ queryKey: key });
      const tempId = -Date.now();
      const nowIso = new Date().toISOString();
      const optimistic: RepoIssueComment = {
        id: tempId,
        body,
        created_at: nowIso,
        updated_at: nowIso,
        user: {
          login: me?.login ?? "you",
          avatar_url: me?.avatar_url ?? "",
          html_url: undefined,
        },
        reactions: EMPTY_REACTIONS,
      };
      // Comments that haven't loaded can't take a row: it would look like the only one.
      queryClient.setQueryData<RepoIssueComment[]>(key, (old) => old && [...old, optimistic]);
      return { tempId, key };
    },
    onError: (error, _vars, ctx) => {
      if (ctx)
        queryClient.setQueryData<RepoIssueComment[]>(ctx.key, (old) =>
          old?.filter((c) => c.id !== ctx.tempId),
        );
      toast.error("Couldn't post the comment. Your text is still here.", {
        description: describeError(error),
      });
    },
    onSuccess: (created, vars, ctx) => {
      clearSentDraft(vars.draft);
      // A poll that began before the comment existed would take it away again.
      void queryClient.cancelQueries({ queryKey: ctx.key });
      queryClient.setQueryData<RepoIssueComment[]>(
        ctx.key,
        (old) => old && placeCreatedComment(old, ctx.tempId, created),
      );
      patchIssue(queryClient, owner, repo, vars.issueNumber, (issue) => ({
        ...issue,
        comments: issue.comments + 1,
        updated_at: created.created_at,
      }));
      // Commenting subscribes you.
      void queryClient.invalidateQueries({
        queryKey: issueKeys.meta(owner, repo, vars.issueNumber),
      });
    },
    onSettled: (_data, _error, _vars, ctx) => {
      // Posting before the first load finished cancelled that load: start it again.
      if (ctx && queryClient.getQueryData(ctx.key) === undefined)
        void queryClient.invalidateQueries({ queryKey: ctx.key });
    },
  });
}

export type CloseReason = "completed" | "not_planned" | "duplicate";

export function useUpdateIssueState(owner: string, repo: string) {
  const qc = useQueryClient();
  return useIssueWrite<{
    issueNumber: number;
    nextState: "open" | "closed";
    reason?: CloseReason;
    /** For a duplicate: the issue this one repeats. */
    duplicateOf?: { id: string; number: number };
  }>(owner, repo, {
    numberOf: (vars) => vars.issueNumber,
    apply: (issue, { nextState, reason = "completed" }) => ({
      ...issue,
      state: nextState,
      state_reason: nextState === "open" ? "reopened" : reason,
      closed_at: nextState === "closed" ? new Date().toISOString() : null,
    }),
    send: async ({ issueNumber, nextState, reason = "completed", duplicateOf }) => {
      if (nextState === "closed" && reason === "duplicate" && duplicateOf) {
        const issue = readIssue(qc, owner, repo, issueNumber);
        if (!issue?.node_id) throw new Error("Reload the issue, then try again.");
        await closeAsDuplicate(owner, repo, issue.node_id, duplicateOf.id);
        return undefined;
      }
      return patchRequest(owner, repo, issueNumber, {
        state: nextState,
        state_reason: nextState === "open" ? "reopened" : reason,
      });
    },
    failure: ({ issueNumber, nextState }) =>
      `Couldn't ${nextState === "open" ? "reopen" : "close"} #${issueNumber}.`,
  });
}

/**
 * Toggle a reaction on the issue body. The viewer's reaction state lives in
 * the issue's viewer-reactions entry (one GraphQL request per issue, #61).
 */
export function useToggleIssueReaction(
  owner: string,
  repo: string,
  issueNumber: number | undefined,
  meId: number | undefined,
) {
  return useViewerReactionToggle(
    { kind: "issue", owner, repo, number: issueNumber, meId },
    {
      countsKey: issueKeys.detail(owner, repo, issueNumber),
      targetOf: (vars: ReactionToggleVars & { issueNumber: number }) => ({
        kind: "subject",
        number: vars.issueNumber,
      }),
      patchCounts: (issue: RepoIssue, vars, delta) => bumpReaction(issue, vars.content, delta),
    },
  );
}

export function useToggleCommentReaction(
  owner: string,
  repo: string,
  issueNumber: number | undefined,
  meId: number | undefined,
) {
  return useViewerReactionToggle(
    { kind: "issue", owner, repo, number: issueNumber, meId },
    {
      countsKey: issueKeys.comments(owner, repo, issueNumber),
      targetOf: (vars: ReactionToggleVars & { commentId: number }) => ({
        kind: "comment",
        id: vars.commentId,
      }),
      patchCounts: (list: RepoIssueComment[], vars, delta) =>
        list.map((c) => (c.id === vars.commentId ? bumpReaction(c, vars.content, delta) : c)),
    },
  );
}

// ─── Issue fields ──────────────────────────────────────────────────────────

/** Title, body, milestone or type. Send only what changed. */
export function useUpdateIssue(owner: string, repo: string) {
  return useIssueWrite<{
    issueNumber: number;
    title?: string;
    body?: string;
    milestone?: { id: number; number: number; title: string } | null;
    type?: { name: string; color?: string | null } | null;
  }>(owner, repo, {
    numberOf: (vars) => vars.issueNumber,
    apply: (issue, { issueNumber: _, ...change }) => ({ ...issue, ...change }),
    send: ({ issueNumber, title, body, milestone, type }) =>
      patchRequest(owner, repo, issueNumber, {
        ...(title !== undefined && { title }),
        ...(body !== undefined && { body }),
        ...(milestone !== undefined && { milestone: milestone?.number ?? null }),
        ...(type !== undefined && { type: type?.name ?? null }),
      }),
    failure: ({ issueNumber, title, milestone, type }) => {
      const what =
        title !== undefined
          ? "rename"
          : milestone !== undefined
            ? "change the milestone of"
            : type !== undefined
              ? "change the type of"
              : "save the description of";
      return `Couldn't ${what} #${issueNumber}.`;
    },
  });
}

export function useSetIssueAssignees(owner: string, repo: string, number: number) {
  return useIssueWrite<{ add: string[]; remove: string[] }>(owner, repo, {
    numberOf: () => number,
    apply: (issue, { add, remove }) => ({
      ...issue,
      assignees: [
        ...issue.assignees.filter((a) => !remove.includes(a.login)),
        ...add
          .filter((login) => !issue.assignees.some((a) => a.login === login))
          .map((login) => ({
            login,
            avatar_url: githubAvatarUrl(login),
            html_url: `https://github.com/${login}`,
          })),
      ],
    }),
    send: async ({ add, remove }) => {
      const client = getGitHubClient();
      let issue: RepoIssue | undefined;
      for (const [method, assignees] of [
        ["POST", add],
        ["DELETE", remove],
      ] as const) {
        if (!assignees.length) continue;
        const res = await client.request(`${method} ${ISSUE}/assignees`, {
          owner,
          repo,
          issue_number: number,
          assignees,
        } as never);
        issue = IssueDetailSchema.parse((res as { data: unknown }).data);
      }
      // GitHub drops logins it won't assign without saying so.
      const dropped = add.filter(
        (login) => !issue?.assignees.some((a) => a.login.toLowerCase() === login.toLowerCase()),
      );
      if (dropped.length)
        throw new Error(`${dropped.join(", ")} can't be assigned in this repository.`);
      return issue;
    },
    failure: () => `Couldn't change who #${number} is assigned to.`,
  });
}

/**
 * Add or remove labels one at a time, so a change never overwrites labels
 * someone else set since this page loaded.
 */
export function useSetIssueLabels(owner: string, repo: string, number: number) {
  const qc = useQueryClient();
  return useIssueWrite<{ add: string[]; remove: string[] }>(owner, repo, {
    numberOf: () => number,
    apply: (issue, { add, remove }) => {
      const known = qc.getQueryData<RepoLabel[]>(repoLabelsKey(owner, repo)) ?? [];
      return {
        ...issue,
        labels: [
          ...issue.labels.filter((l) => !remove.includes(l.name)),
          ...add
            .filter((name) => !issue.labels.some((l) => l.name === name))
            .map((name) => {
              const label = known.find((l) => l.name === name);
              return {
                id: label?.id ?? -1,
                name,
                color: label?.color ?? "d4d4d8",
                description: label?.description ?? null,
              };
            }),
        ],
      };
    },
    send: async ({ add, remove }) => {
      const client = getGitHubClient();
      const issue = { owner, repo, issue_number: number };
      if (add.length) await client.request(`POST ${ISSUE}/labels`, { ...issue, labels: add });
      for (const name of remove) {
        try {
          await client.request(`DELETE ${ISSUE}/labels/{name}`, { ...issue, name });
        } catch (error) {
          // Already gone is the outcome we wanted.
          if (errorStatus(error) !== 404) throw error;
        }
      }
      return undefined;
    },
    failure: () => `Couldn't change the labels of #${number}.`,
  });
}

// ─── Edit / delete comments ────────────────────────────────────────────────
//
// The comment card reports a failed save or delete itself, next to the text.

export function useUpdateIssueComment(owner: string, repo: string, issueNumber: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ commentId, body }: { commentId: number; body: string }) => {
      const res = await getGitHubClient().request(
        "PATCH /repos/{owner}/{repo}/issues/comments/{comment_id}",
        { owner, repo, comment_id: commentId, body },
      );
      return IssueCommentSchema.parse(res.data);
    },
    onMutate: async ({ commentId, body }) => {
      const key = issueKeys.comments(owner, repo, issueNumber);
      const before = queryClient
        .getQueryData<RepoIssueComment[]>(key)
        ?.find((c) => c.id === commentId);
      const nowIso = new Date().toISOString();
      queryClient.setQueryData<RepoIssueComment[]>(key, (old) =>
        old?.map((c) => (c.id === commentId ? { ...c, body, updated_at: nowIso } : c)),
      );
      await queryClient.cancelQueries({ queryKey: key });
      return { before, key };
    },
    onError: (_err, { commentId, body }, ctx) => {
      const before = ctx?.before;
      if (before)
        queryClient.setQueryData<RepoIssueComment[]>(ctx.key, (old) =>
          old?.map((c) =>
            c.id === commentId && c.body === body
              ? { ...c, body: before.body, updated_at: before.updated_at }
              : c,
          ),
        );
    },
    onSuccess: (updated, _vars, ctx) => {
      queryClient.setQueryData<RepoIssueComment[]>(ctx.key, (old) =>
        old?.map((c) => (c.id === updated.id ? updated : c)),
      );
    },
  });
}

export function useDeleteIssueComment(owner: string, repo: string, issueNumber: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ commentId }: { commentId: number }) => {
      await getGitHubClient().request("DELETE /repos/{owner}/{repo}/issues/comments/{comment_id}", {
        owner,
        repo,
        comment_id: commentId,
      });
      return commentId;
    },
    onSuccess: (commentId) => {
      queryClient.setQueryData<RepoIssueComment[]>(
        issueKeys.comments(owner, repo, issueNumber),
        (old) => old?.filter((c) => c.id !== commentId),
      );
      patchIssue(queryClient, owner, repo, issueNumber, (issue) => ({
        ...issue,
        comments: Math.max(0, issue.comments - 1),
      }));
    },
  });
}

/** Hide a comment with a reason, or show it again. */
export function useMinimizeComment(owner: string, repo: string, issueNumber: number) {
  const queryClient = useQueryClient();
  const key = issueKeys.comments(owner, repo, issueNumber);
  const write = (commentId: number, minimized: RepoIssueComment["minimized"]) =>
    queryClient.setQueryData<RepoIssueComment[]>(key, (old) =>
      old?.map((c) => (c.id === commentId ? { ...c, minimized } : c)),
    );
  return useMutation({
    mutationFn: ({ comment, reason }: { comment: RepoIssueComment; reason: HideReason | null }) => {
      if (!comment.node_id) throw new Error("Reload the issue, then try again.");
      return reason
        ? issueGraph(
            owner,
            repo,
            `mutation($id: ID!, $classifier: ReportedContentClassifiers!) {
              minimizeComment(input: { subjectId: $id, classifier: $classifier }) { clientMutationId }
            }`,
            { id: comment.node_id, classifier: reason },
          )
        : issueGraph(
            owner,
            repo,
            `mutation($id: ID!) { unminimizeComment(input: { subjectId: $id }) { clientMutationId } }`,
            { id: comment.node_id },
          );
    },
    onMutate: ({ comment, reason }) => {
      void queryClient.cancelQueries({ queryKey: key });
      write(comment.id, reason ? { reason: reason.toLowerCase() } : null);
    },
    onError: (error, { comment, reason }) => {
      write(comment.id, comment.minimized);
      toast.error(`Couldn't ${reason ? "hide" : "show"} the comment.`, {
        description: describeError(error),
      });
    },
  });
}

export type HideReason =
  | "SPAM"
  | "ABUSE"
  | "OFF_TOPIC"
  | "OUTDATED"
  | "DUPLICATE"
  | "RESOLVED"
  | "LOW_QUALITY";
