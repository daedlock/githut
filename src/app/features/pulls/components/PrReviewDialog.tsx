import { useId, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/app/components/ui/button";
import { ConfirmDialog } from "@/app/components/ui/confirm-dialog";
import { Popover, PopoverContent, PopoverTrigger } from "@/app/components/ui/popover";
import { RadioGroup, RadioGroupItem } from "@/app/components/ui/radio-group";
import { Textarea } from "@/app/components/ui/textarea";
import type { ReviewEvent } from "@/app/features/pulls/hooks";
import { staleBody } from "@/app/features/pulls/review/pending";
import { describeSubmitError, useSubmitReview } from "@/app/features/pulls/review/submit";
import type { PullRequest } from "@/app/features/pulls/schemas";
import {
  type PendingComment,
  useReviewHasDraft,
  useReviewStore,
} from "@/app/features/pulls/stores/review";
import { useCanMutate } from "@/app/lib/connectivity";
import { describeError } from "@/app/lib/github/errors";
import { currentOwner } from "@/app/stores/accountStorage";
import { draftKey, draftPage, useDraft } from "@/app/stores/drafts";

const VERDICTS: { id: ReviewEvent; label: string; hint: string; done: string }[] = [
  {
    id: "COMMENT",
    label: "Comment",
    hint: "Feedback without a verdict",
    done: "Review submitted",
  },
  {
    id: "APPROVE",
    label: "Approve",
    hint: "These changes are ready to merge",
    done: "Pull request approved",
  },
  {
    id: "REQUEST_CHANGES",
    label: "Request changes",
    hint: "Something must change before merging",
    done: "Changes requested",
  },
];

const count = (n: number) => `${n} pending ${n === 1 ? "comment" : "comments"}`;

export type PrReviewPopoverProps = {
  owner: string;
  repo: string;
  number: number;
  pr: PullRequest;
  /** GitHub takes no verdict from the author, only comments. */
  isAuthor: boolean;
  pendingComments: PendingComment[];
  /** Pending comments whose file is not in the pull request any more. */
  orphans: PendingComment[];
  /** Pending comments still being carried over to the latest push. */
  remap: { behind: boolean; error: unknown; retry: () => unknown };
};

export function PrReviewPopover({
  owner,
  repo,
  number,
  pr,
  isAuthor,
  pendingComments,
  orphans,
  remap,
}: PrReviewPopoverProps) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const [event, setEvent] = useState<ReviewEvent>("COMMENT");
  const [body, setBody] = useDraft(draftKey(draftPage(owner, repo, number), "review"));
  const [error, setError] = useState<string | null>(null);
  const submit = useSubmitReview(owner, repo, number);
  const hasDraft = useReviewHasDraft(owner, repo, number);
  const { canMutate, reason: cannotMutateReason } = useCanMutate();
  const stale = pendingComments.filter((c) => c.stale && !orphans.includes(c)).length;

  const blocked = !canMutate
    ? cannotMutateReason
    : remap.behind
      ? "Your pending comments are still being moved to the latest commit."
      : orphans.length > 0
        ? "Some comments are on files that left this pull request."
        : undefined;

  function moveToSummary() {
    // Appended, never replacing what is already written.
    const moved = orphans.map((c) =>
      c.subjectType === "file"
        ? `On \`${c.path}\`:\n\n${c.body}`
        : `On \`${c.path}\`. ${staleBody(c)}`,
    );
    setBody([body.trimEnd(), ...moved].filter(Boolean).join("\n\n"));
    for (const c of orphans) useReviewStore.getState().removePending(owner, repo, number, c.id);
  }

  function handleSubmit() {
    if (blocked || submit.isPending) return;
    if (!body.trim() && event === "REQUEST_CHANGES") {
      setError("Say what needs to change.");
      return;
    }
    if (!body.trim() && event === "COMMENT" && pendingComments.length === 0) {
      setError("Write a summary, or comment on a line first.");
      return;
    }
    setError(null);
    submit.mutate(
      {
        event,
        body,
        pending: pendingComments,
        pullRequestId: pr.node_id,
        commitId: pr.head.sha,
        owner: currentOwner(),
      },
      {
        onSuccess: () => {
          toast.success(VERDICTS.find((v) => v.id === event)!.done);
          setEvent("COMMENT");
          setOpen(false);
        },
        onError: (err) => {
          const reason = describeSubmitError(err).trim();
          const stop = /[.!?]$/.test(reason) ? "" : ".";
          setError(`${reason}${stop} Your comments are still here.`);
        },
      },
    );
  }

  return (
    <>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            size="xs"
            className="shrink-0"
            aria-label={
              pendingComments.length > 0
                ? `Submit review, ${count(pendingComments.length)}`
                : "Submit review"
            }
          >
            <span className="hidden @sm/pane:inline">Submit review</span>
            <span className="@sm/pane:hidden">Review</span>
            {pendingComments.length > 0 && (
              <span className="tabular-nums opacity-80">{pendingComments.length}</span>
            )}
          </Button>
        </PopoverTrigger>
        <PopoverContent
          align="end"
          sideOffset={6}
          collisionPadding={12}
          aria-label="Submit review"
          className="max-h-[var(--radix-popover-content-available-height)] w-[360px] max-w-[calc(100vw-24px)] gap-3 overflow-y-auto p-3"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-ui font-semibold text-foreground">Submit review</span>
            {pendingComments.length > 0 && (
              <span className="text-caption text-muted-foreground tabular-nums">
                {count(pendingComments.length)}
              </span>
            )}
          </div>

          <Textarea
            value={body}
            onChange={(e) => {
              setBody(e.target.value);
              setError(null);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                handleSubmit();
              }
            }}
            placeholder="Summary"
            aria-label="Review summary"
            autoFocus
            className="max-h-60"
          />

          <RadioGroup
            value={event}
            onValueChange={(v) => {
              setEvent(v as ReviewEvent);
              setError(null);
            }}
            aria-label="Verdict"
            className="gap-0"
          >
            {VERDICTS.map((v) => {
              const own = isAuthor && v.id !== "COMMENT";
              return (
                <label
                  key={v.id}
                  htmlFor={`${id}-${v.id}`}
                  className={
                    own
                      ? "flex gap-2.5 rounded-lg px-2 py-1.5"
                      : "flex cursor-pointer gap-2.5 rounded-lg px-2 py-1.5 hover:bg-muted"
                  }
                >
                  <RadioGroupItem
                    id={`${id}-${v.id}`}
                    value={v.id}
                    disabled={own}
                    className="mt-0.5"
                  />
                  <span className="flex min-w-0 flex-col">
                    <span className={own ? "text-ui text-muted-foreground" : "text-ui"}>
                      {v.label}
                    </span>
                    <span className="text-caption text-muted-foreground">
                      {own ? "You can't do this on your own pull request" : v.hint}
                    </span>
                  </span>
                </label>
              );
            })}
          </RadioGroup>

          {stale > 0 && (
            <p className="text-caption text-muted-foreground">
              {stale === 1
                ? "1 comment is on lines that changed. It will be posted on the file, quoting them."
                : `${stale} comments are on lines that changed. They will be posted on the file, quoting them.`}
            </p>
          )}
          {orphans.length > 0 && (
            <Problem
              text={`${count(orphans.length)} ${orphans.length === 1 ? "is on a file" : "are on files"} no longer in this pull request.`}
              action="Move to summary"
              onAction={moveToSummary}
            />
          )}
          {remap.behind &&
            (remap.error ? (
              <Problem
                text={`Couldn't move your comments to the latest commit. ${describeError(remap.error)}`}
                action="Try again"
                onAction={remap.retry}
              />
            ) : (
              <p className="text-caption text-muted-foreground" role="status">
                Moving your comments to the latest commit…
              </p>
            ))}
          {error && (
            <p role="alert" className="text-ui text-destructive">
              {error}
            </p>
          )}

          <div className="flex items-center justify-between gap-2 border-t border-border pt-3">
            {hasDraft ? (
              <Button
                variant="ghost"
                size="sm"
                disabled={submit.isPending}
                onClick={() => {
                  setOpen(false);
                  setDiscarding(true);
                }}
              >
                Discard…
              </Button>
            ) : (
              <span />
            )}
            <Button
              size="sm"
              onClick={handleSubmit}
              disabled={submit.isPending || !!blocked}
              title={blocked}
            >
              {submit.isPending ? "Submitting…" : "Submit review"}
            </Button>
          </div>
        </PopoverContent>
      </Popover>
      <DiscardReviewDialog
        owner={owner}
        repo={repo}
        number={number}
        pending={pendingComments.length}
        open={discarding}
        onOpenChange={setDiscarding}
      />
    </>
  );
}

function Problem({
  text,
  action,
  onAction,
}: {
  text: string;
  action: string;
  onAction: () => unknown;
}) {
  return (
    <div role="alert" className="flex flex-col items-start gap-2 text-ui text-destructive">
      {text}
      <Button size="xs" variant="outline" onClick={() => void onAction()}>
        {action}
      </Button>
    </div>
  );
}

/** Pending comments exist only on this device, so discarding them is final. */
export function DiscardReviewDialog({
  owner,
  repo,
  number,
  pending,
  open,
  onOpenChange,
}: {
  owner: string;
  repo: string;
  number: number;
  pending: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Discard your review?"
      description={`${pending > 0 ? `This deletes ${count(pending)}, the summary` : "This deletes the summary"} and any comment you haven't added yet. You can't undo it.`}
      confirmLabel={
        pending > 0
          ? `Discard ${pending} ${pending === 1 ? "comment" : "comments"}`
          : "Discard review"
      }
      cancelLabel="Keep review"
      destructive
      onConfirm={() => useReviewStore.getState().cancelReview(owner, repo, number)}
    />
  );
}
