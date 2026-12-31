import { Link } from "@tanstack/react-router";
import { Check, ChevronDown, GitCommit, GitPullRequest } from "lucide-react";
import { Button } from "@/app/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/app/components/ui/dropdown-menu";
import { StatusIcon } from "@/app/components/ui/StatusPill";
import { ProfileLink } from "@/app/components/user/ProfileLink";
import { cn } from "@/app/lib/cn";
import { formatFullDate, formatRelativeTime } from "@/app/lib/time";
import { useRunAttempt } from "../hooks";
import { eventLabel } from "../lib/runFilters";
import { statusLabel, toUiStatus } from "../lib/statusMap";
import type { WorkflowRun } from "../schemas";
import { BranchRef } from "./BranchRef";
import { Duration } from "./Duration";
import { RunActions } from "./RunActions";

const metaLink =
  "inline-flex items-center gap-1 rounded-sm outline-none hover:text-foreground hover:underline focus-visible:ring-1 focus-visible:ring-ring";

/** The pull requests of this repository that a run belongs to. */
export const ownPullRequests = (owner: string, repo: string, run: WorkflowRun) =>
  (run.pull_requests ?? []).filter(
    (pr) =>
      !pr.base || pr.base.repo.url.toLowerCase().endsWith(`/repos/${owner}/${repo}`.toLowerCase()),
  );

export function RunHeader({
  owner,
  repo,
  run,
  shown,
}: {
  owner: string;
  repo: string;
  /** The run as it is now. */
  run: WorkflowRun;
  /** The attempt on screen. */
  shown: WorkflowRun;
}) {
  const ui = toUiStatus(shown.status, shown.conclusion);
  const actor = shown.triggering_actor ?? shown.actor;
  return (
    <header className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
      <div className="flex min-w-0 flex-1 basis-80 items-start gap-3">
        <StatusIcon variant={ui.kind} size={5} className="mt-1 shrink-0" />
        <div className="flex min-w-0 flex-col gap-1.5">
          <h1 className="text-heading font-[475] tracking-tight wrap-anywhere">
            {run.display_title || run.name || "Workflow run"}{" "}
            <span className="font-mono font-normal text-muted-foreground tabular-nums">
              #{run.run_number}
            </span>
          </h1>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-ui text-muted-foreground">
            <span className="text-foreground">{statusLabel(ui)}</span>
            <span title="Duration">
              <Duration
                start={shown.run_started_at}
                end={shown.status === "completed" ? shown.updated_at : null}
                live={shown.status === "in_progress"}
              />
            </span>
            <Link
              to="/$owner/$repo/actions"
              params={{ owner, repo }}
              search={{ workflow: run.workflow_id }}
              className={metaLink}
            >
              {run.name ?? "Workflow"}
            </Link>
            <span>
              {eventLabel(run.event)}
              {actor ? (
                <>
                  {" by "}
                  <ProfileLink login={actor.login}>{actor.login}</ProfileLink>
                </>
              ) : null}
            </span>
            <span title={formatFullDate(shown.run_started_at ?? shown.created_at)}>
              {formatRelativeTime(shown.run_started_at ?? shown.created_at)}
            </span>
            {ownPullRequests(owner, repo, run).map((pr) => (
              <Link
                key={pr.number}
                to="/$owner/$repo/pull/$number"
                params={{ owner, repo, number: pr.number }}
                className={cn(metaLink, "font-mono")}
              >
                <GitPullRequest className="size-3" aria-hidden />#{pr.number}
              </Link>
            ))}
            <BranchRef owner={owner} repo={repo} run={run} className="max-w-60" />
            <Link
              to="/$owner/$repo/commit/$sha"
              params={{ owner, repo, sha: run.head_sha }}
              className={cn(metaLink, "font-mono")}
            >
              <GitCommit className="size-3" aria-hidden />
              {run.head_sha.slice(0, 7)}
            </Link>
            {run.run_attempt > 1 ? (
              <AttemptPicker owner={owner} repo={repo} run={run} shown={shown.run_attempt} />
            ) : null}
          </div>
        </div>
      </div>
      <RunActions
        key={`${run.id}-${run.run_attempt}`}
        owner={owner}
        repo={repo}
        run={run}
        shown={shown}
      />
    </header>
  );
}

function AttemptPicker({
  owner,
  repo,
  run,
  shown,
}: {
  owner: string;
  repo: string;
  run: WorkflowRun;
  shown: number;
}) {
  const attempts = Array.from({ length: run.run_attempt }, (_, i) => run.run_attempt - i);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="xs" variant="outline">
          Attempt {shown} of {run.run_attempt}
          <ChevronDown data-icon="inline-end" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        className="max-h-80 w-[min(20rem,calc(100vw-2rem))] overflow-y-auto"
      >
        {attempts.map((attempt) => (
          <DropdownMenuItem key={attempt} asChild>
            <Link
              to="/$owner/$repo/actions/runs/$runId"
              params={{ owner, repo, runId: String(run.id) }}
              search={attempt === run.run_attempt ? {} : { attempt }}
            >
              <AttemptStatus owner={owner} repo={repo} run={run} attempt={attempt} />
              {attempt === shown ? <Check className="ml-auto" aria-label="Shown" /> : null}
            </Link>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function AttemptStatus({
  owner,
  repo,
  run,
  attempt,
}: {
  owner: string;
  repo: string;
  run: WorkflowRun;
  attempt: number;
}) {
  const latest = attempt === run.run_attempt;
  // Mounted only while the menu is open, so a run's history costs nothing until then.
  const query = useRunAttempt(owner, repo, run.id, latest ? undefined : attempt);
  const data = latest ? run : query.data;
  const actor = data && (data.triggering_actor ?? data.actor);
  return (
    <>
      <StatusIcon variant={data ? toUiStatus(data.status, data.conclusion).kind : "unknown"} />
      <span className="flex min-w-0 flex-col">
        <span>
          Attempt {attempt}
          {latest ? " (latest)" : ""}
        </span>
        <span className="truncate text-caption text-muted-foreground">
          {data
            ? [
                statusLabel(toUiStatus(data.status, data.conclusion)),
                formatRelativeTime(data.run_started_at ?? data.created_at),
                actor?.login,
              ]
                .filter(Boolean)
                .join(" · ")
            : query.isError
              ? "Couldn't load its result"
              : "Loading…"}
        </span>
      </span>
    </>
  );
}
