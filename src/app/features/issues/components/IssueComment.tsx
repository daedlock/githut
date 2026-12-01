import { GithubMarkdown } from "@/app/components/GithubMarkdown";
import { IssueCommentCard } from "@/app/features/issues/components/CommentCard";
import { useDeleteIssueComment, useUpdateIssueComment } from "@/app/features/issues/hooks";
import type {
  MyReactionsMap,
  ReactionContent,
  RepoIssueComment,
} from "@/app/features/issues/schemas";
import type { MentionUser } from "@/app/hooks/useMentionSearch";

/** An issue comment with reactions, edit and delete. Shared by the issue page and the project item panel. */
export function CommentCardWithReactions({
  owner,
  repo,
  meLogin,
  issueNumber,
  comment,
  myReactions,
  onToggleReaction,
  participants,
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
}) {
  const updateComment = useUpdateIssueComment(owner, repo, issueNumber);
  const deleteComment = useDeleteIssueComment(owner, repo, issueNumber);
  const isMine = !!meLogin && meLogin === comment.user.login;

  return (
    <IssueCommentCard
      login={comment.user.login}
      avatarUrl={comment.user.avatar_url}
      date={comment.created_at}
      reactions={comment.reactions}
      myReactions={myReactions}
      onToggleReaction={(content, existingReactionId) =>
        onToggleReaction(comment.id, content, existingReactionId)
      }
      canEdit={isMine}
      rawBody={comment.body}
      onSave={async (next) => {
        await updateComment.mutateAsync({ commentId: comment.id, body: next });
      }}
      onDelete={async () => {
        await deleteComment.mutateAsync({ commentId: comment.id });
      }}
      participants={participants}
      repoOwner={owner}
      repoName={repo}
      isSaving={updateComment.isPending || deleteComment.isPending}
    >
      <div className="readme-prose max-w-none text-body">
        <GithubMarkdown repoContext={{ owner, repo }}>{comment.body}</GithubMarkdown>
      </div>
    </IssueCommentCard>
  );
}
