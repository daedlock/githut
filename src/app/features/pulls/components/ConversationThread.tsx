import { useLocation } from "@tanstack/react-router";
import { Check, ChevronDown, ChevronRight, FileCode, Reply, RotateCcw } from "lucide-react";
import { useCallback, useMemo, useState } from "react";
import { parseUnifiedDiff } from "@/app/components/code/parseDiff";
import { GithubMarkdown } from "@/app/components/GithubMarkdown";
import { Badge } from "@/app/components/ui/badge";
import { Button } from "@/app/components/ui/button";
import { CommentCardDisplay } from "@/app/components/ui/CommentCard";
import { CommentComposeCard } from "@/app/components/ui/CommentComposeCard";
import { EMPTY_MY_REACTIONS } from "@/app/features/issues/schemas";
import type { PrExtras } from "@/app/features/pulls/actions";
import { HideMenuItem } from "@/app/features/pulls/components/CommentMenuItems";
import {
  toastFailure,
  useDeleteReviewComment,
  useMyReviewCommentReactions,
  useReplyToReviewComment,
  useResolveThread,
  useThreadResolution,
  useToggleReviewCommentReaction,
  useUpdateReviewComment,
} from "@/app/features/pulls/hooks";
import { appendQuote } from "@/app/features/pulls/lib/quote";
import { SuggestionBlock } from "@/app/features/pulls/review/SuggestionBlock";
import { describeLines, type ReviewThread } from "@/app/features/pulls/review/threads";
import type { ReviewComment } from "@/app/features/pulls/schemas";
import type { usePrAccess } from "@/app/features/pulls/usePrAccess";
import type { MentionUser } from "@/app/hooks/useMentionSearch";
import { cn } from "@/app/lib/cn";
import { draftKey, draftPage, hasDraft, sentDraft, useDraftsStore } from "@/app/stores/drafts";

export type ConversationContext = {
  owner: string;
  repo: string;
  number: number;
  access: ReturnType<typeof usePrAccess>;
  /** The pull request's author, labelled on their comments. */
  author: string | undefined;
  participants: MentionUser[];
  hidden: PrExtras["hidden"] | undefined;
};

/** A review thread as the conversation shows it: file, the lines it's about, comments, reply. */
export function ConversationThread({
  thread,
  ...context
}: { thread: ReviewThread } & ConversationContext) {
  const { owner, repo, number, access } = context;
  const { root, replies, anchor } = thread;
  const comments = useMemo(() => [root, ...replies], [root, replies]);

  const threadKey = draftKey(draftPage(owner, repo, number), `reply:${root.id}`);
  const [replyOpen, setReplyOpen] = useState(() => hasDraft(threadKey));
  const [toggled, setToggled] = useState<boolean | null>(null);

  const reply = useReplyToReviewComment(owner, repo, number, access.me);
  const resolveThread = useResolveThread(owner, repo, number);
  const resolution = useThreadResolution(owner, repo, number).data?.get(root.id);
  const resolved = resolution?.isResolved ?? false;
  const canReply = access.canWrite && !!access.me;

  // A link to a comment opens the thread it's in, even a resolved one.
  const linked = useLocation({
    select: ({ hash }) => comments.some((comment) => hash === `discussion_r${comment.id}`),
  });
  const open = toggled ?? (!resolved || linked);

  function send(body: string) {
    if (!body || reply.isPending || !canReply) return false;
    const sending = reply.mutateAsync({
      inReplyToId: root.id,
      body,
      draft: sentDraft(threadKey, body),
    });
    // The reply shows at once; the box comes back with its text if it fails.
    setReplyOpen(false);
    sending.catch((error) => {
      setReplyOpen(true);
      toastFailure("Couldn't post the reply", error);
    });
    return sending;
  }

  function quote(comment: ReviewComment) {
    const { drafts, setDraft } = useDraftsStore.getState();
    setDraft(threadKey, appendQuote(drafts[threadKey]?.body ?? "", comment.body));
    setReplyOpen(true);
  }

  return (
    <div className="overflow-hidden rounded-lg border border-border bg-background">
      <div
        className={cn(
          "flex min-h-9 items-center gap-2 bg-muted/50 px-3 py-1",
          open && "border-b border-border",
        )}
      >
        <FileCode className="size-3.5 shrink-0 text-(--color-fg-faint)" aria-hidden />
        <span className="min-w-0 truncate font-mono text-caption" title={thread.path}>
          {thread.path}
        </span>
        <span className="hidden shrink-0 text-caption text-muted-foreground @sm/pane:inline">
          {anchor.kind === "file" ? "Whole file" : capitalize(describeLines(anchor))}
        </span>
        <span className="ml-auto flex shrink-0 items-center gap-1.5">
          {(resolution?.isOutdated ?? anchor.kind === "outdated") && (
            <Badge variant="outline">Outdated</Badge>
          )}
          {resolved && (
            <>
              <Badge variant="secondary">
                <Check data-icon="inline-start" className="text-success" />
                Resolved
              </Badge>
              <Button
                variant="ghost"
                size="xs"
                aria-expanded={open}
                onClick={() => setToggled(!open)}
              >
                {open ? "Hide" : "Show"}
                {open ? (
                  <ChevronDown data-icon="inline-end" />
                ) : (
                  <ChevronRight data-icon="inline-end" />
                )}
              </Button>
            </>
          )}
        </span>
      </div>

      {!open ? (
        <p className="truncate px-3 py-2 text-caption text-muted-foreground">
          {resolution?.resolvedBy ? `Resolved by ${resolution.resolvedBy}` : "Resolved"}
          {" · "}
          {root.user?.login ?? "ghost"}: {root.body.trim().split("\n", 1)[0]}
        </p>
      ) : (
        <>
          {anchor.kind !== "file" && root.diff_hunk && (
            <HunkExcerpt
              hunk={root.diff_hunk}
              count={anchor.startLine == null ? 4 : anchor.line - anchor.startLine + 1}
            />
          )}
          <div className="flex flex-col gap-4 p-3">
            {comments.map((comment) => (
              <ThreadComment
                key={comment.id}
                comment={comment}
                thread={thread}
                resolved={resolved}
                onQuote={canReply ? quote : undefined}
                {...context}
              />
            ))}
          </div>
          <div className="border-t border-border px-3 py-2">
            {replyOpen && access.me ? (
              <CommentComposeCard
                login={access.me.login}
                avatarUrl={access.me.avatar_url}
                owner={owner}
                repo={repo}
                onSubmit={send}
                onCancel={() => setReplyOpen(false)}
                draftKey={threadKey}
                isPending={reply.isPending}
                placeholder="Reply to this thread"
                submitLabel="Reply"
                participants={context.participants}
                rows={3}
                autoFocus
              />
            ) : (
              <div className="-ml-1 flex flex-wrap items-center gap-1">
                <Button
                  variant="ghost"
                  size="xs"
                  disabled={!canReply}
                  title={access.reason}
                  onClick={() => setReplyOpen(true)}
                >
                  <Reply data-icon="inline-start" />
                  Reply
                </Button>
                {resolution && (
                  <Button
                    variant="ghost"
                    size="xs"
                    disabled={resolveThread.isPending || !(access.canEdit || access.canTriage)}
                    title={access.reason}
                    onClick={() => {
                      setToggled(null);
                      resolveThread.mutate({
                        threadNodeId: resolution.threadNodeId,
                        resolve: !resolved,
                      });
                    }}
                  >
                    {resolved ? (
                      <RotateCcw data-icon="inline-start" />
                    ) : (
                      <Check data-icon="inline-start" />
                    )}
                    {resolved ? "Unresolve" : "Resolve"}
                  </Button>
                )}
                {resolved && resolution?.resolvedBy && (
                  <span className="px-1 text-caption text-muted-foreground">
                    Resolved by {resolution.resolvedBy}
                  </span>
                )}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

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
    <div className="overflow-x-auto border-b border-border bg-(--color-code-bg) py-1 font-mono text-code">
      {lines.map((line, i) => (
        <div
          // biome-ignore lint/suspicious/noArrayIndexKey: lines of fixed text
          key={i}
          className={cn(
            "flex w-max min-w-full",
            line.kind === "add" && "diff-line-add",
            line.kind === "del" && "diff-line-del",
          )}
        >
          <span className="w-12 shrink-0 pr-2 text-right text-muted-foreground tabular-nums select-none">
            {line.newNum ?? line.oldNum}
          </span>
          <span className="pr-3 whitespace-pre">{line.content || " "}</span>
        </div>
      ))}
    </div>
  );
}

function ThreadComment({
  comment,
  thread,
  resolved,
  onQuote,
  owner,
  repo,
  number,
  access,
  author,
  participants,
  hidden,
}: {
  comment: ReviewComment;
  thread: ReviewThread;
  resolved: boolean;
  onQuote?: (comment: ReviewComment) => void;
} & ConversationContext) {
  const myReactions = useMyReviewCommentReactions(owner, repo, number, comment.id).data;
  const toggleReaction = useToggleReviewCommentReaction(owner, repo, number, access.me?.id);
  const update = useUpdateReviewComment(owner, repo, number);
  const remove = useDeleteReviewComment(owner, repo, number);
  const [revealed, setRevealed] = useState(false);

  const repoContext = useMemo(() => ({ owner, repo }), [owner, repo]);
  const renderSuggestion = useCallback(
    (code: string) => (
      <SuggestionBlock comment={comment} thread={thread} resolved={resolved} code={code} />
    ),
    [comment, thread, resolved],
  );

  const login = comment.user?.login ?? "ghost";
  const hiddenReason = comment.minimized?.reason ?? hidden?.get(comment.node_id);
  const isHidden = hiddenReason != null;
  // Still on its way to GitHub: nothing to link to, react to or edit yet.
  const saved = comment.id > 0;

  return (
    <div id={`discussion_r${comment.id}`} className="rounded-lg">
      {isHidden && (
        <div className="flex items-center gap-2 text-caption text-muted-foreground">
          <span className="min-w-0 truncate">
            {login}'s comment is hidden
            {hiddenReason && ` as ${hiddenReason.replace(/[_-]/g, " ").toLowerCase()}`}
          </span>
          <Button
            variant="ghost"
            size="xs"
            aria-expanded={revealed}
            onClick={() => setRevealed(!revealed)}
          >
            {revealed ? "Collapse" : "Show"}
          </Button>
        </div>
      )}
      {(!isHidden || revealed) && (
        <CommentCardDisplay
          inline
          login={login}
          avatarUrl={comment.user?.avatar_url}
          date={comment.created_at}
          isAuthor={login === author}
          reactions={comment.reactions}
          myReactions={myReactions ?? EMPTY_MY_REACTIONS}
          onToggleReaction={
            saved
              ? (content, existingReactionId) =>
                  toggleReaction.mutate({ commentId: comment.id, content, existingReactionId })
              : undefined
          }
          canEdit={saved && access.canWrite && (access.me?.login === login || access.canModerate)}
          rawBody={comment.body}
          onSave={async (body) => {
            await update.mutateAsync({ commentId: comment.id, body });
          }}
          onDelete={async () => {
            await remove.mutateAsync({ commentId: comment.id });
          }}
          participants={participants}
          repoOwner={owner}
          repoName={repo}
          url={saved ? comment.html_url : undefined}
          onQuote={onQuote && (() => onQuote(comment))}
          menuItems={
            saved &&
            access.canModerate && (
              <HideMenuItem
                owner={owner}
                repo={repo}
                number={number}
                nodeId={comment.node_id}
                hidden={isHidden}
              />
            )
          }
          isSaving={update.isPending || remove.isPending}
        >
          <div className="readme-prose max-w-none [overflow-wrap:anywhere]">
            <GithubMarkdown repoContext={repoContext} renderSuggestion={renderSuggestion}>
              {comment.body}
            </GithubMarkdown>
          </div>
        </CommentCardDisplay>
      )}
    </div>
  );
}
