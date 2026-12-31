import { Check, EyeOff, Link2, MessageSquare, MoreHorizontal, UserX, X } from "lucide-react";
import { useMemo, useState } from "react";
import { GithubMarkdown } from "@/app/components/GithubMarkdown";
import { copyText } from "@/app/components/repo/downloads";
import { Badge } from "@/app/components/ui/badge";
import { Button } from "@/app/components/ui/button";
import { CommentCardDisplay } from "@/app/components/ui/CommentCard";
import { ConfirmDialog } from "@/app/components/ui/confirm-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/app/components/ui/dropdown-menu";
import { Field, FieldLabel } from "@/app/components/ui/field";
import { Textarea } from "@/app/components/ui/textarea";
import { ProfileLink } from "@/app/components/user/ProfileLink";
import { useDismissReview } from "@/app/features/pulls/actions";
import { HideMenuItem } from "@/app/features/pulls/components/CommentMenuItems";
import {
  type ConversationContext,
  ConversationThread,
} from "@/app/features/pulls/components/ConversationThread";
import { useUpdateReview } from "@/app/features/pulls/hooks";
import type { ReviewThread } from "@/app/features/pulls/review/threads";
import type { Review, ReviewState } from "@/app/features/pulls/schemas";
import { formatFullDate, formatRelativeTime } from "@/app/lib/time";

export const REVIEW_STATE: Record<
  ReviewState,
  { icon: typeof Check; tone: string; label: string; verb: string }
> = {
  APPROVED: {
    icon: Check,
    tone: "text-success",
    label: "Approved",
    verb: "approved these changes",
  },
  CHANGES_REQUESTED: {
    icon: X,
    tone: "text-destructive",
    label: "Changes requested",
    verb: "requested changes",
  },
  DISMISSED: {
    icon: EyeOff,
    tone: "text-muted-foreground",
    label: "Dismissed",
    verb: "left a review that was dismissed",
  },
  COMMENTED: {
    icon: MessageSquare,
    tone: "text-muted-foreground",
    label: "Reviewed",
    verb: "reviewed",
  },
  PENDING: {
    icon: MessageSquare,
    tone: "text-warning",
    label: "Pending",
    verb: "started a review",
  },
};

/** One submitted review: its summary, then the threads it started. */
export function ReviewCard({
  review,
  threads,
  onQuote,
  ...context
}: {
  review: Review;
  threads: ReviewThread[];
  onQuote?: (body: string) => void;
} & ConversationContext) {
  const { owner, repo, number, access } = context;
  const [dismissing, setDismissing] = useState(false);
  const update = useUpdateReview(owner, repo, number);
  const repoContext = useMemo(() => ({ owner, repo }), [owner, repo]);

  const login = review.user?.login ?? "ghost";
  const state = REVIEW_STATE[review.state];
  const hiddenReason = review.minimized?.reason ?? context.hidden?.get(review.node_id);
  const decided = review.state === "APPROVED" || review.state === "CHANGES_REQUESTED";
  const body = review.body?.trim();

  const menuItems = access.canModerate && (
    <>
      {decided && (
        <DropdownMenuItem onSelect={() => setDismissing(true)}>
          <UserX />
          Dismiss review
        </DropdownMenuItem>
      )}
      {body && (
        <HideMenuItem
          owner={owner}
          repo={repo}
          number={number}
          nodeId={review.node_id}
          hidden={hiddenReason != null}
        />
      )}
    </>
  );

  return (
    <div id={`pullrequestreview-${review.id}`} className="flex flex-col gap-3 rounded-lg">
      {body ? (
        <CommentCardDisplay
          login={login}
          avatarUrl={review.user?.avatar_url}
          date={review.submitted_at ?? undefined}
          isAuthor={login === context.author}
          verb="reviewed"
          actions={
            review.state !== "COMMENTED" && (
              <Badge variant="outline">
                <state.icon data-icon="inline-start" className={state.tone} />
                {state.label}
              </Badge>
            )
          }
          canEdit={access.canWrite && access.me?.login === login}
          rawBody={review.body ?? ""}
          onSave={async (next) => {
            await update.mutateAsync({ reviewId: review.id, body: next });
          }}
          participants={context.participants}
          repoOwner={owner}
          repoName={repo}
          url={review.html_url}
          onQuote={onQuote && (() => onQuote(review.body ?? ""))}
          menuItems={menuItems}
          hiddenReason={hiddenReason}
          isSaving={update.isPending}
        >
          <div className="readme-prose max-w-none text-body">
            <GithubMarkdown repoContext={repoContext}>{review.body ?? ""}</GithubMarkdown>
          </div>
        </CommentCardDisplay>
      ) : (
        <div className="flex min-h-7 items-center gap-1.5 text-ui text-muted-foreground">
          <span className="min-w-0">
            {login === "ghost" ? (
              login
            ) : (
              <ProfileLink login={login} className="font-medium text-foreground" />
            )}{" "}
            {state.verb}
            {" · "}
            {review.submitted_at && (
              <time dateTime={review.submitted_at} title={formatFullDate(review.submitted_at)}>
                {formatRelativeTime(review.submitted_at)}
              </time>
            )}
          </span>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label={`Actions for ${login}'s review`}
                className="ml-auto"
              >
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-40">
              <DropdownMenuItem onSelect={() => void copyText(review.html_url, "Link")}>
                <Link2 />
                Copy link
              </DropdownMenuItem>
              {menuItems}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      )}

      {threads.map((thread) => (
        <ConversationThread key={thread.root.id} thread={thread} {...context} />
      ))}

      {decided && (
        <DismissReviewDialog
          open={dismissing}
          onOpenChange={setDismissing}
          review={review}
          owner={owner}
          repo={repo}
          number={number}
        />
      )}
    </div>
  );
}

function DismissReviewDialog({
  open,
  onOpenChange,
  review,
  owner,
  repo,
  number,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  review: Review;
  owner: string;
  repo: string;
  number: number;
}) {
  const [message, setMessage] = useState("");
  const dismiss = useDismissReview(owner, repo, number);
  const login = review.user?.login ?? "ghost";
  const id = `dismiss-${review.id}`;
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title={`Dismiss ${login}'s review?`}
      description={
        review.state === "APPROVED"
          ? "It no longer counts as an approval. The review stays in the conversation."
          : "It no longer blocks merging. The review stays in the conversation."
      }
      confirmLabel="Dismiss review"
      destructive
      onConfirm={async () => {
        if (!message.trim()) throw new Error("Write a reason first. GitHub shows it to everyone.");
        await dismiss.mutateAsync({ reviewNodeId: review.node_id, message: message.trim() });
      }}
    >
      <Field>
        <FieldLabel htmlFor={id}>Reason</FieldLabel>
        <Textarea
          id={id}
          value={message}
          onChange={(event) => setMessage(event.target.value)}
          rows={3}
          className="resize-none"
        />
      </Field>
    </ConfirmDialog>
  );
}
