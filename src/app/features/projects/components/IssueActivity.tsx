/**
 * Comments and close/reopen for an issue in the item panel, reusing the issue
 * page's hooks and comment card so both stay in sync (one cache).
 */
import { CheckCircle2, CircleDot } from "lucide-react";
import { useState } from "react";
import { Button } from "@/app/components/ui/button";
import { CommentSkeleton } from "@/app/components/ui/CommentSkeleton";
import { ComposeBox } from "@/app/components/ui/ComposeBox";
import { CommentCardWithReactions } from "@/app/features/issues/components/IssueComment";
import {
  useCreateIssueComment,
  useRepoIssueComments,
  useToggleCommentReaction,
  useUpdateIssueState,
} from "@/app/features/issues/hooks";
import type { MyReactionsMap } from "@/app/features/issues/schemas";
import { useIssueViewerReactions } from "@/app/features/reactions/viewerReactions";
import { useMe } from "@/app/hooks/useMe";
import type { ItemContent } from "../data/types";

const EMPTY: MyReactionsMap = new Map();

export function IssueActivity({
  content,
  onStateChange,
}: {
  content: ItemContent;
  onStateChange: (state: "open" | "closed") => void;
}) {
  const owner = content.repository!.owner;
  const repo = content.repository!.name;
  const number = content.number!;
  const me = useMe();
  const comments = useRepoIssueComments(owner, repo, number);
  const reactions = useIssueViewerReactions(owner, repo, number);
  const toggle = useToggleCommentReaction(owner, repo, number, me.data?.id);
  const create = useCreateIssueComment(owner, repo, me.data);
  const setState = useUpdateIssueState(owner, repo);
  const [draft, setDraft] = useState("");
  const open = content.state === "OPEN";
  const isIssue = content.type === "Issue";

  return (
    <section aria-label="Activity" className="flex flex-col gap-3">
      <h3 className="text-ui font-medium text-foreground">Activity</h3>
      {comments.isPending ? (
        <CommentSkeleton />
      ) : comments.data?.length ? (
        comments.data.map((c) => (
          <CommentCardWithReactions
            key={c.id}
            owner={owner}
            repo={repo}
            meLogin={me.data?.login}
            issueNumber={number}
            comment={c}
            myReactions={reactions.data?.comments.get(c.id) ?? EMPTY}
            onToggleReaction={(commentId, reaction, existingReactionId) =>
              toggle.mutate({ commentId, content: reaction, existingReactionId })
            }
          />
        ))
      ) : (
        <p className="text-ui text-muted-foreground">No comments yet.</p>
      )}
      <ComposeBox
        owner={owner}
        repo={repo}
        value={draft}
        onChange={setDraft}
        submitLabel="Comment"
        submitDisabled={!draft.trim()}
        submitPending={create.isPending}
        rows={3}
        onSubmit={() => {
          const body = draft.trim();
          if (!body) return;
          create.mutate({ issueNumber: number, body });
          setDraft("");
        }}
      />
      {isIssue && content.viewerCanUpdate && (
        <div className="flex justify-end">
          <Button
            variant="outline"
            size="sm"
            disabled={setState.isPending}
            onClick={() => {
              const next = open ? "closed" : "open";
              onStateChange(next);
              setState.mutate({ issueNumber: number, nextState: next });
            }}
          >
            {open ? (
              <CheckCircle2 data-icon="inline-start" />
            ) : (
              <CircleDot data-icon="inline-start" />
            )}
            {open ? "Close issue" : "Reopen issue"}
          </Button>
        </div>
      )}
    </section>
  );
}
