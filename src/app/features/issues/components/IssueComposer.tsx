import { CheckCircle2, ChevronDown, CircleDot, Lock } from "lucide-react";
import { type Ref, useImperativeHandle, useRef, useState } from "react";
import { Button } from "@/app/components/ui/button";
import { ComposeBox, type ComposeBoxHandle } from "@/app/components/ui/ComposeBox";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/app/components/ui/dropdown-menu";
import { DuplicateDialog } from "@/app/features/issues/components/IssueDialogs";
import { IssueStateIcon } from "@/app/features/issues/components/IssueStateIcon";
import {
  type CloseReason,
  useCreateIssueComment,
  useUpdateIssueState,
} from "@/app/features/issues/hooks";
import { quoted } from "@/app/features/issues/quote";
import type { RepoIssue } from "@/app/features/issues/schemas";
import type { MentionUser } from "@/app/hooks/useMentionSearch";
import { useCanMutate } from "@/app/lib/connectivity";
import { draftKey, draftPage, sentDraft, useDraft } from "@/app/stores/drafts";

export type IssueComposerHandle = {
  /** Add this text to the comment as a quote and put the caret after it. */
  quote: (body: string) => void;
};

type Me = { id: number; login: string; avatar_url: string } | undefined;

/** Comment, close or reopen, or a comment and either of those in one step. */
export function IssueComposer({
  owner,
  repo,
  issue,
  me,
  participants,
  canClose,
  canReopen,
  readOnlyReason,
  ref,
}: {
  owner: string;
  repo: string;
  issue: RepoIssue;
  me: Me;
  participants: MentionUser[];
  canClose: boolean;
  canReopen: boolean;
  /** Why the viewer can't comment here. */
  readOnlyReason?: string;
  ref?: Ref<IssueComposerHandle>;
}) {
  const key = draftKey(draftPage(owner, repo, issue.number), "comment");
  const [body, setBody] = useDraft(key);
  const box = useRef<ComposeBoxHandle>(null);
  const comment = useCreateIssueComment(owner, repo, me);
  const updateState = useUpdateIssueState(owner, repo);
  const { canMutate, reason: offline } = useCanMutate();
  const [duplicate, setDuplicate] = useState(false);
  const hasText = !!body.trim();
  const isOpen = issue.state === "open";
  const busy = comment.isPending || updateState.isPending;

  useImperativeHandle(ref, () => ({
    quote: (text) => {
      setBody(body.trim() ? `${body.trimEnd()}\n\n${quoted(text)}` : quoted(text));
      // After the new text is in the box, so the caret lands at its end.
      requestAnimationFrame(() => box.current?.focus());
    },
  }));

  const post = () =>
    comment.mutateAsync({
      issueNumber: issue.number,
      body: body.trim(),
      draft: sentDraft(key, body),
    });

  const submit = () => {
    if (hasText && !busy) void post().catch(() => {});
  };

  const setState = async (
    change: { reason: CloseReason; duplicateOf?: { id: string; number: number } } | null,
  ) => {
    if (hasText) {
      try {
        await post();
      } catch {
        // The hook said so and kept the text. The issue stays as it was.
        return;
      }
    }
    updateState.mutate({
      issueNumber: issue.number,
      nextState: change ? "closed" : "open",
      ...change,
    });
  };

  if (readOnlyReason)
    return (
      <p className="flex items-center gap-2 rounded-lg bg-muted px-4 py-3 text-ui text-muted-foreground">
        <Lock className="size-3.5 shrink-0" aria-hidden />
        {readOnlyReason}
      </p>
    );

  const stateButton = isOpen
    ? canClose && (
        <div className="flex items-center gap-px">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={!canMutate || busy}
            title={offline}
            onClick={() => void setState({ reason: "completed" })}
            className="rounded-r-none"
          >
            <CheckCircle2 data-icon="inline-start" />
            {hasText ? "Close with comment" : "Close issue"}
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="secondary"
                size="icon-sm"
                aria-label="Choose why it's closed"
                disabled={!canMutate || busy}
                className="rounded-l-none"
              >
                <ChevronDown />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-56">
              {(
                [
                  ["completed", "Close as completed", "Done, closed, fixed, resolved"],
                  ["not_planned", "Close as not planned", "Won't fix, can't repro, stale"],
                  ["duplicate", "Close as duplicate…", "Another issue covers this"],
                ] as const
              ).map(([reason, label, hint]) => (
                <DropdownMenuItem
                  key={reason}
                  onSelect={() =>
                    reason === "duplicate" ? setDuplicate(true) : void setState({ reason })
                  }
                >
                  <IssueStateIcon state="closed" reason={reason} className="self-start" />
                  <span className="flex flex-col">
                    {label}
                    <span className="text-caption text-muted-foreground">{hint}</span>
                  </span>
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      )
    : canReopen && (
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={!canMutate || busy}
          title={offline}
          onClick={() => void setState(null)}
        >
          <CircleDot data-icon="inline-start" />
          {hasText ? "Reopen with comment" : "Reopen issue"}
        </Button>
      );

  return (
    <>
      <ComposeBox
        handle={box}
        owner={owner}
        repo={repo}
        value={body}
        onChange={setBody}
        onSubmit={submit}
        submitLabel="Comment"
        submitDisabled={!hasText || busy}
        submitPending={comment.isPending}
        placeholder="Leave a comment"
        label="Comment"
        rows={4}
        participants={participants}
        actions={stateButton}
      />
      <DuplicateDialog
        owner={owner}
        repo={repo}
        number={issue.number}
        open={duplicate}
        onOpenChange={setDuplicate}
        onPick={(item) =>
          void setState({
            reason: "duplicate",
            duplicateOf: { id: item.id, number: item.number },
          })
        }
      />
    </>
  );
}
