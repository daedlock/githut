import { Check, ChevronRight, Reply, RotateCcw } from "lucide-react";
import { useCallback, useMemo, useState } from "react";
import { toast } from "sonner";
import { parseUnifiedDiff } from "@/app/components/code/parseDiff";
import { GithubMarkdown } from "@/app/components/GithubMarkdown";
import { Badge } from "@/app/components/ui/badge";
import { Button } from "@/app/components/ui/button";
import { CommentCardDisplay } from "@/app/components/ui/CommentCard";
import { CommentComposeCard } from "@/app/components/ui/CommentComposeCard";
import { EMPTY_MY_REACTIONS, type ReactionContent } from "@/app/features/issues/schemas";
import { usePrExtras } from "@/app/features/pulls/actions";
import {
  useDeleteReviewComment,
  useMyReviewCommentReactions,
  useReplyToReviewComment,
  useResolveThread,
  useThreadResolution,
  useToggleReviewCommentReaction,
  useUpdateReviewComment,
} from "@/app/features/pulls/hooks";
import { SuggestionBlock } from "@/app/features/pulls/review/SuggestionBlock";
import { describeLines, type ReviewThread } from "@/app/features/pulls/review/threads";
import type { ReviewComment } from "@/app/features/pulls/schemas";
import { useMe } from "@/app/hooks/useMe";
import type { MentionUser } from "@/app/hooks/useMentionSearch";
import { cn } from "@/app/lib/cn";
import { useCanMutate } from "@/app/lib/connectivity";
import { describeError } from "@/app/lib/github/errors";
import { draftKey, draftPage, hasDraft, sentDraft, useDraftsStore } from "@/app/stores/drafts";

export type InlineThreadProps = {
  owner: string;
  repo: string;
  number: number;
  thread: ReviewThread;
  /** Shown at the top of the file, so say which lines it is about. */
  detached?: boolean;
};

export function InlineThread({ owner, repo, number, thread, detached = false }: InlineThreadProps) {
  const { root, replies, meta } = thread;
  const replyDraftKey = draftKey(draftPage(owner, repo, number), `reply:${root.id}`);
  const [replyOpen, setReplyOpen] = useState(() => hasDraft(replyDraftKey));
  const [expanded, setExpanded] = useState(false);
  const meQuery = useMe();
  const meId = meQuery.data?.id;
  const meLogin = meQuery.data?.login;

  const replyMutation = useReplyToReviewComment(owner, repo, number, meQuery.data);
  const toggleReaction = useToggleReviewCommentReaction(owner, repo, number, meId);
  const resolutionQuery = useThreadResolution(owner, repo, number);
  const resolveMutation = useResolveThread(owner, repo, number);
  const { canMutate, reason } = useCanMutate();

  const threadInfo = resolutionQuery.data?.get(root.id);
  const isResolved = threadInfo?.isResolved ?? false;
  const threadNodeId = threadInfo?.threadNodeId;
  const canReply = meta?.canReply ?? true;

  const allComments = useMemo(() => [root, ...replies], [root, replies]);

  // Seed @ autocomplete with thread participants
  const participants = useMemo((): MentionUser[] => {
    const seen = new Set<string>();
    const list: MentionUser[] = [];
    for (const c of allComments) {
      if (!c.user || seen.has(c.user.login)) continue;
      seen.add(c.user.login);
      list.push({
        kind: "@",
        id: c.user.login,
        login: c.user.login,
        avatar: c.user.avatar_url,
      });
    }
    return list;
  }, [allComments]);

  function handleReply(body: string) {
    if (!body || replyMutation.isPending || !canMutate) return false;
    // Optimistic insertion happens in onMutate, so close the box at once.
    // The draft is cleared only when the reply succeeds; a failure reopens
    // the box with the text still in it.
    const sending = replyMutation.mutateAsync({
      inReplyToId: root.id,
      body,
      draft: sentDraft(replyDraftKey, body),
    });
    setReplyOpen(false);
    sending.catch((error) => {
      setReplyOpen(true);
      toast.error("Couldn't post the reply", { description: describeError(error) });
    });
    return sending;
  }

  function handleResolveToggle() {
    if (!threadNodeId || resolveMutation.isPending || !canMutate) return;
    resolveMutation.mutate({ threadNodeId, resolve: !isResolved });
  }

  const setDraft = useDraftsStore((s) => s.setDraft);
  function handleQuote(comment: ReviewComment) {
    const quoted = comment.body
      .split("\n")
      .map((line) => `> ${line}`)
      .join("\n");
    const before = useDraftsStore.getState().drafts[replyDraftKey]?.body.trimEnd();
    setDraft(replyDraftKey, `${before ? `${before}\n\n` : ""}${quoted}\n\n`);
    setReplyOpen(true);
  }

  const resolver = isResolved ? meta?.resolvedBy : null;
  const { anchor } = thread;
  const place = !detached
    ? anchor.kind === "line" && anchor.startLine != null
      ? `On ${describeLines(anchor)}`
      : null
    : anchor.kind === "file"
      ? "On the whole file"
      : anchor.kind === "outdated"
        ? `Was on ${describeLines(anchor)}`
        : `On ${describeLines(anchor)}`;

  // ── Resolved (collapsed) summary ────────────────────────────────────────
  if (isResolved && !expanded) {
    return (
      <div
        data-review-thread={root.id}
        tabIndex={-1}
        className="diff-line-comment diff-thread py-2 pr-4 pl-4 outline-none focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-inset"
      >
        <button
          type="button"
          onClick={() => setExpanded(true)}
          aria-expanded={false}
          className="flex w-full min-w-0 items-center gap-1.5 text-left text-caption text-muted-foreground transition-colors hover:text-foreground"
        >
          <ChevronRight className="size-3.5 shrink-0" />
          <Check className="size-3 shrink-0 text-[var(--color-success)]" />
          <span className="shrink-0">
            {resolver ? (
              <>
                Resolved by <span className="font-medium">{resolver}</span>
              </>
            ) : (
              "Resolved"
            )}
          </span>
          {anchor.kind === "outdated" && <span className="shrink-0">· Outdated</span>}
          <span className="min-w-0 truncate opacity-70">{root.body.split("\n", 1)[0]}</span>
        </button>
      </div>
    );
  }

  return (
    <div
      data-review-thread={root.id}
      tabIndex={-1}
      className="diff-line-comment diff-thread py-3 pr-4 pl-4 outline-none focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-inset"
    >
      <div className="max-w-2xl">
        {(isResolved || anchor.kind === "outdated" || place) && (
          <div className="mb-2 flex flex-wrap items-center gap-1.5 text-caption text-muted-foreground">
            {isResolved && (
              <Badge variant="secondary">
                <Check data-icon="inline-start" className="text-[var(--color-success)]" />
                Resolved
              </Badge>
            )}
            {anchor.kind === "outdated" && <Badge variant="outline">Outdated</Badge>}
            {place && <span>{place}</span>}
          </div>
        )}
        {detached && anchor.kind !== "file" && root.diff_hunk && (
          <HunkExcerpt
            hunk={root.diff_hunk}
            count={anchor.startLine == null ? 4 : anchor.line - anchor.startLine + 1}
          />
        )}

        <div className="flex flex-col gap-3">
          {allComments.map((c) => (
            <ThreadComment
              key={c.id}
              owner={owner}
              repo={repo}
              number={number}
              comment={c}
              meLogin={meLogin}
              participants={participants}
              thread={thread}
              resolved={isResolved}
              onQuote={canReply ? handleQuote : undefined}
              onToggleReaction={(content, existingId) =>
                toggleReaction.mutate({
                  commentId: c.id,
                  content,
                  existingReactionId: existingId,
                })
              }
            />
          ))}
        </div>

        {/* Reply / actions */}
        {replyOpen ? (
          <div className="mt-3">
            <CommentComposeCard
              login={meQuery.data?.login ?? "ghost"}
              avatarUrl={meQuery.data?.avatar_url}
              owner={owner}
              repo={repo}
              onSubmit={handleReply}
              onCancel={() => setReplyOpen(false)}
              draftKey={replyDraftKey}
              isPending={replyMutation.isPending}
              placeholder="Reply to this thread…"
              submitLabel="Reply"
              participants={participants}
              rows={3}
              autoFocus
            />
          </div>
        ) : (
          <div className="mt-2 flex items-center gap-1">
            {canReply && (
              <Button variant="ghost" size="xs" onClick={() => setReplyOpen(true)}>
                <Reply data-icon="inline-start" />
                Reply
              </Button>
            )}
            {threadNodeId && (meta?.canResolve ?? true) && (
              <Button
                variant="ghost"
                size="xs"
                onClick={handleResolveToggle}
                disabled={resolveMutation.isPending || !canMutate}
                title={reason}
              >
                {isResolved ? (
                  <>
                    <RotateCcw data-icon="inline-start" />
                    Unresolve
                  </>
                ) : (
                  <>
                    <Check data-icon="inline-start" />
                    Resolve
                  </>
                )}
              </Button>
            )}
            {isResolved && (
              <Button variant="ghost" size="xs" onClick={() => setExpanded(false)}>
                Collapse
              </Button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/** The end of the hunk a comment was written on, where its lines are. */
function HunkExcerpt({ hunk, count }: { hunk: string; count: number }) {
  const lines = useMemo(
    () =>
      parseUnifiedDiff(hunk)
        .flatMap((h) => h.lines)
        .slice(-Math.min(Math.max(count, 4), 12)),
    [hunk, count],
  );
  if (lines.length === 0) return null;
  return (
    <div className="mb-3 overflow-x-auto rounded-lg border border-border bg-[var(--color-code-bg)] py-1 font-mono text-code">
      {lines.map((l, i) => (
        <div
          // biome-ignore lint/suspicious/noArrayIndexKey: lines of fixed text
          key={i}
          className={cn(
            "flex w-max min-w-full",
            l.kind === "add" && "diff-line-add",
            l.kind === "del" && "diff-line-del",
          )}
        >
          <span className="w-12 shrink-0 pr-2 text-right text-muted-foreground tabular-nums select-none">
            {l.newNum ?? l.oldNum}
          </span>
          <span className="pr-3 whitespace-pre">{l.content || " "}</span>
        </div>
      ))}
    </div>
  );
}

// ─── Single comment in a thread ──────────────────────────────────────────

function ThreadComment({
  owner,
  repo,
  number,
  comment,
  meLogin,
  participants,
  thread,
  resolved,
  onQuote,
  onToggleReaction,
}: {
  owner: string;
  repo: string;
  number: number;
  comment: ReviewComment;
  meLogin: string | undefined;
  participants: MentionUser[];
  thread: ReviewThread;
  resolved: boolean;
  onQuote?: (comment: ReviewComment) => void;
  onToggleReaction: (content: ReactionContent, existingId?: number) => void;
}) {
  const myReactionsQuery = useMyReviewCommentReactions(owner, repo, number, comment.id);
  const myReactions = myReactionsQuery.data ?? EMPTY_MY_REACTIONS;
  const updateMutation = useUpdateReviewComment(owner, repo, number);
  const deleteMutation = useDeleteReviewComment(owner, repo, number);

  const repoContext = useMemo(() => ({ owner, repo }), [owner, repo]);
  const renderSuggestion = useCallback(
    (code: string) => (
      <SuggestionBlock comment={comment} thread={thread} resolved={resolved} code={code} />
    ),
    [comment, thread, resolved],
  );

  // Still on its way to GitHub: nothing to link to, react to or edit yet.
  const saved = comment.id > 0;
  const isMine = saved && !!meLogin && !!comment.user && meLogin === comment.user.login;

  const hidden = usePrExtras(owner, repo, number).data?.hidden;
  const hiddenReason = comment.minimized?.reason ?? hidden?.get(comment.node_id);
  const [revealed, setRevealed] = useState(false);
  if (hiddenReason != null && !revealed)
    return (
      <div className="flex items-center gap-2 text-caption text-muted-foreground">
        <span className="min-w-0 truncate">
          {comment.user?.login ?? "ghost"}'s comment is hidden
          {hiddenReason && ` as ${hiddenReason.replace(/[_-]/g, " ").toLowerCase()}`}
        </span>
        <Button variant="ghost" size="xs" onClick={() => setRevealed(true)}>
          Show
        </Button>
      </div>
    );

  return (
    <CommentCardDisplay
      inline
      login={comment.user?.login ?? "ghost"}
      avatarUrl={comment.user?.avatar_url}
      date={comment.created_at}
      reactions={comment.reactions}
      myReactions={myReactions}
      onToggleReaction={saved ? onToggleReaction : undefined}
      canEdit={isMine}
      rawBody={comment.body}
      onSave={async (next) => {
        await updateMutation.mutateAsync({ commentId: comment.id, body: next });
      }}
      onDelete={async () => {
        await deleteMutation.mutateAsync({ commentId: comment.id });
      }}
      participants={participants}
      repoOwner={owner}
      repoName={repo}
      url={saved ? comment.html_url : undefined}
      onQuote={onQuote && (() => onQuote(comment))}
      isSaving={updateMutation.isPending || deleteMutation.isPending}
    >
      <div className="readme-prose max-w-none [overflow-wrap:anywhere]">
        <GithubMarkdown repoContext={repoContext} renderSuggestion={renderSuggestion}>
          {comment.body}
        </GithubMarkdown>
      </div>
    </CommentCardDisplay>
  );
}
