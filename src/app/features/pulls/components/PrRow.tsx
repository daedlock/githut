import { Link } from "@tanstack/react-router";
import { CircleCheck, CircleDashed, CircleX, GitMergeConflict, MessageSquare } from "lucide-react";
import { useState } from "react";
import { Avatar } from "@/app/components/ui/avatar";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "@/app/components/ui/hover-card";
import { Skeleton, SkeletonGroup } from "@/app/components/ui/skeleton";
import { ProfileLink } from "@/app/components/user/ProfileLink";
import { LabelPill } from "@/app/features/issues/components/LabelPill";
import { CheckGlyph } from "@/app/features/pulls/components/CheckGlyph";
import { PrStateIcon } from "@/app/features/pulls/components/PrStatePill";
import type { PrListItem } from "@/app/features/pulls/hooks";
import type { TreePosition } from "@/app/features/pulls/lib/buildPrTree";
import {
  type CheckSummary,
  summaryCounts,
  summaryState,
  summaryTitle,
} from "@/app/features/pulls/lib/checkSummary";
import { toUiState } from "@/app/features/pulls/lib/prStatus";
import type { ReviewDecision } from "@/app/features/pulls/lib/reviewDecision";
import { type PrRowMeta, usePrCheckContexts } from "@/app/features/pulls/listMeta";
import { BulkRowCheckbox, useBulkRow } from "@/app/features/repo/components/BulkSelection";
import { cn } from "@/app/lib/cn";
import { describeError } from "@/app/lib/github/errors";
import { rewriteGithubUrl } from "@/app/lib/githubUrl";
import { formatRelativeTime } from "@/app/lib/time";

// ─── PrRow ─────────────────────────────────────────────────────────────────
//
// The issue row's two lines, plus what matters for a pull request: checks,
// the review decision and conflicts.
//
// The title link is stretched across the row with a pseudo-element. Keeping
// the author link as its sibling avoids invalid nested anchors while retaining
// native link behavior (keyboard focus, context menus, and modifier-clicks).

export type PrRowProps = {
  owner: string;
  repo: string;
  pr: PrListItem;
  /** Branches, checks, reviews and conflicts; they load just after the row. */
  meta?: PrRowMeta;
  depth?: number;
  treePosition?: TreePosition;
  ancestorContinuations?: number[];
};

// Indent step per depth level (px). Connector line sits at the midpoint.
const DEPTH_INDENT = 24;
// Leading padding; selectable rows reserve a gutter for their checkbox.
const INSET = 16;
const SELECTABLE_INSET = 40;

export function PrRow({
  owner,
  repo,
  pr,
  meta,
  depth = 0,
  treePosition = "root",
  ancestorContinuations = [],
}: PrRowProps) {
  const state = toUiState({
    state: pr.state,
    draft: pr.draft ?? false,
    merged: !!pr.pull_request?.merged_at,
  });
  const isClosedLike = state === "closed" || state === "merged";
  const timeAt = isClosedLike ? (pr.closed_at ?? pr.updated_at) : pr.created_at;
  const timeVerb = state === "merged" ? "merged" : state === "closed" ? "closed" : "opened";
  const isChild = depth > 0;
  const bulk = useBulkRow(pr.number);
  const inset = bulk ? SELECTABLE_INSET : INSET;

  return (
    <div
      data-live-item={`pr-${pr.id}`}
      {...bulk?.rowProps}
      className={bulk?.className ?? "group relative rounded-lg transition-colors hover:bg-muted"}
    >
      {bulk && <BulkRowCheckbox number={pr.number} label={`Select pull request #${pr.number}`} />}
      <div
        className="relative flex w-full items-start gap-3 py-2.5 text-left"
        style={{ paddingLeft: inset + depth * DEPTH_INDENT + (isChild ? 6 : 0), paddingRight: 16 }}
      >
        {isChild && (
          <TreeConnector
            inset={inset}
            depth={depth}
            treePosition={treePosition}
            ancestorContinuations={ancestorContinuations}
          />
        )}
        <div className={cn("mt-0.5 flex-shrink-0", isChild && "opacity-60")}>
          <PrStateIcon state={state} size={4} />
        </div>
        <div className={cn("min-w-0 flex-1", isChild && "opacity-70")}>
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
            <Link
              to="/$owner/$repo/pull/$number"
              params={{ owner, repo, number: pr.number }}
              aria-label={`Open pull request #${pr.number}: ${pr.title}`}
              data-keyboard-list-item
              className={cn(
                "min-w-0 text-body font-[475] text-foreground outline-none [overflow-wrap:anywhere]",
                "after:absolute after:inset-0 after:z-10 after:rounded-lg after:content-['']",
                "focus-visible:after:ring-1 focus-visible:after:ring-ring",
              )}
            >
              {pr.title}
            </Link>
            <ChecksBadge owner={owner} repo={repo} number={pr.number} checks={meta?.checks} />
            {pr.labels.map((l) => (
              <LabelPill
                key={l.id}
                label={{ ...l, description: l.description ?? null }}
                size="xs"
                className="relative z-20"
              />
            ))}
          </div>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-ui text-muted-foreground">
            <span>
              <span className="font-mono">#{pr.number}</span>
              {" · "}
              {timeVerb} {formatRelativeTime(timeAt)}
              {pr.user ? (
                <>
                  {" by "}
                  <ProfileLink
                    login={pr.user.login}
                    className="relative z-20 text-muted-foreground"
                  >
                    {pr.user.login}
                  </ProfileLink>
                </>
              ) : null}
            </span>
            {pr.comments > 0 && (
              <span className="inline-flex items-center gap-1 text-caption tabular-nums">
                <MessageSquare className="size-3" aria-hidden />
                {pr.comments}
                <span className="sr-only">{pr.comments === 1 ? "comment" : "comments"}</span>
              </span>
            )}
            {pr.state === "open" && <ReviewDecisionText decision={meta?.reviewDecision} />}
            {meta?.conflicting && (
              <span className="inline-flex items-center gap-1 text-caption text-(--color-warning)">
                <GitMergeConflict className="size-3" aria-hidden />
                Conflicts
              </span>
            )}
            {pr.assignees.length > 0 && (
              <div className="flex gap-1">
                {pr.assignees.slice(0, 3).map((a) => (
                  <Avatar key={a.login} login={a.login} avatarUrl={a.avatar_url} size="sm" />
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

// The check result next to the title. It opens the Checks tab, and its card
// lists every check. Nothing renders while loading or when nothing ran.
function ChecksBadge({
  owner,
  repo,
  number,
  checks,
}: {
  owner: string;
  repo: string;
  number: number;
  checks: CheckSummary | undefined;
}) {
  const [open, setOpen] = useState(false);
  const state = checks && summaryState(checks);
  if (!checks || !state) return null;

  return (
    <HoverCard openDelay={120} closeDelay={80} open={open} onOpenChange={setOpen}>
      <HoverCardTrigger asChild>
        <Link
          to="/$owner/$repo/pull/$number/checks"
          params={{ owner, repo, number }}
          aria-label={summaryTitle(checks)}
          // self-center realigns the icon within the baseline-aligned title row
          className="relative z-20 inline-flex shrink-0 items-center self-center rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <CheckGlyph bucket={state} />
        </Link>
      </HoverCardTrigger>
      <HoverCardContent align="start" sideOffset={8} className="w-80 p-0">
        <ChecksList owner={owner} repo={repo} number={number} checks={checks} open={open} />
      </HoverCardContent>
    </HoverCard>
  );
}

function ChecksList({
  owner,
  repo,
  number,
  checks,
  open,
}: {
  owner: string;
  repo: string;
  number: number;
  checks: CheckSummary;
  open: boolean;
}) {
  const contexts = usePrCheckContexts(owner, repo, number, open);
  return (
    <div>
      <div className="border-b border-border px-3 py-2">
        <p className="text-caption font-medium text-foreground">{summaryTitle(checks)}</p>
        <p className="text-caption text-muted-foreground">{summaryCounts(checks)}</p>
      </div>
      {contexts.isPending ? (
        <SkeletonGroup label="Loading checks" className="flex flex-col gap-2 p-3">
          <Skeleton className="h-3.5 w-3/4" />
          <Skeleton className="h-3.5 w-1/2" />
        </SkeletonGroup>
      ) : contexts.isError ? (
        <p className="p-3 text-caption text-muted-foreground">{describeError(contexts.error)}</p>
      ) : (
        <ul className="max-h-[260px] overflow-y-auto py-1">
          {contexts.data.map((check, i) => {
            const content = (
              <>
                <CheckGlyph bucket={check.bucket} className="size-3.5" />
                <span className="min-w-0 flex-1 truncate text-ui text-foreground">
                  {check.name}
                </span>
                {check.description && (
                  <span className="max-w-32 shrink-0 truncate text-caption text-muted-foreground">
                    {check.description}
                  </span>
                )}
              </>
            );
            const rowClass = "flex items-center gap-2 px-3 py-1.5";
            return (
              // biome-ignore lint/suspicious/noArrayIndexKey: names repeat across workflows
              <li key={`${check.name}-${i}`}>
                {check.url ? (
                  <a
                    href={rewriteGithubUrl(check.url)}
                    className={cn(rowClass, "transition-colors hover:bg-muted")}
                  >
                    {content}
                  </a>
                ) : (
                  <div className={rowClass}>{content}</div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

// ─── Tree connector lines ──────────────────────────────────────────────────
//
// Geometry:
//   paddingLeft per row = inset + depth * DEPTH_INDENT (+ 6 for children)
//   connector X for depth d = inset - 12 + d * DEPTH_INDENT  (midpoint of indent gap)
//   arm width = DEPTH_INDENT / 2  (horizontal branch to content)
//
// When siblings follow (first/middle child), the vertical line runs the full
// row height as one continuous stroke with a horizontal arm at center.
// Only the last (or only) child draws a rounded L-bend that terminates.

function TreeConnector({
  inset,
  depth,
  treePosition,
  ancestorContinuations,
}: {
  inset: number;
  depth: number;
  treePosition: TreePosition;
  ancestorContinuations: number[];
}) {
  const hasMore = treePosition === "first-child" || treePosition === "middle-child";
  const origin = inset - 12;
  const connX = origin + depth * DEPTH_INDENT;
  const armWidth = DEPTH_INDENT / 2;

  return (
    <div className="pointer-events-none absolute inset-0" aria-hidden>
      {/* Ancestor continuation lines — full-height verticals */}
      {ancestorContinuations.map((ancDepth) => (
        <div
          key={ancDepth}
          className="absolute top-0 h-full border-l border-(--color-border)"
          style={{ left: origin + (ancDepth + 1) * DEPTH_INDENT }}
        />
      ))}

      {hasMore ? (
        <>
          {/* Continuous vertical line through the full row */}
          <div
            className="absolute top-0 h-full border-l border-(--color-border)"
            style={{ left: connX }}
          />
          {/* Horizontal arm branching off at center */}
          <div
            className="absolute top-1/2 border-t border-(--color-border)"
            style={{ left: connX, width: armWidth }}
          />
        </>
      ) : (
        /* Last/only child — L-bend with rounded corner, terminates here */
        <div
          className="absolute top-0 border-b border-l border-(--color-border) rounded-bl-lg"
          style={{ left: connX, width: armWidth, height: "50%" }}
        />
      )}
    </div>
  );
}

const REVIEW_TEXT = {
  approved: { Icon: CircleCheck, tone: "text-(--color-success)", text: "Approved" },
  changes_requested: { Icon: CircleX, tone: "text-(--color-danger)", text: "Changes requested" },
  review_required: { Icon: CircleDashed, tone: "", text: "Review required" },
};

function ReviewDecisionText({ decision }: { decision: ReviewDecision | undefined }) {
  const review = decision && REVIEW_TEXT[decision as keyof typeof REVIEW_TEXT];
  if (!review) return null;
  return (
    <span className={cn("inline-flex items-center gap-1 text-caption", review.tone)}>
      <review.Icon className="size-3" aria-hidden />
      {review.text}
    </span>
  );
}
