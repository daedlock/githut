import { Eye, EyeOff } from "lucide-react";
import { memo, useCallback } from "react";
import { toast } from "sonner";
import { GithubMarkdown } from "@/app/components/GithubMarkdown";
import { CommentCardDisplay } from "@/app/components/ui/CommentCard";
import {
  DropdownMenuItem,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from "@/app/components/ui/dropdown-menu";
import {
  type HideReason,
  useDeleteIssueComment,
  useMinimizeComment,
  useUpdateIssueComment,
} from "@/app/features/issues/hooks";
import type {
  MyReactionsMap,
  ReactionContent,
  RepoIssueComment,
} from "@/app/features/issues/schemas";
import type { MentionUser } from "@/app/hooks/useMentionSearch";
import { useCanMutate } from "@/app/lib/connectivity";
import { describeError } from "@/app/lib/github/errors";

const HIDE_REASONS: [HideReason, string][] = [
  ["OUTDATED", "Outdated"],
  ["RESOLVED", "Resolved"],
  ["DUPLICATE", "Duplicate"],
  ["OFF_TOPIC", "Off topic"],
  ["LOW_QUALITY", "Low quality"],
  ["SPAM", "Spam"],
  ["ABUSE", "Abuse"],
];

const ASSOCIATION: Record<string, string> = {
  OWNER: "Owner",
  MEMBER: "Member",
  COLLABORATOR: "Collaborator",
  CONTRIBUTOR: "Contributor",
  FIRST_TIMER: "First-time contributor",
  FIRST_TIME_CONTRIBUTOR: "First-time contributor",
};

/** How the author relates to the repository, for the comment's header. */
export function Association({ value }: { value: string | null | undefined }) {
  const text = value && ASSOCIATION[value];
  return text ? (
    <span className="hidden text-caption text-(--color-fg-faint) @min-[30rem]/comment:inline">
      {text}
    </span>
  ) : null;
}

/** An issue comment with reactions, edit and delete. Shared by the issue page and the project item panel. */
export const CommentCardWithReactions = memo(function CommentCardWithReactions({
  owner,
  repo,
  meLogin,
  issueNumber,
  comment,
  myReactions,
  onToggleReaction,
  participants,
  authorLogin,
  canModerate = false,
  onQuote,
}: {
  owner: string;
  repo: string;
  meLogin: string | undefined;
  issueNumber: number;
  comment: RepoIssueComment;
  myReactions: MyReactionsMap;
  onToggleReaction: (
    commentId: number,
    content: ReactionContent,
    existingReactionId?: number,
  ) => void;
  participants?: MentionUser[];
  /** Who opened the issue, to mark their comments. */
  authorLogin?: string;
  /** The viewer can push: edit, delete and hide anyone's comment. */
  canModerate?: boolean;
  onQuote?: (body: string) => void;
}) {
  const { id, body } = comment;
  const { canMutate } = useCanMutate();
  const { mutateAsync: update, isPending: isUpdating } = useUpdateIssueComment(
    owner,
    repo,
    issueNumber,
  );
  const deleteComment = useDeleteIssueComment(owner, repo, issueNumber);
  const minimize = useMinimizeComment(owner, repo, issueNumber);
  // Negative ids are comments GitHub hasn't confirmed yet.
  const isSaved = id > 0;
  const canEdit = isSaved && (canModerate || (!!meLogin && meLogin === comment.user.login));

  const tickTask = useCallback(
    (next: string) =>
      void update({ commentId: id, body: next }).catch((error) =>
        toast.error(`Couldn't save that task. ${describeError(error)}`),
      ),
    [update, id],
  );

  return (
    <CommentCardDisplay
      login={comment.user.login}
      avatarUrl={comment.user.avatar_url}
      date={comment.created_at}
      isAuthor={!!authorLogin && authorLogin === comment.user.login}
      actions={<Association value={comment.author_association} />}
      reactions={comment.reactions}
      myReactions={myReactions}
      onToggleReaction={(content, existingReactionId) =>
        onToggleReaction(id, content, existingReactionId)
      }
      canEdit={canEdit}
      rawBody={body}
      onSave={async (next) => {
        await update({ commentId: id, body: next });
      }}
      onDelete={async () => {
        await deleteComment.mutateAsync({ commentId: id });
      }}
      participants={participants}
      repoOwner={owner}
      repoName={repo}
      isSaving={isUpdating || deleteComment.isPending || !isSaved}
      url={isSaved ? comment.html_url : undefined}
      onQuote={onQuote && (() => onQuote(body))}
      hiddenReason={comment.minimized ? (comment.minimized.reason ?? "hidden") : null}
      menuItems={
        !isSaved || !canModerate || !comment.node_id ? null : comment.minimized ? (
          <DropdownMenuItem
            disabled={!canMutate}
            onSelect={() => minimize.mutate({ comment, reason: null })}
          >
            <Eye />
            Unhide
          </DropdownMenuItem>
        ) : (
          <DropdownMenuSub>
            <DropdownMenuSubTrigger disabled={!canMutate}>
              <EyeOff />
              Hide as
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              {HIDE_REASONS.map(([reason, label]) => (
                <DropdownMenuItem
                  key={reason}
                  onSelect={() => minimize.mutate({ comment, reason })}
                >
                  {label}
                </DropdownMenuItem>
              ))}
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        )
      }
    >
      <div className="readme-prose max-w-none text-body">
        <GithubMarkdown
          repoContext={{ owner, repo }}
          onTaskChange={canEdit && canMutate ? tickTask : undefined}
        >
          {body}
        </GithubMarkdown>
      </div>
    </CommentCardDisplay>
  );
});
