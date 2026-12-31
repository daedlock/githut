import { useNavigate } from "@tanstack/react-router";
import { ExternalLink, RotateCw } from "lucide-react";
import { useState } from "react";
import { Button } from "@/app/components/ui/button";
import { StatusIcon } from "@/app/components/ui/StatusPill";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/app/components/ui/tooltip";
import { useActionsAccess } from "../hooks";
import { statusLabel, toUiStatus } from "../lib/statusMap";
import { useRunCommand } from "../mutations";
import type { Job, WorkflowRun } from "../schemas";
import { JobDuration } from "./Duration";
import { JobReport } from "./FailureReport";
import { JobLog } from "./JobLog";
import { RunCommandDialog } from "./RunCommandDialog";

/** One job: what it is, why it failed, and its log. */
export function JobView({
  owner,
  repo,
  run,
  shown,
  job,
  line,
  onLineChange,
}: {
  owner: string;
  repo: string;
  run: WorkflowRun;
  shown: WorkflowRun;
  job: Job;
  line?: number;
  onLineChange: (line: number | undefined) => void;
}) {
  const navigate = useNavigate();
  const { canWrite, reason } = useActionsAccess(owner, repo);
  const command = useRunCommand(owner, repo, run.id);
  const [asking, setAsking] = useState(false);
  const ui = toUiStatus(job.status, job.conclusion);
  const older = shown.run_attempt !== run.run_attempt;
  const blocked = !canWrite
    ? reason
    : older
      ? "Only jobs of the latest attempt can be re-run."
      : run.status !== "completed"
        ? "The run has to finish first."
        : undefined;
  return (
    <section aria-label={`Job ${job.name}`} className="flex min-w-0 flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="flex min-w-0 flex-1 basis-60 items-start gap-2.5">
          <StatusIcon variant={ui.kind} className="mt-1 shrink-0" />
          <div className="flex min-w-0 flex-col gap-0.5">
            <h2 className="text-body-lg font-medium wrap-anywhere">{job.name}</h2>
            <p className="flex flex-wrap gap-x-3 text-ui text-muted-foreground">
              <span>{statusLabel(ui)}</span>
              <span title="Duration">
                <JobDuration job={job} />
              </span>
              {job.labels.length || job.runner_name ? (
                <span title={job.runner_name ? `Runner: ${job.runner_name}` : undefined}>
                  {job.labels.join(", ") || job.runner_name}
                </span>
              ) : null}
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <Button asChild size="sm" variant="ghost">
            <a
              href={`${shown.html_url}#summary-${job.id}`}
              target="_blank"
              rel="noreferrer"
              title="GitHub gives other apps no access to the summary a job writes"
            >
              Job summary on GitHub
              <ExternalLink data-icon="inline-end" />
            </a>
          </Button>
          <Tooltip>
            <TooltipTrigger asChild>
              {/* A disabled button can't be hovered, so the wrapper has the reason. */}
              <span>
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label="Re-run this job"
                  disabled={!!blocked}
                  onClick={() => setAsking(true)}
                >
                  <RotateCw />
                </Button>
              </span>
            </TooltipTrigger>
            <TooltipContent>{blocked ?? "Re-run this job"}</TooltipContent>
          </Tooltip>
        </div>
      </div>
      <JobReport owner={owner} repo={repo} sha={run.head_sha} job={job} />
      <JobLog owner={owner} repo={repo} job={job} line={line} onLineChange={onLineChange} />
      {asking ? (
        <RunCommandDialog
          kind="rerun-job"
          run={run}
          jobName={job.name}
          onClose={() => setAsking(false)}
          onConfirm={async (debug) => {
            await command.mutateAsync({ kind: "rerun-job", jobId: job.id, debug });
            void navigate({
              to: "/$owner/$repo/actions/runs/$runId",
              params: { owner, repo, runId: String(run.id) },
              search: { view: "summary" },
            });
          }}
        />
      ) : null}
    </section>
  );
}
