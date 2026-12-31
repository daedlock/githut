import { Link } from "@tanstack/react-router";
import {
  CircleCheck,
  CircleDashed,
  CircleX,
  GitMergeConflict,
  type LucideIcon,
  MessageSquare,
  Users,
} from "lucide-react";
import { RepoMark } from "@/app/components/shell/RepoMark";
import type { DashboardItem, WorkMeta } from "@/app/features/dashboard/hooks";
import { IssueStateIcon } from "@/app/features/issues/components/IssueStateIcon";
import { LabelPill } from "@/app/features/issues/components/LabelPill";
import { CheckGlyph } from "@/app/features/pulls/components/CheckGlyph";
import { PrStateIcon } from "@/app/features/pulls/components/PrStatePill";
import { summaryState, summaryTitle } from "@/app/features/pulls/lib/checkSummary";
import { toUiState } from "@/app/features/pulls/lib/prStatus";
import { cn } from "@/app/lib/cn";
import { formatRelativeTime } from "@/app/lib/time";

const REVIEW: Record<string, { Icon: LucideIcon; tone: string; text: string }> = {
  approved: { Icon: CircleCheck, tone: "text-(--color-success)", text: "Approved" },
  changes_requested: { Icon: CircleX, tone: "text-(--color-danger)", text: "Changes requested" },
  review_required: { Icon: CircleDashed, tone: "", text: "Review required" },
};

/** A pull request or issue from any repository, laid out like the list rows. */
export function DashRow({
  item,
  meta,
  showAuthor = true,
}: {
  item: DashboardItem;
  meta?: WorkMeta;
  showAuthor?: boolean;
}) {
  const { owner, repo } = item.ownerRepo;
  const checks = meta && summaryState(meta.checks);
  const review = item.state === "open" && meta?.reviewDecision && REVIEW[meta.reviewDecision];
  return (
    <div
      data-live-item={item.id}
      className="relative flex items-start gap-3 rounded-lg px-4 py-2.5 transition-colors hover:bg-muted"
    >
      <span className="mt-0.5 shrink-0">
        {item.isPr ? (
          <PrStateIcon
            state={toUiState({
              state: item.state,
              draft: item.draft ?? false,
              merged: !!item.pull_request?.merged_at,
            })}
            size={4}
          />
        ) : (
          <IssueStateIcon state={item.state} />
        )}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
          <Link
            to={item.isPr ? "/$owner/$repo/pull/$number" : "/$owner/$repo/issues/$number"}
            params={{ owner, repo, number: item.number }}
            data-keyboard-list-item
            className={cn(
              "min-w-0 text-body font-[475] text-foreground outline-none [overflow-wrap:anywhere]",
              "after:absolute after:inset-0 after:z-10 after:rounded-lg after:content-['']",
              "focus-visible:after:ring-1 focus-visible:after:ring-ring",
            )}
          >
            {item.title}
          </Link>
          {checks && (
            <Link
              to="/$owner/$repo/pull/$number/checks"
              params={{ owner, repo, number: item.number }}
              aria-label={summaryTitle(meta.checks)}
              title={summaryTitle(meta.checks)}
              className="relative z-20 shrink-0 self-center rounded-sm outline-none focus-visible:ring-1 focus-visible:ring-ring"
            >
              <CheckGlyph bucket={checks} />
            </Link>
          )}
          {item.labels.map((label) => (
            <LabelPill key={label.id} label={label} size="xs" />
          ))}
        </div>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-ui text-muted-foreground">
          <span className="flex min-w-0 items-center gap-1.5">
            <RepoMark repo={`${owner}/${repo}`} />
            <span className="truncate font-mono">
              {owner}/{repo}#{item.number}
            </span>
          </span>
          <span>
            {showAuthor && item.user && `${item.user.login} · `}
            updated <time dateTime={item.updated_at}>{formatRelativeTime(item.updated_at)}</time>
          </span>
          {item.comments > 0 && (
            <span className="inline-flex items-center gap-1 text-caption tabular-nums">
              <MessageSquare className="size-3" aria-hidden />
              {item.comments}
              <span className="sr-only">{item.comments === 1 ? "comment" : "comments"}</span>
            </span>
          )}
          {review && (
            <span className={cn("inline-flex items-center gap-1 text-caption", review.tone)}>
              <review.Icon className="size-3" aria-hidden />
              {review.text}
            </span>
          )}
          {meta?.conflicting && (
            <span className="inline-flex items-center gap-1 text-caption text-(--color-warning)">
              <GitMergeConflict className="size-3" aria-hidden />
              Conflicts
            </span>
          )}
          {!!meta?.teams.length && (
            <span className="inline-flex items-center gap-1 text-caption">
              <Users className="size-3" aria-hidden />
              Asked of {meta.teams.join(", ")}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
