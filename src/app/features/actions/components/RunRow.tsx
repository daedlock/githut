import { Link } from "@tanstack/react-router";
import { memo } from "react";
import { StatusIcon } from "@/app/components/ui/StatusPill";
import { ProfileLink } from "@/app/components/user/ProfileLink";
import { formatFullDate, formatRelativeTime } from "@/app/lib/time";
import { firstLine } from "../lib/format";
import { eventLabel } from "../lib/runFilters";
import { statusLabel, toUiStatus } from "../lib/statusMap";
import type { WorkflowRun } from "../schemas";
import { BranchRef } from "./BranchRef";
import { Duration } from "./Duration";
import { ownPullRequests } from "./RunHeader";

const nested =
  "relative z-20 rounded-sm outline-none hover:text-foreground hover:underline focus-visible:ring-1 focus-visible:ring-ring";

export const RunRow = memo(function RunRow({
  owner,
  repo,
  run,
  showWorkflow,
}: {
  owner: string;
  repo: string;
  run: WorkflowRun;
  /** Off when every run in the list is of one workflow. */
  showWorkflow: boolean;
}) {
  const ui = toUiStatus(run.status, run.conclusion);
  const started = run.run_started_at ?? run.created_at;
  const title = firstLine(run.display_title || run.head_commit?.message || run.name || "Run");
  const actor = run.triggering_actor ?? run.actor;
  const pr = ownPullRequests(owner, repo, run)[0];
  return (
    <div className="group relative flex items-start gap-3 rounded-lg px-4 py-2.5 hover:bg-muted">
      <StatusIcon variant={ui.kind} className="mt-0.5 shrink-0" />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <Link
          to="/$owner/$repo/actions/runs/$runId"
          params={{ owner, repo, runId: String(run.id) }}
          aria-label={`${title}, run ${run.run_number}, ${statusLabel(ui)}`}
          data-keyboard-list-item
          className="line-clamp-2 text-body font-[475] outline-none wrap-anywhere after:absolute after:inset-0 after:z-10 after:rounded-lg focus-visible:after:ring-1 focus-visible:after:ring-ring @3xl/pane:line-clamp-1"
        >
          {title}
        </Link>
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5 text-ui text-muted-foreground">
          <span className="min-w-0 truncate">
            {showWorkflow && run.name ? `${run.name} ` : ""}
            <span className="font-mono tabular-nums">#{run.run_number}</span>
            {run.run_attempt > 1 ? `, attempt ${run.run_attempt}` : ""}
          </span>
          {pr ? (
            <Link
              to="/$owner/$repo/pull/$number"
              params={{ owner, repo, number: pr.number }}
              className={nested}
            >
              {eventLabel(run.event)} <span className="font-mono">#{pr.number}</span>
            </Link>
          ) : (
            <span>{eventLabel(run.event)}</span>
          )}
          <BranchRef
            owner={owner}
            repo={repo}
            run={run}
            className="relative z-20 max-w-48 @3xl/pane:max-w-64"
          />
          <Link
            to="/$owner/$repo/commit/$sha"
            params={{ owner, repo, sha: run.head_sha }}
            className={`${nested} font-mono`}
          >
            {run.head_sha.slice(0, 7)}
          </Link>
          <span title={formatFullDate(started)}>
            {formatRelativeTime(started)}
            {actor ? (
              <>
                {" by "}
                <ProfileLink login={actor.login} className="relative z-20 text-muted-foreground">
                  {actor.login}
                </ProfileLink>
              </>
            ) : null}
          </span>
        </div>
      </div>
      <div className="flex shrink-0 flex-col items-end gap-0.5 text-ui text-muted-foreground">
        <Duration
          start={ui.kind === "skipped" ? null : run.run_started_at}
          end={run.status === "completed" ? run.updated_at : null}
          live={run.status === "in_progress"}
        />
        <span className="hidden @3xl/pane:block">{statusLabel(ui)}</span>
      </div>
    </div>
  );
});
