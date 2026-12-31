import { useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ChevronRight, ListChecks, RotateCw } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { GithubMarkdown } from "@/app/components/GithubMarkdown";
import { EmptyState, ErrorState } from "@/app/components/PageState";
import { Button } from "@/app/components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/app/components/ui/collapsible";
import { Skeleton, SkeletonGroup } from "@/app/components/ui/skeleton";
import { useActionsAccess, useJob, useJobAnnotations } from "@/app/features/actions/hooks";
import { annotationFile, failedStep } from "@/app/features/actions/lib/failure";
import { type RunCommand, useRunCommand } from "@/app/features/actions/mutations";
import { CheckGlyph } from "@/app/features/pulls/components/CheckGlyph";
import { CheckRunRow, MissingCheckRow, StatusRow } from "@/app/features/pulls/components/CheckRow";
import {
  type CheckRun,
  pullsKeys,
  toastFailure,
  useFullPr,
  usePrChecks,
} from "@/app/features/pulls/hooks";
import { type CheckGroup, groupChecks } from "@/app/features/pulls/lib/checkGroups";
import { actionsRunFromUrl } from "@/app/features/pulls/lib/checkLinks";
import {
  type CheckBucket,
  checkRunBucket,
  summaryCounts,
  summaryState,
  summaryTitle,
} from "@/app/features/pulls/lib/checkSummary";
import type { PullRequest } from "@/app/features/pulls/schemas";
import { useMergeState } from "@/app/features/pulls/useMergeState";
import { cn } from "@/app/lib/cn";

export type PrChecksPageProps = {
  owner: string;
  repo: string;
  number: number;
};

export function PrChecksPage({ owner, repo, number }: PrChecksPageProps) {
  const prQuery = useFullPr(owner, repo, number);
  if (prQuery.data) return <Checks owner={owner} repo={repo} pr={prQuery.data} />;
  if (prQuery.isError)
    return (
      <ErrorState
        title="Couldn't load this pull request"
        error={prQuery.error}
        onRetry={() => void prQuery.refetch()}
      />
    );
  return <ChecksSkeleton />;
}

const TINT: Partial<Record<CheckBucket, string>> = {
  passing: "var(--color-success)",
  failing: "var(--color-danger)",
  pending: "var(--color-warning)",
};

function Checks({ owner, repo, pr }: { owner: string; repo: string; pr: PullRequest }) {
  const sha = pr.head.sha;
  const checksQuery = usePrChecks(owner, repo, sha);
  const { checks } = useMergeState(owner, repo, pr);
  const { data } = checksQuery;
  const groups = useMemo(() => (data ? groupChecks(data.checkRuns) : []), [data]);

  if (!data) {
    if (checksQuery.isError)
      return (
        <ErrorState
          title="Couldn't load the checks"
          error={checksQuery.error}
          onRetry={() => void checksQuery.refetch()}
        />
      );
    return <ChecksSkeleton />;
  }

  // Requirements only bind while there is something left to merge.
  const missing = pr.state === "open" ? checks.missingRequired : [];
  const { statuses } = data.combined;
  if (groups.length === 0 && statuses.length === 0 && missing.length === 0)
    return (
      <EmptyState
        icon={ListChecks}
        title="No checks"
        description="Nothing has run on the latest commit. Workflows and other services report here."
      />
    );

  const state = summaryState(checks.all) ?? "pending";
  const tint = TINT[state];
  return (
    <div className="flex flex-col gap-6">
      <div
        className={cn(
          "flex items-center gap-3 rounded-lg border px-4 py-3",
          !tint && "border-border",
        )}
        style={
          tint
            ? {
                borderColor: `color-mix(in oklab, ${tint} 40%, var(--color-border))`,
                background: `color-mix(in oklab, ${tint} 6%, var(--color-bg))`,
              }
            : undefined
        }
      >
        <CheckGlyph bucket={state} className="size-5" />
        <div className="min-w-0 flex-1">
          <p className="text-body font-medium">
            {checks.all.total === 0 ? "Waiting for checks" : summaryTitle(checks.all)}
          </p>
          <p className="text-caption text-muted-foreground">
            {[
              // A passing title already has every count in it.
              state !== "passing" && summaryCounts(checks.all),
              missing.length > 0 && `${missing.length} not reported yet`,
            ]
              .filter(Boolean)
              .join(", ")}
            {state === "passing" && missing.length === 0 && (
              <>
                On the latest commit, <span className="font-mono">{sha.slice(0, 7)}</span>
              </>
            )}
          </p>
        </div>
      </div>

      {missing.length > 0 && (
        <Section title="Not reported yet" note="This branch can't merge without them">
          {missing.map((name) => (
            <MissingCheckRow key={name} name={name} lead={LEAD_SPACE} />
          ))}
        </Section>
      )}

      {groups.map((group) => (
        <WorkflowSection
          key={group.key}
          group={group}
          owner={owner}
          repo={repo}
          sha={sha}
          requiredNames={checks.requiredNames}
        />
      ))}

      {statuses.length > 0 && (
        <Section title="Other services">
          {statuses.map((status) => (
            <StatusRow
              key={status.id}
              status={status}
              required={checks.requiredNames.has(status.context)}
              lead={LEAD_SPACE}
            />
          ))}
        </Section>
      )}
    </div>
  );
}

/** Keeps rows that have nothing to expand in line with those that do. */
const LEAD_SPACE = <span className="size-6 shrink-0" />;

function Section({
  title,
  note,
  end,
  children,
}: {
  title: React.ReactNode;
  note?: string;
  end?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="overflow-hidden rounded-lg border border-border">
      <div className="flex min-h-10 items-center gap-2 border-b border-border bg-muted/50 px-4 py-1.5">
        <h2 className="min-w-0 truncate text-ui font-medium">{title}</h2>
        {note && (
          <span className="min-w-0 truncate text-caption text-muted-foreground">{note}</span>
        )}
        {end && <div className="ml-auto flex shrink-0 items-center gap-1">{end}</div>}
      </div>
      <div className="flex flex-col divide-y divide-border">{children}</div>
    </section>
  );
}

function WorkflowSection({
  group,
  owner,
  repo,
  sha,
  requiredNames,
}: {
  group: CheckGroup;
  owner: string;
  repo: string;
  sha: string;
  requiredNames: ReadonlySet<string>;
}) {
  const { runId } = group;
  return (
    <Section
      title={
        runId ? (
          <Link
            to="/$owner/$repo/actions/runs/$runId"
            params={{ owner, repo, runId: String(runId) }}
            search={{}}
            className="hover:underline"
          >
            {group.name}
          </Link>
        ) : (
          group.name
        )
      }
      note={group.event}
      end={
        runId && <RerunButtons owner={owner} repo={repo} sha={sha} runId={runId} group={group} />
      }
    >
      {group.runs.map((run) => (
        <ExpandableRun
          key={run.id}
          owner={owner}
          repo={repo}
          sha={sha}
          run={run}
          required={requiredNames.has(run.name)}
        />
      ))}
    </Section>
  );
}

/** Reports what `useRunCommand` leaves to its caller, and refreshes this page's checks. */
function useRerun(owner: string, repo: string, sha: string, runId: number) {
  const queryClient = useQueryClient();
  const command = useRunCommand(owner, repo, runId);
  const run = (what: RunCommand, done: string) =>
    command.mutate(what, {
      onSuccess: () => {
        toast.success(done);
        void queryClient.invalidateQueries({ queryKey: pullsKeys.checks(owner, repo, sha) });
      },
      onError: (error) => toastFailure("Couldn't start it again", error),
    });
  return { run, pending: command.isPending };
}

function RerunButtons({
  owner,
  repo,
  sha,
  runId,
  group,
}: {
  owner: string;
  repo: string;
  sha: string;
  runId: number;
  group: CheckGroup;
}) {
  const { canWrite, reason } = useActionsAccess(owner, repo);
  const { run, pending } = useRerun(owner, repo, sha, runId);
  // GitHub refuses to rerun a workflow that is still going.
  if (group.running) return null;
  const disabled = !canWrite || pending;
  return (
    <>
      {group.failed && (
        <Button
          variant="outline"
          size="xs"
          disabled={disabled}
          title={reason}
          onClick={() => run({ kind: "rerun-failed" }, "Rerunning the failed jobs")}
        >
          <RotateCw data-icon="inline-start" />
          Rerun failed
        </Button>
      )}
      <Button
        variant="ghost"
        size="xs"
        disabled={disabled}
        title={reason}
        onClick={() => run({ kind: "rerun" }, `Rerunning ${group.name}`)}
      >
        {!group.failed && <RotateCw data-icon="inline-start" />}
        Rerun all
      </Button>
    </>
  );
}

function ExpandableRun({
  owner,
  repo,
  sha,
  run,
  required,
}: {
  owner: string;
  repo: string;
  sha: string;
  run: CheckRun;
  required: boolean;
}) {
  const failing = checkRunBucket(run) === "failing";
  const [open, setOpen] = useState(failing);
  const target = actionsRunFromUrl(run.html_url ?? run.details_url, owner, repo);
  const annotations = run.output?.annotations_count ?? 0;
  const hasMore =
    annotations > 0 || !!run.output?.summary || !!run.output?.text || (failing && !!target?.jobId);
  if (!hasMore)
    return (
      <CheckRunRow owner={owner} repo={repo} run={run} required={required} lead={LEAD_SPACE} />
    );
  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <CheckRunRow
        owner={owner}
        repo={repo}
        run={run}
        required={required}
        lead={
          <CollapsibleTrigger asChild>
            <Button variant="ghost" size="icon-xs" aria-label={`Details of ${run.name}`}>
              <ChevronRight className={cn("transition-transform", open && "rotate-90")} />
            </Button>
          </CollapsibleTrigger>
        }
      />
      <CollapsibleContent>
        <RunDetails owner={owner} repo={repo} sha={sha} run={run} target={target} />
      </CollapsibleContent>
    </Collapsible>
  );
}

function RunDetails({
  owner,
  repo,
  sha,
  run,
  target,
}: {
  owner: string;
  repo: string;
  sha: string;
  run: CheckRun;
  target: ReturnType<typeof actionsRunFromUrl>;
}) {
  const count = run.output?.annotations_count ?? 0;
  const annotations = useJobAnnotations(owner, repo, run.id, count > 0);
  const repoContext = useMemo(() => ({ owner, repo }), [owner, repo]);
  const failing = checkRunBucket(run) === "failing";
  return (
    <div className="flex flex-col gap-4 border-t border-border bg-muted/30 py-3 pr-4 pl-12 @max-sm/pane:pl-4">
      {failing && target?.jobId && (
        <FailingJob owner={owner} repo={repo} sha={sha} runId={target.runId} jobId={target.jobId} />
      )}
      {count > 0 &&
        (annotations.data ? (
          <ul className="flex flex-col gap-3" aria-label="Annotations">
            {annotations.data.map((annotation, i) => {
              const file = annotationFile(annotation);
              return (
                <li
                  // biome-ignore lint/suspicious/noArrayIndexKey: annotations have no id and don't move
                  key={i}
                  className="flex min-w-0 flex-col gap-0.5"
                >
                  <div className="flex flex-wrap items-baseline gap-x-2 text-caption">
                    <span
                      className={cn(
                        "font-medium",
                        annotation.annotation_level === "failure"
                          ? "text-destructive"
                          : annotation.annotation_level === "warning"
                            ? "text-(--color-warning)"
                            : "text-muted-foreground",
                      )}
                    >
                      {annotation.annotation_level === "failure"
                        ? "Error"
                        : annotation.annotation_level === "warning"
                          ? "Warning"
                          : "Notice"}
                    </span>
                    {annotation.title && <span>{annotation.title}</span>}
                    {file && (
                      <Link
                        to="/$owner/$repo/code"
                        params={{ owner, repo }}
                        search={{ path: file.path, view: "blob", branch: sha }}
                        hash={file.line > 0 ? `L${file.line}` : undefined}
                        className="min-w-0 truncate font-mono text-muted-foreground hover:text-foreground hover:underline"
                      >
                        {file.path}
                        {file.line > 0 ? `:${file.line}` : ""}
                      </Link>
                    )}
                  </div>
                  <p className="text-ui [overflow-wrap:anywhere] whitespace-pre-wrap">
                    {annotation.message}
                  </p>
                </li>
              );
            })}
            {count > annotations.data.length && (
              <li className="text-caption text-muted-foreground">
                Showing {annotations.data.length} of {count} annotations.
              </li>
            )}
          </ul>
        ) : annotations.isError ? (
          <div className="flex items-center gap-2 text-caption text-muted-foreground">
            Couldn't load the annotations.
            <Button variant="ghost" size="xs" onClick={() => void annotations.refetch()}>
              Try again
            </Button>
          </div>
        ) : (
          <Skeleton className="h-4 w-2/3" />
        ))}
      {[run.output?.summary, run.output?.text].map(
        (text, i) =>
          text && (
            <div
              key={i === 0 ? "summary" : "text"}
              className="readme-prose max-w-none overflow-x-auto text-ui"
            >
              <GithubMarkdown repoContext={repoContext}>{text}</GithubMarkdown>
            </div>
          ),
      )}
    </div>
  );
}

/** The step that failed, its log one click away, and a rerun of just this job. */
function FailingJob({
  owner,
  repo,
  sha,
  runId,
  jobId,
}: {
  owner: string;
  repo: string;
  sha: string;
  runId: number;
  jobId: number;
}) {
  const job = useJob(owner, repo, jobId).data;
  const step = job && failedStep(job);
  const { canWrite, reason } = useActionsAccess(owner, repo);
  const { run, pending } = useRerun(owner, repo, sha, runId);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="min-w-0 text-ui">
        {step ? (
          <>
            Failed at <span className="font-medium">{step.name}</span>
          </>
        ) : (
          "This job failed"
        )}
      </span>
      <div className="ml-auto flex items-center gap-1">
        <Button variant="outline" size="xs" asChild>
          <Link
            to="/$owner/$repo/actions/runs/$runId"
            params={{ owner, repo, runId: String(runId) }}
            search={{ job: jobId }}
          >
            Open the log
          </Link>
        </Button>

        {job?.status === "completed" && (
          <Button
            variant="ghost"
            size="xs"
            disabled={!canWrite || pending}
            title={reason}
            onClick={() => run({ kind: "rerun-job", jobId }, "Rerunning the job")}
          >
            <RotateCw data-icon="inline-start" />
            Rerun job
          </Button>
        )}
      </div>
    </div>
  );
}

function ChecksSkeleton() {
  return (
    <SkeletonGroup label="Loading checks" className="skeleton-fade flex flex-col gap-6">
      <Skeleton className="h-16 rounded-lg" />
      <div className="flex flex-col gap-4 rounded-lg border border-border p-4">
        {[50, 60, 40, 55].map((width) => (
          <Skeleton key={width} className="h-3.5" style={{ width: `${width}%` }} />
        ))}
      </div>
    </SkeletonGroup>
  );
}
