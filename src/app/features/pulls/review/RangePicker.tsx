import { Check, ChevronDown, GitCommitHorizontal } from "lucide-react";
import { type ReactNode, useState } from "react";
import { ErrorState } from "@/app/components/PageState";
import { Button } from "@/app/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/app/components/ui/popover";
import { Skeleton } from "@/app/components/ui/skeleton";
import { type PrCommit, usePrCommits } from "@/app/features/pulls/hooks";
import { cn } from "@/app/lib/cn";
import { formatRelativeTime } from "@/app/lib/time";
import type { CommitRange } from "./data";

/** The commits a range covers, by position in the pull request's list. */
export function commitSpan(
  commits: PrCommit[],
  range: CommitRange,
): { from: number; to: number } | null {
  const to = commits.findIndex((c) => c.sha === range.head);
  const from = commits.findIndex((c) => c.parents?.[0]?.sha === range.base);
  return to >= 0 && from >= 0 && from <= to ? { from, to } : null;
}

/** Diff of commits `from`..`to`: it starts at the first one's parent. */
export function rangeOf(commits: PrCommit[], from: number, to: number): CommitRange | null {
  const base = commits[Math.min(from, to)]?.parents?.[0]?.sha;
  const head = commits[Math.max(from, to)]?.sha;
  return base && head ? { base, head } : null;
}

const subject = (c: PrCommit) => c.commit.message.split("\n", 1)[0]!;
const short = (sha: string) => sha.slice(0, 7);

/** Which commits the diff covers: all, those since your review, or a pick. */
export function RangePicker({
  owner,
  repo,
  number,
  range,
  reviewedSha,
  headSha,
  onChange,
}: {
  owner: string;
  repo: string;
  number: number;
  range: CommitRange | null;
  /** The commit your last review was on, if you reviewed. */
  reviewedSha: string | undefined;
  headSha: string;
  onChange: (range: CommitRange | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const [anchor, setAnchor] = useState<number | null>(null);
  const query = usePrCommits(owner, repo, number);
  const commits = query.data ?? [];
  const sinceReview = !!range && range.base === reviewedSha && range.head === headSha;
  const span = range && !sinceReview ? commitSpan(commits, range) : null;
  const label = !range
    ? "All changes"
    : sinceReview
      ? "Since your review"
      : span && span.from === span.to
        ? short(range.head)
        : span
          ? `${span.to - span.from + 1} commits`
          : `${short(range.base)}..${short(range.head)}`;

  function pick(next: CommitRange | null) {
    onChange(next);
    setOpen(false);
  }

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        setAnchor(null);
      }}
    >
      <PopoverTrigger asChild>
        <Button
          variant={range ? "secondary" : "ghost"}
          size="xs"
          className="min-w-0 shrink"
          aria-label={`Showing: ${label}. Choose commits`}
        >
          <span className="truncate">{label}</span>
          <ChevronDown data-icon="inline-end" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="flex max-h-[min(28rem,var(--radix-popover-content-available-height))] w-[min(360px,calc(100vw-16px))] flex-col gap-0 p-1"
      >
        <Row selected={!range} onClick={() => pick(null)} title="All changes" />
        {reviewedSha && (
          <Row
            selected={sinceReview}
            disabled={reviewedSha === headSha}
            onClick={() => pick({ base: reviewedSha, head: headSha })}
            title="Since your last review"
            hint={reviewedSha === headSha ? "No new commits" : undefined}
          />
        )}
        <div className="flex items-baseline justify-between gap-2 border-t border-border px-2 pt-2 pb-1 mt-1">
          <span className="text-caption font-medium text-muted-foreground">Commits</span>
          <span className="text-caption text-muted-foreground">
            {anchor === null ? "Shift-click for a range" : "Pick the other end"}
          </span>
        </div>
        <div className="min-h-0 overflow-y-auto">
          {query.isError ? (
            <ErrorState
              className="py-4"
              title="Couldn't load the commits"
              error={query.error}
              onRetry={() => void query.refetch()}
            />
          ) : query.isPending ? (
            <div className="flex flex-col gap-2 p-2">
              <Skeleton className="h-8" />
              <Skeleton className="h-8" />
            </div>
          ) : (
            commits.map((c, i) => (
              <Row
                key={c.sha}
                selected={!!span && i >= span.from && i <= span.to}
                marked={anchor === i}
                disabled={!c.parents?.length}
                onClick={(e) => {
                  if (e.shiftKey && anchor === null && !span) {
                    setAnchor(i);
                    return;
                  }
                  const from = anchor ?? (e.shiftKey ? span!.from : i);
                  pick(rangeOf(commits, from, i));
                }}
                title={subject(c)}
                hint={
                  <>
                    <span className="font-mono">{short(c.sha)}</span>
                    {c.commit.author?.date && ` · ${formatRelativeTime(c.commit.author.date)}`}
                  </>
                }
                action={
                  // Touch has no shift key, so a range can also start here.
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    className="mr-1 text-muted-foreground"
                    aria-label={`Start a range at ${short(c.sha)}`}
                    title="Start a range here"
                    aria-pressed={anchor === i}
                    onClick={() => setAnchor(anchor === i ? null : i)}
                  >
                    <GitCommitHorizontal />
                  </Button>
                }
              />
            ))
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}

function Row({
  selected,
  marked,
  disabled,
  onClick,
  title,
  hint,
  action,
}: {
  selected: boolean;
  marked?: boolean;
  disabled?: boolean;
  onClick: (e: React.MouseEvent) => void;
  title: string;
  hint?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div
      className={cn(
        "flex items-center rounded-lg",
        marked ? "bg-accent" : !disabled && "hover:bg-muted",
      )}
    >
      <button
        type="button"
        disabled={disabled}
        onClick={onClick}
        aria-pressed={selected}
        className="flex min-w-0 flex-1 items-center gap-2 rounded-lg px-2 py-1.5 text-left text-ui outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:text-muted-foreground"
      >
        <Check className={cn("size-3.5 shrink-0", !selected && "invisible")} aria-hidden />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate">{title}</span>
          {hint && <span className="text-caption text-muted-foreground">{hint}</span>}
        </span>
      </button>
      {action}
    </div>
  );
}
