import { createFileRoute, Link } from "@tanstack/react-router";
import { FileCode2 } from "lucide-react";
import { useCallback, useState } from "react";
import { z } from "zod";
import { ErrorState } from "@/app/components/PageState";
import { Button } from "@/app/components/ui/button";
import { Container } from "@/app/components/ui/Container";
import { JobNav, JobPicker } from "@/app/features/actions/components/JobList";
import { JobView } from "@/app/features/actions/components/JobView";
import { QueryError } from "@/app/features/actions/components/Notice";
import {
  ContentSkeleton,
  RunDetailSkeleton,
} from "@/app/features/actions/components/RunDetailSkeleton";
import { RunHeader } from "@/app/features/actions/components/RunHeader";
import { RunSummary } from "@/app/features/actions/components/RunSummary";
import { workflowPath } from "@/app/features/actions/components/WorkflowFlow";
import {
  useRunAttempt,
  useRunJobs,
  useWorkflowRun,
  workflowRunQueryOptions,
} from "@/app/features/actions/hooks";
import { failedJobs } from "@/app/features/actions/lib/failure";
import { isFailure, toUiStatus } from "@/app/features/actions/lib/statusMap";
import { NowTicker } from "@/app/features/actions/lib/useNow";
import type { WorkflowRun } from "@/app/features/actions/schemas";
import { useVisibleSignal } from "@/app/features/activity/visibleSignal";

const positive = z.coerce.number().int().positive().optional().catch(undefined);

export const Route = createFileRoute("/$owner/$repo/actions/runs/$runId")({
  validateSearch: z.object({
    job: positive,
    /** A line of the job's log, counted from 1. */
    line: positive,
    /** An earlier attempt. The latest one when left out. */
    attempt: positive,
    /** Asked for by name, because a failed run opens on its failed job. */
    view: z.enum(["summary"]).optional().catch(undefined),
  }),
  loader: ({ context, params }) => {
    const runId = Number(params.runId);
    if (Number.isSafeInteger(runId) && runId > 0)
      void context.queryClient.prefetchQuery(
        workflowRunQueryOptions(params.owner, params.repo, runId),
      );
  },
  component: RunDetailPage,
});

function RunDetailPage() {
  const { owner, repo, runId: rawId } = Route.useParams();
  const { attempt } = Route.useSearch();
  const runId = Number(rawId);
  const validId = Number.isSafeInteger(runId) && runId > 0;
  const runQuery = useWorkflowRun(owner, repo, runId);
  const run = runQuery.data;
  useVisibleSignal(
    `/${owner}/${repo}/actions/runs/${runId}`,
    run ? JSON.stringify([run.status, run.conclusion, run.run_attempt]) : undefined,
    Date.parse(run?.updated_at ?? "") || 0,
    runQuery.dataUpdatedAt,
  );
  const older = run && attempt && attempt < run.run_attempt ? attempt : undefined;
  const attemptQuery = useRunAttempt(owner, repo, runId, older);
  const shown = older ? attemptQuery.data : run;

  if (!validId || (!run && runQuery.isError))
    return (
      <Container className="py-6">
        <ErrorState
          title={validId ? "Couldn't load this run" : "This isn't a workflow run"}
          error={
            validId ? runQuery.error : new Error("The run's number in the address isn't valid.")
          }
          onRetry={validId ? () => void runQuery.refetch() : undefined}
          action={
            <Button asChild size="sm" variant="ghost">
              <Link to="/$owner/$repo/actions" params={{ owner, repo }} search={{}}>
                All runs
              </Link>
            </Button>
          }
        />
      </Container>
    );
  if (!run)
    return (
      <Container className="py-6">
        <RunDetailSkeleton />
      </Container>
    );
  if (!shown)
    return (
      <Container className="py-6">
        {attemptQuery.isError ? (
          <ErrorState
            title={`Couldn't load attempt ${older}`}
            error={attemptQuery.error}
            onRetry={() => void attemptQuery.refetch()}
            action={
              <Button asChild size="sm" variant="ghost">
                <Link
                  to="/$owner/$repo/actions/runs/$runId"
                  params={{ owner, repo, runId: rawId }}
                  search={{}}
                >
                  Latest attempt
                </Link>
              </Button>
            }
          />
        ) : (
          <RunDetailSkeleton />
        )}
      </Container>
    );
  return (
    <RunPage
      key={`${run.id}-${shown.run_attempt}`}
      owner={owner}
      repo={repo}
      run={run}
      shown={shown}
      staleError={runQuery.isError ? runQuery.error : null}
      onRetry={() => void runQuery.refetch()}
    />
  );
}

function RunPage({
  owner,
  repo,
  run,
  shown,
  staleError,
  onRetry,
}: {
  owner: string;
  repo: string;
  run: WorkflowRun;
  shown: WorkflowRun;
  staleError: unknown;
  onRetry: () => void;
}) {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const jobsQuery = useRunJobs(owner, repo, run.id, shown);
  const jobs = jobsQuery.data ?? [];
  // A run that fails while being watched doesn't move the page under the reader.
  const [wasOver] = useState(shown.status === "completed");
  const opensOnFailure =
    wasOver && !search.job && !search.view && isFailure(toUiStatus(shown.status, shown.conclusion));
  const jobId = search.job ?? (opensOnFailure ? failedJobs(jobs)[0]?.id : undefined);
  const job = jobs.find((j) => j.id === jobId);
  const older = shown.run_attempt !== run.run_attempt;
  const attempt = older ? shown.run_attempt : undefined;

  const open = useCallback(
    (id: number | undefined, line?: number) =>
      void navigate({
        search: id ? { attempt, job: id, line } : { attempt, view: "summary" },
        resetScroll: false,
      }),
    [navigate, attempt],
  );
  const nav = { jobs, jobsPending: jobsQuery.isPending, selected: jobId, onSelect: open };
  const path = workflowPath(run);

  return (
    <NowTicker enabled={shown.status !== "completed" || jobs.some((j) => j.status !== "completed")}>
      <Container className="flex flex-col gap-6 py-6">
        <RunHeader owner={owner} repo={repo} run={run} shown={shown} />
        {staleError ? (
          <QueryError
            title="Couldn't check for updates. This is how the run looked last time."
            error={staleError}
            onRetry={onRetry}
          />
        ) : null}
        {older ? (
          <p role="status" className="rounded-lg bg-muted p-3 text-ui">
            You are looking at attempt {shown.run_attempt}.{" "}
            <Link
              to="/$owner/$repo/actions/runs/$runId"
              params={{ owner, repo, runId: String(run.id) }}
              search={{}}
              className="underline"
            >
              Go to the latest attempt
            </Link>
          </p>
        ) : null}
        <div className="flex flex-col gap-6 @3xl/pane:flex-row @3xl/pane:items-start @3xl/pane:gap-8">
          <div className="@3xl/pane:hidden">
            <JobPicker {...nav} />
          </div>
          <aside
            className="hidden w-60 shrink-0 flex-col gap-4 @3xl/pane:sticky @3xl/pane:top-6 @3xl/pane:flex"
            aria-label="Run navigation"
          >
            <JobNav {...nav} />
            {path ? (
              <Link
                to="/$owner/$repo/code"
                params={{ owner, repo }}
                search={{ path, view: "blob", branch: run.head_sha }}
                title={path}
                className="flex h-8 items-center gap-2 rounded-md px-2 text-ui text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring"
              >
                <FileCode2 className="size-4 shrink-0" aria-hidden />
                <span className="truncate">Workflow file</span>
              </Link>
            ) : null}
          </aside>
          <div className="flex w-full min-w-0 flex-1 flex-col gap-6">
            {jobsQuery.isError ? (
              <QueryError
                title={
                  jobsQuery.data ? "Couldn't refresh the jobs." : "Couldn't load the run's jobs."
                }
                error={jobsQuery.error}
                onRetry={() => void jobsQuery.refetch()}
              />
            ) : null}
            {job ? (
              <JobView
                key={job.id}
                owner={owner}
                repo={repo}
                run={run}
                shown={shown}
                job={job}
                line={search.line}
                onLineChange={(line) =>
                  void navigate({
                    search: { attempt, job: job.id, line },
                    replace: true,
                    resetScroll: false,
                  })
                }
              />
            ) : jobsQuery.isPending && (search.job || opensOnFailure) ? (
              <ContentSkeleton />
            ) : search.job && jobsQuery.data ? (
              <div className="flex flex-col items-start gap-3 text-ui">
                <p>
                  This job isn't part of attempt {shown.run_attempt}. The run has probably been
                  re-run since the link was made.
                </p>
                <Button size="sm" variant="secondary" onClick={() => open(undefined)}>
                  Go to the summary
                </Button>
              </div>
            ) : (
              <RunSummary
                owner={owner}
                repo={repo}
                run={run}
                shown={shown}
                jobs={jobs}
                jobsPending={jobsQuery.isPending}
                onOpen={open}
              />
            )}
          </div>
        </div>
      </Container>
    </NowTicker>
  );
}
