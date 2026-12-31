import { useQuery } from "@tanstack/react-query";
import { useLocation } from "@tanstack/react-router";
import { GitMerge, Lock } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef } from "react";
import { GithubMarkdown } from "@/app/components/GithubMarkdown";
import { LiveUpdates } from "@/app/components/LiveUpdates";
import { ErrorState } from "@/app/components/PageState";
import { CommentCardDisplay, CommentComposeCard } from "@/app/components/ui/CommentCard";
import { CommentSkeleton } from "@/app/components/ui/CommentSkeleton";
import { Skeleton, SkeletonGroup } from "@/app/components/ui/skeleton";
import { usePrExtras } from "@/app/features/pulls/actions";
import { HideMenuItem } from "@/app/features/pulls/components/CommentMenuItems";
import {
  type ConversationContext,
  ConversationThread,
} from "@/app/features/pulls/components/ConversationThread";
import { PrMergeBox } from "@/app/features/pulls/components/PrMergeBox";
import { PrCommitGroupRow, PrTimelineRow } from "@/app/features/pulls/components/PrTimelineRow";
import { REVIEW_STATE, ReviewCard } from "@/app/features/pulls/components/ReviewCard";
import {
  prFilesQueryOptions,
  toastFailure,
  useDeletePrComment,
  useFullPr,
  useMyPrCommentReactions,
  usePostPrComment,
  usePrComments,
  usePrCommits,
  usePrReviewComments,
  usePrReviews,
  usePrTimeline,
  useTogglePrCommentReaction,
  useUpdatePr,
  useUpdatePrComment,
} from "@/app/features/pulls/hooks";
import {
  type FeedItem,
  isReplyOnlyReview,
  mergeTimeline,
  threadsByReview,
} from "@/app/features/pulls/lib/mergeTimeline";
import { appendQuote } from "@/app/features/pulls/lib/quote";
import { type ReviewPage, ReviewPageProvider } from "@/app/features/pulls/review/context";
import { useThreadMeta } from "@/app/features/pulls/review/data";
import { groupThreads } from "@/app/features/pulls/review/threads";
import type { PullRequest, Review } from "@/app/features/pulls/schemas";
import { usePrAccess } from "@/app/features/pulls/usePrAccess";
import type { MentionUser } from "@/app/hooks/useMentionSearch";
import { cn } from "@/app/lib/cn";
import { draftKey, draftPage, sentDraft, useDraftsStore } from "@/app/stores/drafts";

export type PrConversationPageProps = {
  owner: string;
  repo: string;
  number: number;
};

export function PrConversationPage({ owner, repo, number }: PrConversationPageProps) {
  const prQuery = useFullPr(owner, repo, number);
  if (prQuery.data) {
    return (
      <Conversation
        key={`${owner}/${repo}/${number}`}
        owner={owner}
        repo={repo}
        number={number}
        pr={prQuery.data}
      />
    );
  }
  if (prQuery.isError) {
    return (
      <ErrorState
        title="Couldn't load this pull request"
        error={prQuery.error}
        onRetry={() => void prQuery.refetch()}
      />
    );
  }
  return <ConversationSkeleton />;
}

const NO_ITEMS: never[] = [];

function Conversation({ owner, repo, number, pr }: PrConversationPageProps & { pr: PullRequest }) {
  const commentsQuery = usePrComments(owner, repo, number);
  const reviewsQuery = usePrReviews(owner, repo, number);
  const reviewCommentsQuery = usePrReviewComments(owner, repo, number);
  const timelineQuery = usePrTimeline(owner, repo, number);
  const commitsQuery = usePrCommits(owner, repo, number);
  const extras = usePrExtras(owner, repo, number).data;
  const threadMeta = useThreadMeta(owner, repo, number).data;
  const access = usePrAccess(owner, repo, pr);
  const postComment = usePostPrComment(owner, repo, number, access.me);
  const updatePr = useUpdatePr(owner, repo, number);
  const composer = useRef<HTMLDivElement>(null);

  const comments = commentsQuery.data ?? NO_ITEMS;
  const reviews = reviewsQuery.data ?? NO_ITEMS;
  const reviewComments = reviewCommentsQuery.data ?? NO_ITEMS;
  const timeline = timelineQuery.data ?? NO_ITEMS;
  const commits = commitsQuery.data ?? NO_ITEMS;

  const threads = useMemo(
    () => groupThreads(reviewComments, threadMeta),
    [reviewComments, threadMeta],
  );
  const grouped = useMemo(
    () => threadsByReview([...threads.values()].flat(), reviews),
    [threads, reviews],
  );
  // Until the reviews are in, every thread looks like it lost its review.
  const looseThreads = reviewsQuery.isPending ? NO_ITEMS : grouped.loose;
  const feed = useMemo(
    () => mergeTimeline(timeline, comments, reviews, commits, looseThreads),
    [timeline, comments, reviews, commits, looseThreads],
  );

  const participants = useMemo((): MentionUser[] => {
    const seen = new Set<string>();
    const users: MentionUser[] = [];
    const add = (u: { login: string; avatar_url: string } | null | undefined) => {
      if (!u || seen.has(u.login)) return;
      seen.add(u.login);
      users.push({ kind: "@", id: u.login, login: u.login, avatar: u.avatar_url });
    };
    add(pr.user);
    for (const c of comments) add(c.user);
    for (const r of reviews) add(r.user);
    for (const c of reviewComments) add(c.user);
    return users;
  }, [pr, comments, reviews, reviewComments]);

  // Only a suggested change needs the files, to show what it replaces.
  const files = useQuery({
    ...prFilesQueryOptions(owner, repo, number),
    enabled: reviewComments.some((comment) => comment.body.includes("```suggestion")),
  }).data;
  const me = access.me;
  const page = useMemo(
    (): ReviewPage => ({
      owner,
      repo,
      number,
      pr,
      me,
      open: pr.state === "open",
      commenting: false,
      threads,
      sides: { LEFT: true, RIGHT: true },
      file: (path) => files?.find((file) => file.filename === path),
    }),
    [owner, repo, number, pr, me, threads, files],
  );

  const repoContext = useMemo(() => ({ owner, repo }), [owner, repo]);
  const saveBody = updatePr.mutate;
  const onTaskChange = useCallback(
    (body: string) =>
      saveBody({ body }, { onError: (error) => toastFailure("Couldn't save the task", error) }),
    [saveBody],
  );

  const sources = [
    { what: "comments", query: commentsQuery },
    { what: "reviews", query: reviewsQuery },
    { what: "review comments", query: reviewCommentsQuery },
    { what: "history", query: timelineQuery },
    { what: "commits", query: commitsQuery },
  ];
  const failed = sources.filter(({ query }) => query.isError && !query.data);
  const pending = sources.some(({ query }) => query.isPending);

  // "Review the merge status" links here from the header, on this page or another.
  const mergeBox = useRef<HTMLDivElement>(null);
  const mergeLink = useLocation({
    select: ({ hash, state }) => (hash === "merge" ? (state.__TSR_key ?? "merge") : null),
  });
  const followed = useRef<string | null>(null);
  useEffect(() => {
    if (pending || !mergeLink || followed.current === mergeLink) return;
    followed.current = mergeLink;
    mergeBox.current?.scrollIntoView({ block: "start" });
  }, [pending, mergeLink]);

  const commentDraftKey = draftKey(draftPage(owner, repo, number), "comment");
  // Someone without write access can't comment on a locked conversation.
  const lockedOut = !!pr.locked && !access.canModerate;
  const canComment = access.canWrite && !!me && !lockedOut;

  async function send(body: string) {
    try {
      return await postComment.mutateAsync({ body, draft: sentDraft(commentDraftKey, body) });
    } catch (error) {
      toastFailure("Couldn't post the comment", error);
      throw error;
    }
  }

  function quote(body: string) {
    const { drafts, setDraft } = useDraftsStore.getState();
    setDraft(commentDraftKey, appendQuote(drafts[commentDraftKey]?.body ?? "", body));
    composer.current?.scrollIntoView({ block: "center" });
    // After the text is in, so the caret lands below the quote.
    requestAnimationFrame(() => {
      const box = composer.current?.querySelector("textarea");
      box?.focus();
      box?.setSelectionRange(box.value.length, box.value.length);
    });
  }
  const onQuote = canComment ? quote : undefined;

  const context: ConversationContext = {
    owner,
    repo,
    number,
    access,
    author: pr.user?.login,
    participants,
    hidden: extras?.hidden,
  };

  return (
    <ReviewPageProvider value={page}>
      <LiveUpdates className="relative" ready={!pending}>
        {/* The line the markers sit on */}
        <div className="absolute top-0 bottom-0 left-[11px] w-0.5 bg-muted @max-sm/pane:hidden" />

        <div data-live-anchor className={ROW}>
          <Marker avatarUrl={pr.user?.avatar_url} />
          <div className="min-w-0 flex-1">
            <CommentCardDisplay
              login={pr.user?.login ?? "ghost"}
              avatarUrl={pr.user?.avatar_url}
              date={pr.created_at}
              isAuthor
              verb="opened this"
              canEdit={access.canEdit}
              rawBody={pr.body ?? ""}
              allowEmptyBody
              onSave={async (body) => {
                await updatePr.mutateAsync({ body });
              }}
              participants={participants}
              repoOwner={owner}
              repoName={repo}
              url={pr.html_url}
              onQuote={pr.body?.trim() ? onQuote && (() => onQuote(pr.body ?? "")) : undefined}
              isSaving={updatePr.isPending}
            >
              {pr.body?.trim() ? (
                <div className="readme-prose max-w-none text-body">
                  <GithubMarkdown
                    repoContext={repoContext}
                    onTaskChange={access.canEdit ? onTaskChange : undefined}
                  >
                    {pr.body}
                  </GithubMarkdown>
                </div>
              ) : (
                <p className="text-body text-muted-foreground">No description.</p>
              )}
            </CommentCardDisplay>
          </div>
        </div>

        <div className="flex flex-col">
          {feed.map((item, i) => (
            <FeedRow
              key={feedKey(item) ?? i}
              item={item}
              reviewThreads={
                item.kind === "review" ? grouped.byReview.get(item.review.id) : undefined
              }
              pr={pr}
              refChanges={extras?.refChanges}
              onQuote={onQuote}
              context={context}
            />
          ))}
        </div>
        {pending && <FeedSkeleton />}
        {failed.length > 0 && (
          <div className="relative bg-background pt-4">
            <ErrorState
              title={`Couldn't load the ${failed.map(({ what }) => what).join(", ")}`}
              error={failed[0]!.query.error}
              onRetry={() => {
                for (const { query } of failed) void query.refetch();
              }}
            />
          </div>
        )}

        <div ref={mergeBox} data-live-anchor className={cn(ROW, "scroll-mt-16 pt-4")}>
          <Marker icon={GitMerge} />
          <div className="min-w-0 flex-1">
            <PrMergeBox owner={owner} repo={repo} pr={pr} />
          </div>
        </div>

        <div ref={composer} data-live-anchor className={cn(ROW, "pt-4")}>
          {access.archived || lockedOut ? (
            <>
              <Marker icon={Lock} />
              <p className="flex min-h-8 flex-1 items-center text-ui text-muted-foreground">
                {access.archived
                  ? "This repository is archived, so nobody can comment."
                  : "This conversation is locked. Only people with write access can comment."}
              </p>
            </>
          ) : (
            me && (
              <>
                <Marker avatarUrl={me.avatar_url} />
                <div className="min-w-0 flex-1">
                  <CommentComposeCard
                    login={me.login}
                    avatarUrl={me.avatar_url}
                    owner={owner}
                    repo={repo}
                    onSubmit={(body) => (body && !postComment.isPending ? send(body) : false)}
                    isPending={postComment.isPending}
                    placeholder="Leave a comment"
                    submitLabel="Comment"
                    hideAvatar
                    participants={participants}
                    draftKey={commentDraftKey}
                  />
                </div>
              </>
            )
          )}
        </div>
      </LiveUpdates>
    </ReviewPageProvider>
  );
}

const ROW = "relative flex gap-4";

function feedKey(item: FeedItem): string | null {
  switch (item.kind) {
    case "commitGroup":
      return `cg-${item.at}`;
    case "comment":
      return `c-${item.id}`;
    case "review":
      return `r-${item.review.id}`;
    case "thread":
      return `t-${item.thread.root.id}`;
    default:
      return `e-${item.id ?? item.sha ?? `${item.event}-${item.at}`}`;
  }
}

function FeedRow({
  item,
  reviewThreads = NO_ITEMS,
  pr,
  refChanges,
  onQuote,
  context,
}: {
  item: FeedItem;
  reviewThreads?: Parameters<typeof ReviewCard>[0]["threads"];
  pr: PullRequest;
  refChanges: NonNullable<ReturnType<typeof usePrExtras>["data"]>["refChanges"] | undefined;
  onQuote?: (body: string) => void;
  context: ConversationContext;
}) {
  const { owner, repo } = context;
  const live = { "data-live-item": feedKey(item) ?? undefined, tabIndex: -1 };

  switch (item.kind) {
    case "commitGroup":
      return (
        <div {...live}>
          <PrCommitGroupRow item={item} owner={owner} repo={repo} />
        </div>
      );
    case "comment":
      return (
        <div {...live} className={cn(ROW, "pt-4")}>
          <Marker avatarUrl={item.user?.avatar_url} />
          <PrCommentCard item={item} onQuote={onQuote} {...context} />
        </div>
      );
    case "review":
      if (isReplyOnlyReview(item.review, reviewThreads.length)) return null;
      return (
        <div {...live} className={cn(ROW, "pt-4")}>
          <Marker review={item.review.state} />
          <div className="min-w-0 flex-1">
            <ReviewCard
              review={item.review}
              threads={reviewThreads}
              onQuote={onQuote}
              {...context}
            />
          </div>
        </div>
      );
    case "thread":
      return (
        <div {...live} className={cn(ROW, "pt-4")}>
          <Marker review="COMMENTED" />
          <div className="min-w-0 flex-1">
            <ConversationThread thread={item.thread} {...context} />
          </div>
        </div>
      );
    default:
      return (
        <div {...live} className="relative">
          <PrTimelineRow
            event={item}
            owner={owner}
            repo={repo}
            headRef={pr.head.ref}
            change={item.node_id ? refChanges?.get(item.node_id) : undefined}
          />
        </div>
      );
  }
}

function PrCommentCard({
  item,
  onQuote,
  owner,
  repo,
  number,
  access,
  author,
  participants,
}: {
  item: FeedItem & { kind: "comment" };
  onQuote?: (body: string) => void;
} & ConversationContext) {
  const myReactions = useMyPrCommentReactions(owner, repo, number, item.id);
  const toggleReaction = useTogglePrCommentReaction(owner, repo, number, access.me?.id);
  const updateComment = useUpdatePrComment(owner, repo, number);
  const deleteComment = useDeletePrComment(owner, repo, number);
  const repoContext = useMemo(() => ({ owner, repo }), [owner, repo]);

  const login = item.user?.login ?? "ghost";
  // Still on its way to GitHub: nothing to link to or edit yet.
  const saved = item.id > 0;
  const canEdit = saved && access.canWrite && (access.me?.login === login || access.canModerate);

  const save = updateComment.mutate;
  const onTaskChange = useCallback(
    (body: string) =>
      save(
        { commentId: item.id, body },
        { onError: (error) => toastFailure("Couldn't save the task", error) },
      ),
    [save, item.id],
  );

  return (
    <div id={`issuecomment-${item.id}`} className="min-w-0 flex-1 rounded-lg">
      <CommentCardDisplay
        login={login}
        avatarUrl={item.user?.avatar_url}
        date={item.at}
        isAuthor={login === author}
        reactions={item.reactions}
        myReactions={myReactions.data}
        onToggleReaction={(content, existingReactionId) =>
          toggleReaction.mutate({ commentId: item.id, content, existingReactionId })
        }
        canEdit={canEdit}
        rawBody={item.body}
        onSave={async (body) => {
          await updateComment.mutateAsync({ commentId: item.id, body });
        }}
        onDelete={async () => {
          await deleteComment.mutateAsync({ commentId: item.id });
        }}
        participants={participants}
        repoOwner={owner}
        repoName={repo}
        url={saved ? item.html_url : undefined}
        onQuote={onQuote && (() => onQuote(item.body))}
        menuItems={
          saved &&
          access.canModerate && (
            <HideMenuItem
              owner={owner}
              repo={repo}
              number={number}
              nodeId={item.node_id}
              hidden={!!item.minimized}
            />
          )
        }
        hiddenReason={item.minimized && (item.minimized.reason ?? "other")}
        isSaving={updateComment.isPending || deleteComment.isPending}
      >
        <div className="readme-prose max-w-none text-body">
          <GithubMarkdown
            repoContext={repoContext}
            onTaskChange={canEdit ? onTaskChange : undefined}
          >
            {item.body}
          </GithubMarkdown>
        </div>
      </CommentCardDisplay>
    </div>
  );
}

/** What sits on the timeline next to a row. Narrow panes drop it: the cards need the width. */
function Marker({
  avatarUrl,
  review,
  icon,
}: {
  avatarUrl?: string;
  review?: Review["state"];
  icon?: typeof GitMerge;
}) {
  const Icon = review ? REVIEW_STATE[review].icon : icon;
  return (
    <div className="relative shrink-0 pt-1 @max-sm/pane:hidden">
      {Icon ? (
        <div className="flex size-6 items-center justify-center rounded-full bg-muted ring-2 ring-background">
          <Icon
            className={cn("size-3", review ? REVIEW_STATE[review].tone : "text-muted-foreground")}
            strokeWidth={2.5}
            aria-hidden
          />
        </div>
      ) : avatarUrl ? (
        <img
          src={avatarUrl}
          alt=""
          className="size-6 rounded-full bg-background ring-2 ring-background"
        />
      ) : (
        <div className="size-6 rounded-full bg-muted ring-2 ring-background" />
      )}
    </div>
  );
}

// ─── Skeletons ─────────────────────────────────────────────────────────────

function ConversationSkeleton() {
  return (
    <div className="flex flex-col gap-4">
      <CommentSkeleton label="Loading pull request description" />
      <CommentSkeleton label="Loading conversation" />
    </div>
  );
}

function FeedSkeleton() {
  return (
    <SkeletonGroup
      label="Loading conversation"
      className="skeleton-fade flex flex-col gap-3 pt-4 pl-10 @max-sm/pane:pl-0"
    >
      {[60, 45].map((w) => (
        <div key={w} className="flex items-center gap-2">
          <Skeleton className="size-3.5 rounded-full" />
          <Skeleton className="h-3" style={{ width: `${w}%` }} />
        </div>
      ))}
    </SkeletonGroup>
  );
}
