/**
 * Comments and close/reopen for an issue or pull request in the item panel.
 * It reuses the issue page's hooks and comment card, so both stay in step.
 */
import { CheckCircle2, ChevronDown, CircleDot } from "lucide-react";
import { useCallback, useMemo, useRef, useState } from "react";
import { Button } from "@/app/components/ui/button";
import { CommentSkeleton } from "@/app/components/ui/CommentSkeleton";
import { ComposeBox, type ComposeBoxHandle } from "@/app/components/ui/ComposeBox";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/app/components/ui/dropdown-menu";
import { CommentCardWithReactions } from "@/app/features/issues/components/IssueComment";
import { IssueStateIcon } from "@/app/features/issues/components/IssueStateIcon";
import {
  useCreateIssueComment,
  useRepoIssueComments,
  useToggleCommentReaction,
} from "@/app/features/issues/hooks";
import { quoted } from "@/app/features/issues/quote";
import type { MyReactionsMap, ReactionContent } from "@/app/features/issues/schemas";
import { useIssueViewerReactions } from "@/app/features/reactions/viewerReactions";
import { useMe } from "@/app/hooks/useMe";
import type { MentionUser } from "@/app/hooks/useMentionSearch";
import { useCanMutate } from "@/app/lib/connectivity";
import { draftKey, draftPage, sentDraft, useDraft } from "@/app/stores/drafts";
import { explain } from "../data/errors";
import type { ContentPatch } from "../data/mutations";
import type { ItemContent } from "../data/types";

const EMPTY: MyReactionsMap = new Map();
/** A long thread opens on its latest comments; the rest are one click away. */
const SHOWN = 30;

const mention = (login: string, avatar: string): MentionUser => ({
  kind: "@",
  id: login,
  login,
  avatar,
});

export function IssueActivity({
  content,
  onStateChange,
}: {
  content: ItemContent;
  /** Resolves to false when it failed (and was already reported). */
  onStateChange: (patch: ContentPatch) => Promise<boolean>;
}) {
  const owner = content.repository!.owner;
  const repo = content.repository!.name;
  const number = content.number!;
  const me = useMe();
  const { canMutate, reason } = useCanMutate();
  const comments = useRepoIssueComments(owner, repo, number);
  const reactions = useIssueViewerReactions(owner, repo, number);
  const { mutate: toggle } = useToggleCommentReaction(owner, repo, number, me.data?.id);
  const create = useCreateIssueComment(owner, repo, me.data);
  // The same draft the issue's own page keeps.
  const key = draftKey(draftPage(owner, repo, number), "comment");
  const [draft, setDraft] = useDraft(key);
  const [changing, setChanging] = useState(false);
  const [all, setAll] = useState(false);
  const box = useRef<ComposeBoxHandle>(null);
  const text = draft.trim();
  const busy = create.isPending || changing;

  const quote = useCallback(
    (body: string) => {
      setDraft(text ? `${text}\n\n${quoted(body)}` : quoted(body));
      // Once the text is in the box, so the caret lands after it.
      requestAnimationFrame(() => box.current?.focus());
    },
    [text, setDraft],
  );
  const react = useCallback(
    (commentId: number, reaction: ReactionContent, existingReactionId?: number) =>
      toggle({ commentId, content: reaction, existingReactionId }),
    [toggle],
  );
  const participants = useMemo(() => {
    const people = new Map(content.assignees.map((a) => [a.login, mention(a.login, a.avatarUrl)]));
    for (const c of comments.data ?? [])
      people.set(c.user.login, mention(c.user.login, c.user.avatar_url));
    return [...people.values()];
  }, [content.assignees, comments.data]);

  // The hook clears the draft once it's sent, and keeps it (and says why) if not.
  const post = () =>
    create
      .mutateAsync({ issueNumber: number, body: text, draft: sentDraft(key, draft) })
      .then(() => true)
      .catch(() => false);

  const setState = async (patch: ContentPatch) => {
    if (busy) return;
    setChanging(true);
    // A comment that didn't send leaves the issue as it was.
    if (!text || (await post())) await onStateChange(patch);
    setChanging(false);
  };

  const list = comments.data ?? [];
  const hidden = all ? 0 : Math.max(0, list.length - SHOWN);

  const blocked = !canMutate || busy;
  const stateButton =
    content.type !== "Issue" || !content.viewerCanUpdate ? null : content.state === "OPEN" ? (
      <div className="flex items-center gap-px">
        <Button
          variant="secondary"
          size="sm"
          disabled={blocked}
          title={reason}
          className="rounded-r-none"
          onClick={() => void setState({ state: "closed", stateReason: "completed" })}
        >
          <CheckCircle2 data-icon="inline-start" />
          {text ? "Close with comment" : "Close issue"}
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="secondary"
              size="icon-sm"
              aria-label="Choose why it's closed"
              disabled={blocked}
              className="rounded-l-none"
            >
              <ChevronDown />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-52">
            <DropdownMenuItem
              onSelect={() => void setState({ state: "closed", stateReason: "completed" })}
            >
              <IssueStateIcon state="closed" reason="completed" />
              Close as completed
            </DropdownMenuItem>
            <DropdownMenuItem
              onSelect={() => void setState({ state: "closed", stateReason: "not_planned" })}
            >
              <IssueStateIcon state="closed" reason="not_planned" />
              Close as not planned
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    ) : (
      <Button
        variant="secondary"
        size="sm"
        disabled={blocked}
        title={reason}
        onClick={() => void setState({ state: "open", stateReason: "reopened" })}
      >
        <CircleDot data-icon="inline-start" />
        {text ? "Reopen with comment" : "Reopen issue"}
      </Button>
    );

  return (
    <section aria-label="Comments" className="flex flex-col gap-3">
      {comments.isPending ? (
        <CommentSkeleton />
      ) : comments.isError && !comments.data ? (
        <div role="alert" className="flex items-center gap-3 text-ui text-muted-foreground">
          <p className="min-w-0 flex-1">Couldn't load the comments. {explain(comments.error)}</p>
          <Button variant="secondary" size="sm" onClick={() => void comments.refetch()}>
            Try again
          </Button>
        </div>
      ) : (
        <>
          {list.length > 0 && (
            <h3 className="flex h-6 items-center gap-2 text-ui font-medium text-foreground">
              Comments
              <span className="text-caption font-normal tabular-nums text-muted-foreground">
                {list.length}
              </span>
            </h3>
          )}
          {hidden > 0 && (
            <Button
              variant="ghost"
              size="sm"
              className="text-muted-foreground"
              onClick={() => setAll(true)}
            >
              Show {hidden} earlier {hidden === 1 ? "comment" : "comments"}
            </Button>
          )}
          {list.slice(hidden).map((c) => (
            <CommentCardWithReactions
              key={c.id}
              owner={owner}
              repo={repo}
              meLogin={me.data?.login}
              issueNumber={number}
              comment={c}
              myReactions={reactions.data?.comments.get(c.id) ?? EMPTY}
              onToggleReaction={react}
              participants={participants}
              onQuote={quote}
            />
          ))}
        </>
      )}
      <ComposeBox
        handle={box}
        owner={owner}
        repo={repo}
        value={draft}
        onChange={setDraft}
        submitLabel="Comment"
        submitDisabled={!text || busy}
        submitPending={create.isPending}
        rows={3}
        participants={participants}
        actions={stateButton}
        onSubmit={() => {
          if (text && !busy) void post();
        }}
      />
    </section>
  );
}
