import { Link } from "@tanstack/react-router";
import { GitFork, ListTree } from "lucide-react";
import { useState } from "react";
import { Skeleton } from "@/app/components/ui/skeleton";
import { ToggleGroup, ToggleGroupItem } from "@/app/components/ui/toggle-group";
import { cn } from "@/app/lib/cn";
import { useRunArtifacts } from "../hooks";
import { failedJobs } from "../lib/failure";
import type { Job, WorkflowRun } from "../schemas";
import { ArtifactList } from "./ArtifactList";
import { PendingDeployments, ReviewHistory } from "./Deployments";
import { FailureReport } from "./FailureReport";
import { JobList } from "./JobList";
import { Panel, QueryError } from "./Notice";
import { needsApproval } from "./RunActions";
import { ContentSkeleton } from "./RunDetailSkeleton";
import { WorkflowFlow, workflowPath } from "./WorkflowFlow";

export function RunSummary({
  owner,
  repo,
  run,
  shown,
  jobs,
  jobsPending,
  onOpen,
}: {
  owner: string;
  repo: string;
  run: WorkflowRun;
  shown: WorkflowRun;
  jobs: Job[];
  jobsPending: boolean;
  onOpen: (jobId: number, line?: number) => void;
}) {
  const [view, setView] = useState("graph");
  const latest = shown.run_attempt === run.run_attempt;
  const failed = failedJobs(jobs);
  const path = workflowPath(run);
  const over = shown.status === "completed";
  return (
    <div className="flex min-w-0 flex-col gap-8">
      {latest ? <PendingDeployments owner={owner} repo={repo} run={run} /> : null}
      {latest && needsApproval(run) ? (
        <Panel tone="warning" label="Waiting for approval" className="flex flex-col gap-1 text-ui">
          <h2 className="font-medium">This run needs approval before it starts</h2>
          <p className="text-muted-foreground">
            {run.head_repository && run.head_repository.full_name !== `${owner}/${repo}`
              ? `It comes from a fork, ${run.head_repository.full_name}. `
              : ""}
            Someone with write access has to approve it. Read the changes first: the workflow runs
            their code.
          </p>
        </Panel>
      ) : null}
      {shown.conclusion === "startup_failure" ? (
        <Panel tone="danger" label="Why it failed" className="flex flex-col gap-1 text-ui">
          <h2 className="font-medium">GitHub couldn't start this run</h2>
          <p className="text-muted-foreground">
            This is usually a mistake in the workflow file, or a workflow it calls that can't be
            read.{" "}
            {path ? (
              <Link
                to="/$owner/$repo/code"
                params={{ owner, repo }}
                search={{ path, view: "blob", branch: run.head_sha }}
                className="text-foreground underline"
              >
                Open the workflow file
              </Link>
            ) : null}
          </p>
        </Panel>
      ) : null}
      {failed.length ? (
        <FailureReport owner={owner} repo={repo} run={run} jobs={failed} onOpen={onOpen} />
      ) : null}

      <section aria-label="Jobs" className="flex flex-col gap-3">
        <div className="flex min-h-7 items-center justify-between gap-3">
          <h2 className="text-ui font-medium">Jobs</h2>
          {path ? (
            <ToggleGroup
              type="single"
              size="sm"
              variant="outline"
              value={view}
              onValueChange={(next) => next && setView(next)}
              aria-label="Show jobs as"
              className="hidden @3xl/pane:flex"
            >
              <ToggleGroupItem value="graph">
                <GitFork className="rotate-90" />
                Graph
              </ToggleGroupItem>
              <ToggleGroupItem value="list">
                <ListTree />
                List
              </ToggleGroupItem>
            </ToggleGroup>
          ) : null}
        </div>
        {jobsPending && !jobs.length ? (
          <ContentSkeleton />
        ) : (
          <>
            {view === "graph" && path ? (
              <div className="hidden @3xl/pane:block">
                <WorkflowFlow
                  owner={owner}
                  repo={repo}
                  run={shown}
                  jobs={jobs}
                  jobsPending={jobsPending}
                  onSelectJob={onOpen}
                />
              </div>
            ) : null}
            {/* A graph needs room, so narrow panes always get the list. */}
            <div className={cn(view === "graph" && path && "@3xl/pane:hidden")}>
              {jobs.length ? (
                <JobList jobs={jobs} onSelect={onOpen} />
              ) : (
                <p className="text-ui text-muted-foreground">
                  {over ? "No jobs ran in this attempt." : "No jobs have started yet."}
                </p>
              )}
            </div>
          </>
        )}
      </section>
      <ReviewHistory owner={owner} repo={repo} runId={run.id} />
      <Artifacts owner={owner} repo={repo} run={run} />
    </div>
  );
}

function Artifacts({ owner, repo, run }: { owner: string; repo: string; run: WorkflowRun }) {
  const query = useRunArtifacts(owner, repo, run.id, run);
  return (
    <section aria-label="Artifacts" className="flex flex-col gap-2">
      <h2 className="text-ui font-medium">
        Artifacts{" "}
        {query.data?.length ? (
          <span className="font-normal text-muted-foreground tabular-nums">
            {query.data.length}
          </span>
        ) : null}
      </h2>
      {query.isError ? (
        <QueryError
          title="Couldn't load the artifacts."
          error={query.error}
          onRetry={() => void query.refetch()}
        />
      ) : null}
      {query.data?.length ? (
        <ArtifactList owner={owner} repo={repo} run={run} artifacts={query.data} />
      ) : query.isPending ? (
        <Skeleton className="h-12 w-full" />
      ) : query.data ? (
        <p className="text-ui text-muted-foreground">
          {run.status === "completed"
            ? "This run made no artifacts."
            : "Artifacts appear here as jobs upload them."}
        </p>
      ) : null}
    </section>
  );
}
