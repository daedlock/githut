import { Check, ListPlus, ListX } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/app/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/app/components/ui/dialog";
import { Input } from "@/app/components/ui/input";
import { Label } from "@/app/components/ui/label";
import { Textarea } from "@/app/components/ui/textarea";
import { usePrReviewComments } from "@/app/features/pulls/hooks";
import type { ReviewComment } from "@/app/features/pulls/schemas";
import { useCanMutate } from "@/app/lib/connectivity";
import { describeError } from "@/app/lib/github/errors";
import { draftPage } from "@/app/stores/drafts";
import { useSuggestionBatch, useSuggestionBatchStore } from "./batch";
import {
  type Suggestion,
  SuggestionError,
  suggestionMessage,
  useCommitSuggestions,
} from "./commitSuggestions";
import { fileLines, useReviewPage } from "./context";
import { useHeadAccess } from "./data";
import { parseSuggestions } from "./suggestions";
import { linesInAnchor, type ReviewThread } from "./threads";

/** A suggested change in a review comment, as a small diff that can be committed. */
export function SuggestionBlock({
  comment,
  thread,
  resolved,
  code,
}: {
  comment: ReviewComment;
  thread: ReviewThread;
  resolved: boolean;
  code: string;
}) {
  const { owner, repo, number, pr, open, file } = useReviewPage();
  const batch = useSuggestionBatch(owner, repo, number);
  const toggle = useSuggestionBatchStore((s) => s.toggle);
  // The suggestion as it was when its dialog opened.
  const [committing, setCommitting] = useState<Suggestion | null>(null);
  const { canMutate, reason: offline } = useCanMutate();

  const { anchor } = thread;
  // A range that starts on the old side has no first line in the new file.
  const live = anchor.kind === "line" && anchor.side === "RIGHT" && anchor.startSide !== "LEFT";
  const access = useHeadAccess(owner, repo, number, open && live && !resolved);
  const current = thread.root.fetched_for === pr.head.sha;
  const failed = useCurrentComments(open && live && !resolved && !current);

  const blocks = parseSuggestions(comment.body);
  const index = Math.max(
    0,
    blocks.findIndex((lines) => lines.join("\n") === code),
  );
  const lines = blocks[index] ?? code.split("\n");
  const before =
    anchor.kind === "line" ? linesInAnchor(fileLines(file(thread.path)).hunks, anchor) : [];

  const suggestion: Suggestion | null = live
    ? {
        id: `${comment.id}:${index}`,
        path: thread.path,
        author: comment.user?.login ?? null,
        headSha: pr.head.sha,
        startLine: anchor.startLine ?? anchor.line,
        endLine: anchor.line,
        lines,
      }
    : null;
  const inBatch = !!suggestion && batch.some((s) => s.id === suggestion.id);

  const why = !open
    ? null
    : anchor.kind === "outdated"
      ? "Outdated: these lines have changed since."
      : !live
        ? "Only suggestions on the new version of a file can be committed."
        : resolved
          ? null
          : (offline ??
            access.reason ??
            (current
              ? null
              : failed
                ? "Couldn't check these lines against the latest commit. Reload the page to try again."
                : "Checking these lines against the latest commit."));

  return (
    <div className="my-2 overflow-hidden rounded-lg border border-border bg-background not-prose">
      <div className="flex h-8 items-center border-b border-border bg-muted px-3 text-caption text-muted-foreground">
        Suggested change
      </div>
      <div className="overflow-x-auto py-1 font-mono text-code">
        {before.map((line, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: lines of fixed text
          <SuggestionLine key={`-${i}`} kind="del" text={line} />
        ))}
        {lines.map((line, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: lines of fixed text
          <SuggestionLine key={`+${i}`} kind="add" text={line} />
        ))}
        {lines.length === 0 && before.length === 0 && (
          <p className="px-3 font-sans text-caption text-muted-foreground">Delete these lines.</p>
        )}
      </div>
      {open && !resolved && (
        <div className="flex flex-wrap items-center gap-1.5 border-t border-border px-2 py-1.5">
          {suggestion && (
            <>
              <Button
                size="xs"
                variant="outline"
                disabled={!canMutate || !access.writable || !current}
                onClick={() => setCommitting(suggestion)}
              >
                <Check data-icon="inline-start" />
                Commit suggestion
              </Button>
              <Button
                size="xs"
                variant="ghost"
                disabled={!(access.writable && current) && !inBatch}
                onClick={() => toggle(owner, repo, number, suggestion)}
                aria-pressed={inBatch}
              >
                {inBatch ? (
                  <ListX data-icon="inline-start" />
                ) : (
                  <ListPlus data-icon="inline-start" />
                )}
                {inBatch ? "Remove from batch" : "Add to batch"}
              </Button>
            </>
          )}
          {why && <span className="px-1 text-caption text-muted-foreground">{why}</span>}
        </div>
      )}
      {committing && (
        <CommitSuggestionsDialog
          suggestions={[committing]}
          onClose={() => setCommitting(null)}
          onCommitted={() => {
            // The batch now: a push while committing clears it, and toggling would add.
            const now = useSuggestionBatchStore.getState().byPr[draftPage(owner, repo, number)];
            if (now?.some((s) => s.id === committing.id)) toggle(owner, repo, number, committing);
          }}
        />
      )}
    </div>
  );
}

/**
 * While `stale`, the comments' lines belong to an older head than the one we
 * know, so ask for them again. Returns whether that failed.
 */
function useCurrentComments(stale: boolean): boolean {
  const { owner, repo, number } = useReviewPage();
  const { isFetching, isError, refetch } = usePrReviewComments(owner, repo, number);
  useEffect(() => {
    if (stale && !isFetching && !isError) void refetch({ cancelRefetch: false });
  }, [stale, isFetching, isError, refetch]);
  return stale && isError && !isFetching;
}

function SuggestionLine({ kind, text }: { kind: "add" | "del"; text: string }) {
  return (
    <div className={kind === "add" ? "diff-line-add" : "diff-line-del"}>
      <span className="inline-block w-6 select-none text-center text-muted-foreground">
        {kind === "add" ? "+" : "−"}
      </span>
      <span className="whitespace-pre-wrap [overflow-wrap:anywhere]">{text || " "}</span>
    </div>
  );
}

/** Commit one or several suggestions as one commit, with an editable message. */
export function CommitSuggestionsDialog({
  suggestions: picked,
  onClose,
  onCommitted,
}: {
  suggestions: Suggestion[];
  onClose: () => void;
  onCommitted: () => void;
}) {
  const { owner, repo, pr, me } = useReviewPage();
  const id = useId();
  // Fixed while open: what was read is what gets committed.
  const [suggestions] = useState(picked);
  const [message, setMessage] = useState(() => suggestionMessage(suggestions, me?.login));
  const commit = useCommitSuggestions(owner, repo, pr);
  const { canMutate, reason } = useCanMutate();
  const paths = [...new Set(suggestions.map((s) => s.path))];
  const one = suggestions.length === 1;

  function submit() {
    if (!message.headline.trim() || commit.isPending || !canMutate) return;
    commit.mutate(
      { suggestions, headline: message.headline.trim(), body: message.body.trim() },
      {
        onSuccess: () => {
          onCommitted();
          onClose();
          toast.success(
            one ? "Suggestion committed" : `${suggestions.length} suggestions committed`,
          );
        },
      },
    );
  }

  return (
    <Dialog open onOpenChange={(next) => !next && !commit.isPending && onClose()}>
      <DialogContent>
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <DialogHeader>
            <DialogTitle>
              {one ? "Commit suggestion" : `Commit ${suggestions.length} suggestions`}
            </DialogTitle>
            <DialogDescription>
              Adds one commit to <span className="font-mono">{pr.head.ref}</span>, changing{" "}
              {paths.length === 1 ? (
                <span className="font-mono [overflow-wrap:anywhere]">{paths[0]}</span>
              ) : (
                `${paths.length} files`
              )}
              .
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-headline`}>Commit message</Label>
            <Input
              id={`${id}-headline`}
              value={message.headline}
              onChange={(e) => setMessage({ ...message, headline: e.target.value })}
              autoFocus
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-body`}>Description</Label>
            <Textarea
              id={`${id}-body`}
              rows={3}
              value={message.body}
              onChange={(e) => setMessage({ ...message, body: e.target.value })}
            />
          </div>
          {commit.isError && (
            <p role="alert" className="text-caption text-destructive">
              {commitFailure(commit.error)}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose} disabled={commit.isPending}>
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={commit.isPending || !canMutate || !message.headline.trim()}
              title={reason}
            >
              {commit.isPending ? "Committing…" : "Commit"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function commitFailure(error: unknown): string {
  if (error instanceof SuggestionError) return error.message;
  const text = describeError(error);
  // `expectedHeadOid` no longer matches: someone pushed first.
  if (/expected.*(head|oid|branch)|STALE_DATA|to point to/i.test(text))
    return "Someone pushed to the branch first, so nothing was committed. Close this, check the new changes, and try again.";
  return `Nothing was committed. ${text}`;
}
