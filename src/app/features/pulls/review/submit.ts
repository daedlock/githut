import { useMutation, useQueryClient } from "@tanstack/react-query";
import { pullsKeys, type ReviewEvent } from "@/app/features/pulls/hooks";
import { finishReview, type PendingComment } from "@/app/features/pulls/stores/review";
import { evictETagsForRepo, getGitHubClient } from "@/app/lib/github/client";
import { describeError, errorStatus } from "@/app/lib/github/errors";
import type { StorageOwner } from "@/app/stores/accountStorage";
import { reviewPayload } from "./pending";

export type SubmitReviewVars = {
  event: ReviewEvent;
  body: string;
  pending: PendingComment[];
  /** Node id of the pull request, for the GraphQL path. */
  pullRequestId: string;
  /** The head the comments were placed against. */
  commitId: string;
  /** Who submitted: what was posted is cleared from their drafts on success. */
  owner: StorageOwner;
};

type Client = Pick<ReturnType<typeof getGitHubClient>, "request" | "graphql">;

/**
 * Submit a review with every pending comment, or fail with none posted.
 *
 * REST does it in one request but has no file-level comments. With one of
 * those, the review is built as a draft on GitHub and then submitted; if a
 * step fails, the draft is discarded, so the comments only exist here again.
 */
export async function submitReview(
  client: Client,
  target: { owner: string; repo: string; number: number },
  vars: Omit<SubmitReviewVars, "owner">,
): Promise<void> {
  const { lines, files } = reviewPayload(vars.pending);
  const body = vars.body.trim();
  if (files.length === 0) {
    await client.request("POST /repos/{owner}/{repo}/pulls/{pull_number}/reviews", {
      owner: target.owner,
      repo: target.repo,
      pull_number: target.number,
      commit_id: vars.commitId,
      event: vars.event,
      body: body || undefined,
      comments: lines.length ? lines : undefined,
    });
    return;
  }

  const created = await client.graphql<{
    addPullRequestReview: { pullRequestReview: { id: string } };
  }>(
    `mutation($input: AddPullRequestReviewInput!) {
      addPullRequestReview(input: $input) { pullRequestReview { id } }
    }`,
    {
      input: {
        pullRequestId: vars.pullRequestId,
        commitOID: vars.commitId,
        threads: lines.map((l) => ({
          path: l.path,
          body: l.body,
          line: l.line,
          side: l.side,
          startLine: l.start_line,
          startSide: l.start_side,
        })),
      },
    },
  );
  const reviewId = created.addPullRequestReview.pullRequestReview.id;
  try {
    for (const f of files) {
      await client.graphql(
        `mutation($input: AddPullRequestReviewThreadInput!) {
          addPullRequestReviewThread(input: $input) { thread { id } }
        }`,
        {
          input: {
            pullRequestReviewId: reviewId,
            path: f.path,
            body: f.body,
            subjectType: "FILE",
          },
        },
      );
    }
    await client.graphql(
      `mutation($input: SubmitPullRequestReviewInput!) {
        submitPullRequestReview(input: $input) { pullRequestReview { id } }
      }`,
      { input: { pullRequestReviewId: reviewId, event: vars.event, body: body || undefined } },
    );
  } catch (error) {
    // Best effort: the first failure is the one worth reporting.
    await client
      .graphql(
        `mutation($input: DeletePullRequestReviewInput!) {
          deletePullRequestReview(input: $input) { clientMutationId }
        }`,
        { input: { pullRequestReviewId: reviewId } },
      )
      .catch(() => {});
    throw error;
  }
}

/** Why a review was refused. Nothing was posted in any of these cases. */
export function describeSubmitError(error: unknown): string {
  const text = describeError(error);
  if (/one pending review/i.test(text))
    return "You have an unfinished review on GitHub. Submit or discard it there, then try again.";
  if (errorStatus(error) === 422 && /line|position|diff|path/i.test(text))
    return `GitHub couldn't place one of the comments (${text}). Reload the page to get the latest diff.`;
  return text;
}

export function useSubmitReview(owner: string, repo: string, number: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ owner: _submitter, ...vars }: SubmitReviewVars) =>
      submitReview(getGitHubClient(), { owner, repo, number }, vars),
    // Hook-level, so what was posted is cleared even if the tab closed (or
    // the window switched accounts) while the request was in flight.
    onSuccess: async (_data, vars) => {
      finishReview(vars.owner, owner, repo, number, vars);
      evictETagsForRepo(owner, repo);
      await Promise.all(
        [
          pullsKeys.reviews(owner, repo, number),
          pullsKeys.mergeStatus(owner, repo, number),
          pullsKeys.timeline(owner, repo, number),
          pullsKeys.detail(owner, repo, number),
          pullsKeys.reviewComments(owner, repo, number),
          pullsKeys.threadResolution(owner, repo, number),
          pullsKeys.lists(owner, repo),
        ].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
      );
    },
  });
}
