import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { CircleDot } from "lucide-react";
import { memo, useCallback, useEffect, useMemo, useRef } from "react";
import { GithubMarkdown } from "@/app/components/GithubMarkdown";
import { LiveUpdates } from "@/app/components/LiveUpdates";
import { EmptyState, ErrorState } from "@/app/components/PageState";
import { Button } from "@/app/components/ui/button";
import { CommentCardDisplay } from "@/app/components/ui/CommentCard";
import { CommentSkeleton } from "@/app/components/ui/CommentSkeleton";
import { Container } from "@/app/components/ui/Container";
import { MetadataSkeleton } from "@/app/components/ui/MetadataSkeleton";
import { Skeleton, SkeletonGroup } from "@/app/components/ui/skeleton";
import {
  Association,
  CommentCardWithReactions,
} from "@/app/features/issues/components/IssueComment";
import {
  IssueComposer,
  type IssueComposerHandle,
} from "@/app/features/issues/components/IssueComposer";
import { IssueEventRow } from "@/app/features/issues/components/IssueEventRow";
import { BackToIssues, IssueHeader } from "@/app/features/issues/components/IssueHeader";
import { IssueProperties } from "@/app/features/issues/components/IssueProperties";
import { SubIssueList } from "@/app/features/issues/components/SubIssueList";
import {
  useRepoIssue,
  useRepoIssueComments,
  useToggleCommentReaction,
  useToggleIssueReaction,
  useUpdateIssue,
} from "@/app/features/issues/hooks";
import { issueKeys } from "@/app/features/issues/keys";
import { useIssueMeta } from "@/app/features/issues/meta";
import {
  EMPTY_MY_REACTIONS,
  type MyReactionsMap,
  type ReactionContent,
  type RepoIssue,
  type RepoIssueComment,
} from "@/app/features/issues/schemas";
import { buildFeed, useIssueTimeline } from "@/app/features/issues/timeline";
import { useIssueViewerReactions } from "@/app/features/reactions/viewerReactions";
import { useMe } from "@/app/hooks/useMe";
import type { MentionUser } from "@/app/hooks/useMentionSearch";
import { useRepo } from "@/app/hooks/useRepo";
import { cn } from "@/app/lib/cn";
import { useCanMutate } from "@/app/lib/connectivity";
import { describeError, errorStatus } from "@/app/lib/github/errors";

type Props = { owner: string; repo: string; number: number };

const NO_COMMENTS: RepoIssueComment[] = [];

/** One issue: what was said, what happened, and its properties. */
export function IssuePage({ owner, repo, number }: Props) {
  const navigate = useNavigate();
  const isNumber = Number.isSafeInteger(number) && number > 0;
  const issue = useRepoIssue(owner, repo, isNumber ? number : undefined);
  const isPull = !!issue.data?.pull_request;

  // GitHub numbers both together and its issue API answers for either.
  useEffect(() => {
    if (isPull)
      void navigate({
        to: "/$owner/$repo/pull/$number",
        params: { owner, repo, number },
        replace: true,
      });
  }, [isPull, navigate, owner, repo, number]);

  if (!isNumber || (issue.isError && !issue.data))
    return (
      <Container className="py-5 @3xl/pane:py-6">
        <BackToIssues owner={owner} repo={repo} />
        {!isNumber || [404, 410].includes(errorStatus(issue.error) ?? 0) ? (
          <EmptyState
            icon={CircleDot}
            title="Issue not found"
            description={
              isNumber
                ? `#${number} was deleted or moved, or you don't have access to it.`
                : "This address doesn't contain an issue number."
            }
          />
        ) : (
          <ErrorState
            title="Couldn't load this issue"
            error={issue.error}
            onRetry={() => void issue.refetch()}
          />
        )}
      </Container>
    );
  if (!issue.data || isPull) return <IssuePageSkeleton />;
  return <Issue owner={owner} repo={repo} issue={issue.data} />;
}

function Issue({ owner, repo, issue }: { owner: string; repo: string; issue: RepoIssue }) {
  const { number } = issue;
  const qc = useQueryClient();
  const { data: me } = useMe();
  const { data: repository } = useRepo(owner, repo);
  const { canMutate } = useCanMutate();
  const commentsQuery = useRepoIssueComments(owner, repo, number);
  const metaQuery = useIssueMeta(owner, repo, number);
  const timeline = useIssueTimeline(owner, repo, number, true);
  const viewerReactions = useIssueViewerReactions(owner, repo, number).data;
  const {
    mutate: updateIssue,
    mutateAsync: updateIssueAsync,
    isPending,
  } = useUpdateIssue(owner, repo);
  const { mutate: toggleIssueReaction } = useToggleIssueReaction(owner, repo, number, me?.id);
  const { mutate: toggleComment } = useToggleCommentReaction(owner, repo, number, me?.id);
  const composer = useRef<IssueComposerHandle>(null);

  const meta = metaQuery.data;
  const comments = commentsQuery.data ?? NO_COMMENTS;
  const permissions = repository?.permissions;
  const canPush = !!permissions?.push;
  const isMine = !!me && me.login === issue.user.login;
  const canTriage = canPush || !!permissions?.triage;
  const canEdit = meta?.can.update ?? (isMine || canTriage);
  const locked = meta?.locked ?? issue.locked;

  // The issue is polled cheaply; what surrounds it only when the issue moved.
  const seenUpdate = useRef(issue.updated_at);
  useEffect(() => {
    if (seenUpdate.current === issue.updated_at) return;
    seenUpdate.current = issue.updated_at;
    void qc.invalidateQueries({ queryKey: issueKeys.timeline(owner, repo, number) });
    void qc.invalidateQueries({ queryKey: issueKeys.meta(owner, repo, number) });
  }, [issue.updated_at, qc, owner, repo, number]);

  const participants = useMemo(() => {
    const users = new Map<string, MentionUser>();
    for (const { login, avatar_url } of [issue.user, ...comments.map((c) => c.user)])
      if (!users.has(login)) users.set(login, { kind: "@", id: login, login, avatar: avatar_url });
    return [...users.values()];
  }, [issue.user, comments]);

  const onToggleCommentReaction = useCallback(
    (commentId: number, content: ReactionContent, existingReactionId?: number) =>
      toggleComment({ commentId, content, existingReactionId }),
    [toggleComment],
  );
  const onQuote = useCallback((body: string) => composer.current?.quote(body), []);
  const onTaskChange = useCallback(
    (body: string) => updateIssue({ issueNumber: number, body }),
    [updateIssue, number],
  );

  const events = timeline.data;
  const feed = useMemo(() => buildFeed(comments, events ?? []), [comments, events]);
  // Both at once: events arriving later would push the comments around.
  const isFeedLoading = commentsQuery.isPending || timeline.isPending;

  const subscribedBecause = isMine
    ? "You opened this issue"
    : issue.assignees.some((a) => a.login === me?.login)
      ? "You're assigned"
      : comments.some((c) => c.user.login === me?.login)
        ? "You commented"
        : "Subscribed";

  return (
    <>
      <IssueHeader
        owner={owner}
        repo={repo}
        issue={issue}
        meta={meta}
        canEdit={canEdit}
        canPush={canPush}
      />
      <Container className="pt-2 pb-8">
        <div className="flex flex-col gap-6 @4xl/pane:flex-row @4xl/pane:gap-8">
          <LiveUpdates
            key={`${owner}/${repo}/${number}`}
            ready={!isFeedLoading}
            className="flex min-w-0 flex-1 flex-col gap-4"
          >
            <div data-live-anchor className="flex flex-col gap-4">
              <CommentCardDisplay
                login={issue.user.login}
                avatarUrl={issue.user.avatar_url}
                date={issue.created_at}
                verb="opened"
                isAuthor
                actions={<Association value={issue.author_association} />}
                reactions={issue.reactions}
                myReactions={viewerReactions?.subject ?? EMPTY_MY_REACTIONS}
                onToggleReaction={(content, existingReactionId) =>
                  toggleIssueReaction({ issueNumber: number, content, existingReactionId })
                }
                canEdit={canEdit}
                rawBody={issue.body ?? ""}
                onSave={async (body) => {
                  await updateIssueAsync({ issueNumber: number, body });
                }}
                allowEmptyBody
                reportsSaveErrors
                participants={participants}
                repoOwner={owner}
                repoName={repo}
                isSaving={isPending}
                url={issue.html_url}
                onQuote={issue.body?.trim() ? () => onQuote(issue.body ?? "") : undefined}
              >
                {issue.body?.trim() ? (
                  <div className="readme-prose max-w-none text-body">
                    <GithubMarkdown
                      repoContext={{ owner, repo }}
                      onTaskChange={canEdit && canMutate ? onTaskChange : undefined}
                    >
                      {issue.body}
                    </GithubMarkdown>
                  </div>
                ) : (
                  <p className="text-body text-(--color-fg-faint)">No description provided.</p>
                )}
              </CommentCardDisplay>
              {!!meta?.subIssuesTotal && (
                <SubIssueList
                  owner={owner}
                  repo={repo}
                  number={number}
                  meta={meta}
                  canEdit={canTriage}
                />
              )}
            </div>

            {isFeedLoading ? (
              <CommentSkeleton label="Loading comments" />
            ) : (
              <>
                {commentsQuery.isError && !commentsQuery.data && (
                  <ErrorState
                    title="Couldn't load the comments"
                    error={commentsQuery.error}
                    onRetry={() => void commentsQuery.refetch()}
                  />
                )}
                {timeline.isError && !events && (
                  <div
                    role="alert"
                    className="flex flex-wrap items-center gap-2 px-4 text-ui text-muted-foreground"
                  >
                    Couldn't load the issue's history. {describeError(timeline.error)}
                    <Button size="xs" variant="secondary" onClick={() => void timeline.refetch()}>
                      Try again
                    </Button>
                  </div>
                )}
                <Feed
                  owner={owner}
                  repo={repo}
                  number={number}
                  feed={feed}
                  meLogin={me?.login}
                  authorLogin={issue.user.login}
                  canModerate={canPush}
                  participants={participants}
                  myReactions={viewerReactions?.comments}
                  onToggleReaction={onToggleCommentReaction}
                  onQuote={onQuote}
                />
              </>
            )}

            <div data-live-anchor>
              <IssueComposer
                ref={composer}
                owner={owner}
                repo={repo}
                issue={issue}
                me={me}
                participants={participants}
                canClose={meta?.can.close ?? (isMine || canTriage)}
                canReopen={meta?.can.reopen ?? (isMine || canTriage)}
                readOnlyReason={
                  repository?.archived
                    ? "This repository is archived, so its issues are read-only."
                    : locked && repository && !canPush
                      ? "This conversation is locked. Only collaborators can comment."
                      : undefined
                }
              />
            </div>
          </LiveUpdates>

          <aside aria-label="Issue properties" className="w-full shrink-0 @4xl/pane:w-72">
            <div className="@4xl/pane:sticky @4xl/pane:top-4">
              <IssueProperties
                owner={owner}
                repo={repo}
                issue={issue}
                meta={meta}
                metaError={metaQuery.error}
                onRetryMeta={() => void metaQuery.refetch()}
                canEdit={canTriage}
                subscribedBecause={subscribedBecause}
              />
            </div>
          </aside>
        </div>
      </Container>
    </>
  );
}

const Feed = memo(function Feed({
  owner,
  repo,
  number,
  feed,
  meLogin,
  authorLogin,
  canModerate,
  participants,
  myReactions,
  onToggleReaction,
  onQuote,
}: {
  owner: string;
  repo: string;
  number: number;
  feed: ReturnType<typeof buildFeed<RepoIssueComment>>;
  meLogin: string | undefined;
  authorLogin: string;
  canModerate: boolean;
  participants: MentionUser[];
  myReactions: ReadonlyMap<number, MyReactionsMap> | undefined;
  onToggleReaction: (id: number, content: ReactionContent, existing?: number) => void;
  onQuote: (body: string) => void;
}) {
  if (!feed.length) return null;
  return (
    <div className="relative -my-2 flex flex-col gap-2 py-2">
      {/* Runs behind the cards and joins the events between them. */}
      <div aria-hidden className="absolute inset-y-0 left-[27px] w-px bg-border" />
      {feed.map((item, i) => {
        if (item.kind === "events")
          return <IssueEventRow key={item.id} row={item} owner={owner} repo={repo} />;
        const { comment } = item;
        return (
          <div
            // The same comment before and after GitHub gives it its id is still a new row.
            key={comment.id}
            id={`issuecomment-${comment.id}`}
            data-live-item={`c-${comment.id}`}
            tabIndex={-1}
            className={cn(
              "relative rounded-lg bg-background outline-none",
              i > 0 && "mt-2",
              i < feed.length - 1 && "mb-2",
            )}
          >
            <CommentCardWithReactions
              owner={owner}
              repo={repo}
              meLogin={meLogin}
              issueNumber={number}
              comment={comment}
              myReactions={myReactions?.get(comment.id) ?? EMPTY_MY_REACTIONS}
              onToggleReaction={onToggleReaction}
              participants={participants}
              authorLogin={authorLogin}
              canModerate={canModerate}
              onQuote={onQuote}
            />
          </div>
        );
      })}
    </div>
  );
});

function IssuePageSkeleton() {
  return (
    <>
      <Container className="pt-5 pb-4 @3xl/pane:pt-6">
        <SkeletonGroup label="Loading issue" className="flex flex-col gap-3">
          <Skeleton className="h-4 w-28" />
          <Skeleton className="h-7 w-3/4" />
          <div className="flex items-center gap-2">
            <Skeleton className="h-5 w-16 rounded-full" />
            <Skeleton className="h-4 w-60" />
          </div>
        </SkeletonGroup>
      </Container>
      <Container className="pt-2 pb-8">
        <div className="flex flex-col gap-6 @4xl/pane:flex-row @4xl/pane:gap-8">
          <div className="flex min-w-0 flex-1 flex-col gap-4">
            <CommentSkeleton label="Loading issue description" />
            <CommentSkeleton label="Loading comments" />
          </div>
          <div className="w-full shrink-0 @4xl/pane:w-72">
            <MetadataSkeleton />
          </div>
        </div>
      </Container>
    </>
  );
}
