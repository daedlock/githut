import { Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { GithubMarkdown } from "@/app/components/GithubMarkdown";
import { ErrorState } from "@/app/components/PageState";
import { Avatar } from "@/app/components/ui/avatar";
import { Button } from "@/app/components/ui/button";
import { ComposeBox } from "@/app/components/ui/ComposeBox";
import { ConfirmDialog } from "@/app/components/ui/confirm-dialog";
import { ProfileLink } from "@/app/components/user/ProfileLink";
import {
  type CommitComment,
  useAddCommitComment,
  useCommitComments,
  useDeleteCommitComment,
} from "@/app/hooks/useCommitContext";
import { useMe } from "@/app/hooks/useMe";
import { useRepo } from "@/app/hooks/useRepo";
import { describeError } from "@/app/lib/github/errors";
import { formatRelativeTime } from "@/app/lib/time";
import { draftKey, useDraft } from "@/app/stores/drafts";

export function CommitComments({ owner, repo, sha }: { owner: string; repo: string; sha: string }) {
  const comments = useCommitComments(owner, repo, sha);
  const repoData = useRepo(owner, repo).data;
  const add = useAddCommitComment(owner, repo, sha);
  const remove = useDeleteCommitComment(owner, repo, sha);
  const { data: me } = useMe();
  const [body, setBody, discard] = useDraft(draftKey(`${owner}/${repo}/commit/${sha}`, "comment"));
  const [deleting, setDeleting] = useState<CommitComment | null>(null);
  const canDelete = (comment: CommitComment) =>
    !repoData?.archived &&
    (repoData?.permissions?.push === true || (!!me && comment.user?.login === me.login));

  async function submit() {
    try {
      await add.mutateAsync(body);
      discard();
    } catch (error) {
      toast.error("Couldn't add your comment", { description: describeError(error) });
    }
  }

  return (
    <section aria-labelledby="commit-comments" className="flex max-w-3xl flex-col gap-4">
      <h2 id="commit-comments" className="text-title font-medium">
        Comments{" "}
        {!!comments.data?.length && (
          <span className="font-mono text-caption text-muted-foreground">
            {comments.data.length}
          </span>
        )}
      </h2>
      {comments.isError && !comments.data && (
        <ErrorState
          title="Couldn't load comments"
          error={comments.error}
          onRetry={() => void comments.refetch()}
        />
      )}
      {comments.data?.map((comment) => (
        <article key={comment.id} className="min-w-0 rounded-md border border-border">
          <header className="flex h-10 items-center gap-2 border-b border-border px-3 text-ui text-muted-foreground">
            {comment.user && (
              <Avatar login={comment.user.login} avatarUrl={comment.user.avatar_url} size="sm" />
            )}
            {comment.user ? (
              <ProfileLink login={comment.user.login} className="font-medium text-foreground">
                {comment.user.login}
              </ProfileLink>
            ) : (
              <span>Deleted account</span>
            )}
            <span className="shrink-0">{formatRelativeTime(comment.created_at)}</span>
            {comment.path && (
              <span className="min-w-0 truncate font-mono text-caption" title={comment.path}>
                {comment.path}
                {comment.line ? `:${comment.line}` : ""}
              </span>
            )}
            {canDelete(comment) && (
              <Button
                size="icon-xs"
                variant="ghost"
                aria-label="Delete comment"
                title="Delete comment"
                className="ml-auto"
                onClick={() => setDeleting(comment)}
              >
                <Trash2 />
              </Button>
            )}
          </header>
          <div className="readme-prose max-w-none [overflow-wrap:anywhere] px-4 py-3">
            <GithubMarkdown repoContext={{ owner, repo }}>{comment.body}</GithubMarkdown>
          </div>
        </article>
      ))}
      {repoData?.archived ? (
        <p className="text-ui text-muted-foreground">
          This repository is archived, so comments are closed.
        </p>
      ) : (
        <ComposeBox
          owner={owner}
          repo={repo}
          value={body}
          onChange={setBody}
          onSubmit={() => void submit()}
          submitDisabled={!body.trim()}
          submitPending={add.isPending}
          placeholder="Comment on this commit"
        />
      )}
      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(open) => !open && setDeleting(null)}
        title="Delete this comment?"
        description="It can't be brought back."
        confirmLabel="Delete"
        destructive
        onConfirm={async () => {
          if (deleting) await remove.mutateAsync(deleting.id);
        }}
      />
    </section>
  );
}
