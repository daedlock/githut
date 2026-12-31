import { FileDiff } from "lucide-react";
import { Avatar } from "@/app/components/ui/avatar";
import { Button } from "@/app/components/ui/button";
import { CommentComposeCard } from "@/app/components/ui/CommentComposeCard";
import type { MentionUser } from "@/app/hooks/useMentionSearch";

export type InlineComposerProps = {
  login: string;
  avatarUrl?: string;
  owner: string;
  repo: string;
  onSubmit: (body: string) => void;
  onCancel: () => void;
  /** What the comment is on, e.g. "lines 9–12". */
  target: string;
  /** Adds the commented lines as an editable suggestion. Missing: not offered. */
  onSuggest?: () => void;
  isPending?: boolean;
  submitLabel?: string;
  participants?: MentionUser[];
  draftKey?: string;
};

export function InlineComposer({
  login,
  avatarUrl,
  owner,
  repo,
  onSubmit,
  onCancel,
  target,
  onSuggest,
  isPending,
  submitLabel = "Add review comment",
  participants,
  draftKey,
}: InlineComposerProps) {
  return (
    <div className="diff-line-comment diff-thread py-3 pr-4 pl-4">
      <div className="flex max-w-2xl gap-2.5">
        <Avatar
          login={login}
          avatarUrl={avatarUrl}
          size="sm"
          className="mt-1 hidden shrink-0 @sm/file:block"
        />
        <div className="min-w-0 flex-1">
          <div className="mb-1.5 flex min-h-6 items-center gap-2">
            <span className="text-caption text-muted-foreground">Comment on {target}</span>
            {onSuggest && (
              <Button
                type="button"
                variant="outline"
                size="xs"
                className="ml-auto"
                onClick={onSuggest}
              >
                <FileDiff data-icon="inline-start" />
                Insert suggestion
              </Button>
            )}
          </div>
          <CommentComposeCard
            login={login}
            avatarUrl={avatarUrl}
            owner={owner}
            repo={repo}
            placeholder="Leave a comment"
            submitLabel={submitLabel}
            cancelLabel="Cancel"
            onSubmit={onSubmit}
            onCancel={onCancel}
            isPending={isPending}
            participants={participants}
            rows={3}
            autoFocus
            hideAvatar
            draftKey={draftKey}
          />
        </div>
      </div>
    </div>
  );
}
