import { Link } from "@tanstack/react-router";
import { ArrowLeft, ArrowRight, Copy, GitBranch, Lock, Pencil } from "lucide-react";
import { useState } from "react";
import { copyText } from "@/app/components/repo/downloads";
import { RefPicker } from "@/app/components/repo/RefPicker";
import { Button } from "@/app/components/ui/button";
import { ConfirmDialog } from "@/app/components/ui/confirm-dialog";
import { Input } from "@/app/components/ui/input";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/app/components/ui/tooltip";
import { ProfileLink } from "@/app/components/user/ProfileLink";
import { PrActions } from "@/app/features/pulls/components/PrActions";
import { MERGE_BOX_ID } from "@/app/features/pulls/components/PrMergeBox";
import { PrStatePill } from "@/app/features/pulls/components/PrStatePill";
import { TipButton } from "@/app/features/pulls/components/TipButton";
import { toastFailure, useUpdatePr } from "@/app/features/pulls/hooks";
import { toUiState } from "@/app/features/pulls/lib/prStatus";
import type { PullRequest } from "@/app/features/pulls/schemas";
import { useMergeState } from "@/app/features/pulls/useMergeState";
import { usePrAccess } from "@/app/features/pulls/usePrAccess";
import { cn } from "@/app/lib/cn";
import { formatFullDate, formatRelativeTime } from "@/app/lib/time";

type Props = { owner: string; repo: string; pr: PullRequest };

export function PrHeader({ owner, repo, pr }: Props) {
  const state = toUiState(pr);
  const { canEdit } = usePrAccess(owner, repo, pr);
  const [editing, setEditing] = useState(false);
  const verb = state === "merged" ? "merged" : state === "closed" ? "closed" : "opened";
  const actor = state === "merged" ? (pr.merged_by ?? pr.user) : pr.user;
  const actionAt =
    state === "merged"
      ? (pr.merged_at ?? pr.closed_at ?? pr.updated_at)
      : state === "closed"
        ? (pr.closed_at ?? pr.updated_at)
        : pr.created_at;

  return (
    <div>
      <Link
        to="/$owner/$repo/pulls"
        params={{ owner, repo }}
        className={cn(
          "mb-3 inline-flex items-center gap-1.5 rounded-sm px-1.5 py-1 -ml-1.5",
          "text-caption text-muted-foreground outline-none transition-colors",
          "hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring",
        )}
      >
        <ArrowLeft className="size-3" strokeWidth={2.25} />
        <span>All pull requests</span>
      </Link>

      {editing ? (
        <TitleEditor owner={owner} repo={repo} pr={pr} onDone={() => setEditing(false)} />
      ) : (
        <div className="flex items-start gap-2">
          <h1 className="min-w-0 text-heading font-[475] tracking-tight break-words text-foreground">
            {pr.title}
          </h1>
          <div className="flex shrink-0 items-center gap-0.5">
            {canEdit && (
              <TipButton
                icon={Pencil}
                label="Edit title"
                size="icon-sm"
                onClick={() => setEditing(true)}
              />
            )}
            <PrActions owner={owner} repo={repo} pr={pr} />
          </div>
        </div>
      )}

      <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1.5 text-caption text-muted-foreground">
        <PrStatePill state={state} />
        <span className="font-mono">#{pr.number}</span>
        <span>
          {state === "closed" ? (
            "Closed"
          ) : (
            <>
              <ProfileLink login={actor?.login ?? "ghost"} className="font-medium text-foreground">
                {actor?.login ?? "ghost"}
              </ProfileLink>{" "}
              {verb}
            </>
          )}{" "}
          <time dateTime={actionAt} title={formatFullDate(actionAt)}>
            {formatRelativeTime(actionAt)}
          </time>
        </span>
        <Branches owner={owner} repo={repo} pr={pr} canEdit={canEdit && pr.state === "open"} />
        {pr.locked && (
          <span className="inline-flex items-center gap-1">
            <Lock className="size-3" aria-hidden />
            Conversation locked
            {pr.active_lock_reason ? ` as ${pr.active_lock_reason}` : ""}
          </span>
        )}
        {pr.state === "open" && <MergeSummary owner={owner} repo={repo} pr={pr} />}
      </div>
    </div>
  );
}

function TitleEditor({ owner, repo, pr, onDone }: Props & { onDone: () => void }) {
  const [title, setTitle] = useState(pr.title);
  const update = useUpdatePr(owner, repo, pr.number);
  const next = title.trim();

  return (
    <form
      className="flex flex-wrap items-center gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (!next) return;
        if (next === pr.title) return onDone();
        // The typed title stays here until GitHub has it.
        update.mutate(
          { title: next },
          {
            onSuccess: onDone,
            onError: (error) => toastFailure("Couldn't save the title", error),
          },
        );
      }}
    >
      <Input
        autoFocus
        aria-label="Title"
        value={title}
        onChange={(event) => setTitle(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== "Escape") return;
          event.stopPropagation();
          onDone();
        }}
        className="h-9 min-w-56 flex-1 text-body-lg"
      />
      <Button type="submit" size="sm" disabled={!next || update.isPending}>
        Save
      </Button>
      <Button size="sm" variant="ghost" disabled={update.isPending} onClick={onDone}>
        Cancel
      </Button>
    </form>
  );
}

function Branches({ owner, repo, pr, canEdit }: Props & { canEdit: boolean }) {
  const [nextBase, setNextBase] = useState<string>();
  const update = useUpdatePr(owner, repo, pr.number);
  const fork = pr.head.repo?.full_name !== pr.base.repo?.full_name;
  const head = fork ? pr.head.label : pr.head.ref;

  return (
    <span className="inline-flex min-w-0 max-w-full items-center gap-1 font-mono">
      <GitBranch className="size-3 shrink-0 opacity-60" aria-hidden />
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            aria-label={`Copy the branch name ${pr.head.ref}`}
            onClick={() => void copyText(pr.head.ref, "Branch name")}
            className="group/branch inline-flex min-w-0 items-center gap-1 rounded-sm outline-none hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring"
          >
            <span className="min-w-0 truncate">{head}</span>
            <Copy className="size-3 shrink-0 opacity-60" aria-hidden />
          </button>
        </TooltipTrigger>
        <TooltipContent className="max-w-96 break-all">Copy {pr.head.ref}</TooltipContent>
      </Tooltip>
      <ArrowRight className="size-3 shrink-0 opacity-60" aria-label="into" />
      {canEdit ? (
        <RefPicker
          owner={owner}
          repo={repo}
          value={pr.base.ref}
          defaultBranch={undefined}
          kinds={["branch"]}
          onChange={(ref) => ref !== pr.base.ref && setNextBase(ref)}
          className="h-6 max-w-40 shrink-0 px-1.5 text-caption"
        />
      ) : (
        <span className="max-w-40 shrink-0 truncate">{pr.base.ref}</span>
      )}
      <ConfirmDialog
        open={nextBase !== undefined}
        onOpenChange={(open) => !open && setNextBase(undefined)}
        title="Change the base branch?"
        description={
          <>
            This pull request will merge into <span className="font-mono">{nextBase}</span> instead
            of <span className="font-mono">{pr.base.ref}</span>. Its commits and changed files are
            compared again, and some review comments can become outdated.
          </>
        }
        confirmLabel="Change base"
        onConfirm={() => update.mutateAsync({ base: nextBase })}
      />
    </span>
  );
}

const TONE = {
  ready: "bg-(--color-success)",
  blocked: "bg-destructive",
  waiting: "bg-(--color-warning)",
  quiet: "bg-(--color-fg-faint)",
} as const;

/** Whether it can merge, at the top as well: the box that merges it is below the conversation. */
function MergeSummary({ owner, repo, pr }: Props) {
  const { verdict } = useMergeState(owner, repo, pr);
  return (
    <Link
      to="/$owner/$repo/pull/$number"
      params={{ owner, repo, number: pr.number }}
      hash={MERGE_BOX_ID}
      className="inline-flex items-center gap-1.5 rounded-sm outline-none hover:text-foreground hover:underline focus-visible:ring-1 focus-visible:ring-ring"
      onClick={(event) => {
        const box = event.currentTarget
          .closest("[data-pr-shell]")
          ?.querySelector(`#${MERGE_BOX_ID}`);
        // Already on the conversation: the same hash twice wouldn't move anything.
        box?.scrollIntoView({ block: "center" });
      }}
    >
      <span className={cn("size-1.5 rounded-full", TONE[verdict.tone])} aria-hidden />
      {verdict.title}
    </Link>
  );
}
