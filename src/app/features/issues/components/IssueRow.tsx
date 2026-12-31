import { useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Flag, ListTree, MessageSquare } from "lucide-react";
import { Avatar } from "@/app/components/ui/avatar";
import { ProfileLink } from "@/app/components/user/ProfileLink";
import { IssueStateIcon } from "@/app/features/issues/components/IssueStateIcon";
import { IssueTypeDot } from "@/app/features/issues/components/IssueTypeDot";
import { LabelPill } from "@/app/features/issues/components/LabelPill";
import { issueCommentsQueryOptions, issueDetailQueryOptions } from "@/app/features/issues/hooks";
import type { RepoIssue } from "@/app/features/issues/schemas";
import { REACTION_CONTENTS, REACTION_EMOJIS, reactionsHaveAny } from "@/app/features/issues/utils";
import { BulkRowCheckbox, useBulkRow } from "@/app/features/repo/components/BulkSelection";
import { cn } from "@/app/lib/cn";
import { formatRelativeTime } from "@/app/lib/time";

/** Past this many the row says "+2"; the title matters more than every label. */
const MAX_LABELS = 4;
/** Hovering the same row again soon asks nothing new. */
const PREFETCH_STALE = 30_000;

export function IssueRow({
  issue,
  owner,
  repo,
}: {
  issue: RepoIssue;
  owner: string;
  repo: string;
}) {
  const qc = useQueryClient();
  const bulk = useBulkRow(issue.number);
  const prefetch = () => {
    const { number } = issue;
    void qc.prefetchQuery({
      ...issueDetailQueryOptions(owner, repo, number),
      staleTime: PREFETCH_STALE,
    });
    if (issue.comments)
      void qc.prefetchQuery({
        ...issueCommentsQueryOptions(owner, repo, number),
        staleTime: PREFETCH_STALE,
      });
  };

  const isOpen = issue.state === "open";
  const timeAt = isOpen ? issue.created_at : (issue.closed_at ?? issue.updated_at);
  const hiddenLabels = issue.labels.slice(MAX_LABELS);
  const subIssues = issue.sub_issues_summary;

  return (
    <div
      data-live-item={`issue-${issue.id}`}
      {...bulk?.rowProps}
      className={bulk?.className ?? "group relative rounded-lg transition-colors hover:bg-muted"}
    >
      {bulk && <BulkRowCheckbox number={issue.number} label={`Select issue #${issue.number}`} />}
      <div
        className={cn(
          "flex w-full items-start gap-3 py-2.5 text-left",
          bulk ? "pr-4 pl-10" : "px-4",
        )}
      >
        <div className="mt-0.5 flex-shrink-0">
          <IssueStateIcon state={issue.state} reason={issue.state_reason} />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
            <Link
              to="/$owner/$repo/issues/$number"
              params={{ owner, repo, number: issue.number }}
              aria-label={`Open issue #${issue.number}: ${issue.title}`}
              data-keyboard-list-item
              onMouseEnter={prefetch}
              onFocus={prefetch}
              className={cn(
                "min-w-0 text-body font-[475] text-foreground outline-none [overflow-wrap:anywhere]",
                "after:absolute after:inset-0 after:z-10 after:rounded-lg after:content-['']",
                "focus-visible:after:ring-1 focus-visible:after:ring-ring",
              )}
            >
              {issue.title}
            </Link>
            {issue.labels.slice(0, MAX_LABELS).map((label) => (
              <LabelPill
                key={label.id}
                label={label}
                size="xs"
                className="relative z-20 max-w-48 truncate"
              />
            ))}
            {hiddenLabels.length > 0 && (
              <span
                className="relative z-20 text-micro text-muted-foreground"
                title={hiddenLabels.map((label) => label.name).join(", ")}
              >
                +{hiddenLabels.length}
              </span>
            )}
          </div>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-ui text-muted-foreground">
            <span>
              <span className="font-mono">#{issue.number}</span>
              {" · "}
              {isOpen ? "opened" : "closed"} {formatRelativeTime(timeAt)}
              {" by "}
              <ProfileLink login={issue.user.login} className="relative z-20 text-muted-foreground">
                {issue.user.login}
              </ProfileLink>
            </span>
            {issue.type && (
              <span className="inline-flex items-center gap-1.5 text-caption">
                <IssueTypeDot color={issue.type.color} />
                {issue.type.name}
              </span>
            )}
            {issue.milestone && (
              <span className="inline-flex min-w-0 max-w-48 items-center gap-1 text-caption">
                <Flag className="size-3 shrink-0" aria-hidden />
                <span className="sr-only">Milestone</span>
                <span className="truncate">{issue.milestone.title}</span>
              </span>
            )}
            {!!subIssues?.total && (
              <span className="inline-flex items-center gap-1 text-caption tabular-nums">
                <ListTree className="size-3" aria-hidden />
                {subIssues.completed}/{subIssues.total}
                <span className="sr-only">sub-issues done</span>
              </span>
            )}
            {issue.comments > 0 && (
              <span className="inline-flex items-center gap-1 text-caption tabular-nums">
                <MessageSquare className="size-3" aria-hidden />
                {issue.comments}
                <span className="sr-only">{issue.comments === 1 ? "comment" : "comments"}</span>
              </span>
            )}
            {reactionsHaveAny(issue.reactions) && (
              <span className="inline-flex items-center gap-2 text-caption tabular-nums">
                {REACTION_CONTENTS.filter((k) => (issue.reactions[k] ?? 0) > 0)
                  .slice(0, 3)
                  .map((k) => (
                    <span key={k}>
                      {REACTION_EMOJIS[k]} {issue.reactions[k]}
                    </span>
                  ))}
              </span>
            )}
            {issue.assignees.length > 0 && (
              <span className="inline-flex items-center">
                {issue.assignees.slice(0, 3).map((a) => (
                  <Avatar
                    key={a.login}
                    login={a.login}
                    avatarUrl={a.avatar_url}
                    size="sm"
                    className="-ml-1 first:ml-0 ring-1 ring-background"
                  />
                ))}
                {issue.assignees.length > 3 && (
                  <span className="ml-1 text-caption">+{issue.assignees.length - 3}</span>
                )}
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
