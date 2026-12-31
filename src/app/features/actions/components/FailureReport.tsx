import { Link } from "@tanstack/react-router";
import { AlertCircle, AlertTriangle, ChevronRight, Info } from "lucide-react";
import { useMemo, useState } from "react";
import { Button } from "@/app/components/ui/button";
import { StatusIcon } from "@/app/components/ui/StatusPill";
import { Skeleton } from "@/app/components/ui/skeleton";
import { cn } from "@/app/lib/cn";
import { useJobAnnotations } from "../hooks";
import {
  annotationFile,
  failedStep,
  isGeneric,
  jobFailure,
  usefulAnnotations,
} from "../lib/failure";
import { firstLine, plural } from "../lib/format";
import { toUiStatus } from "../lib/statusMap";
import { useJobLog } from "../lib/useJobLog";
import type { Annotation, Job, WorkflowRun } from "../schemas";
import { LogText } from "./LogLineRow";
import { Panel } from "./Notice";

// Reading a log costs a download, so only the first few jobs show theirs.
const WITH_LOG = 3;
const MAX_JOBS = 10;

const LEVEL = {
  failure: { icon: AlertCircle, tone: "text-destructive", name: "Error" },
  warning: { icon: AlertTriangle, tone: "text-(--color-warning)", name: "Warning" },
  notice: { icon: Info, tone: "text-muted-foreground", name: "Notice" },
} as const;

/** Why the run failed: each failed job, its step, and the lines that say why. */
export function FailureReport({
  owner,
  repo,
  run,
  jobs,
  onOpen,
}: {
  owner: string;
  repo: string;
  run: WorkflowRun;
  jobs: Job[];
  onOpen: (jobId: number, line?: number) => void;
}) {
  const [all, setAll] = useState(false);
  const shown = all ? jobs : jobs.slice(0, MAX_JOBS);
  return (
    <Panel tone="danger" label="Why it failed" className="flex flex-col gap-4">
      <h2 className="text-ui font-medium">
        Why it failed{" "}
        <span className="font-normal text-muted-foreground">
          {plural(jobs.length, "failed job")}
        </span>
      </h2>
      {shown.map((job, i) => (
        <FailedJob
          key={job.id}
          owner={owner}
          repo={repo}
          run={run}
          job={job}
          withLog={i < WITH_LOG}
          onOpen={onOpen}
        />
      ))}
      {shown.length < jobs.length ? (
        <Button size="sm" variant="secondary" className="self-start" onClick={() => setAll(true)}>
          Show {plural(jobs.length - shown.length, "more failed job")}
        </Button>
      ) : null}
    </Panel>
  );
}

function FailedJob({
  owner,
  repo,
  run,
  job,
  withLog,
  onOpen,
}: {
  owner: string;
  repo: string;
  run: WorkflowRun;
  job: Job;
  withLog: boolean;
  onOpen: (jobId: number, line?: number) => void;
}) {
  const annotations = useJobAnnotations(owner, repo, job.id);
  const log = useJobLog(owner, repo, job, withLog);
  const step = failedStep(job);
  const excerpt = useMemo(
    () => (log.state === "ready" ? jobFailure(job, log.lines, log.split) : null),
    [job, log.state, log.lines, log.split],
  );
  const useful = usefulAnnotations(annotations.data ?? []).filter(
    (a) => a.annotation_level === "failure",
  );
  const generic = annotations.data?.find((a) => isGeneric(a.message));
  const loading = annotations.isPending || (withLog && log.state === "loading");
  return (
    <article className="flex min-w-0 flex-col gap-2">
      <button
        type="button"
        onClick={() => onOpen(job.id)}
        className="group flex min-w-0 cursor-pointer items-center gap-2 self-start rounded-sm text-left text-ui outline-none focus-visible:ring-1 focus-visible:ring-ring"
      >
        <StatusIcon variant={toUiStatus(job.status, job.conclusion).kind} className="shrink-0" />
        <span className="min-w-0 wrap-anywhere">
          <span className="font-medium group-hover:underline">{job.name}</span>
          {step ? <span className="text-muted-foreground"> failed in “{step.name}”</span> : null}
        </span>
        <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
      </button>
      <AnnotationList owner={owner} repo={repo} sha={run.head_sha} annotations={useful} limit={5} />
      {excerpt ? (
        <button
          type="button"
          onClick={() => onOpen(job.id, excerpt.focus + 1)}
          title="Open the log here"
          aria-label={`Open the log of ${job.name} at line ${excerpt.focus + 1}`}
          className="font-feature-settings-code [font-feature-settings:'calt'_0,'liga'_0]! w-full cursor-pointer overflow-hidden rounded-lg border border-border bg-(--color-code-bg) py-2 text-left text-code leading-[18px] outline-none hover:border-(--color-control-border) focus-visible:ring-1 focus-visible:ring-ring"
          style={{ fontFamily: "var(--font-code)" }}
        >
          {log.lines.slice(excerpt.from, excerpt.to).map((line, i) =>
            line.kind === "group-end" ? null : (
              <span
                // biome-ignore lint/suspicious/noArrayIndexKey: a finished log's lines never move.
                key={i}
                className="flex items-start"
              >
                <span
                  className="shrink-0 px-3 text-right tabular-nums text-(--color-fg-faint)"
                  style={{ minWidth: `calc(${String(excerpt.to).length}ch + 24px)` }}
                >
                  {excerpt.from + i + 1}
                </span>
                <span className="line-clamp-4 min-w-0 pr-3 wrap-anywhere whitespace-pre-wrap">
                  <LogText line={line} plain />
                </span>
              </span>
            ),
          )}
        </button>
      ) : loading ? (
        <Skeleton className="h-16 w-full" />
      ) : useful.length ? null : (
        <p className="text-ui text-muted-foreground">
          {generic?.message ??
            (job.conclusion === "timed_out"
              ? "The job ran out of time."
              : "GitHub reported no reason. Open the job to read its log.")}
        </p>
      )}
    </article>
  );
}

/** What the job's tools and GitHub itself reported, with the file when there is one. */
export function AnnotationList({
  owner,
  repo,
  sha,
  annotations,
  limit,
}: {
  owner: string;
  repo: string;
  sha: string;
  annotations: Annotation[];
  limit: number;
}) {
  const [all, setAll] = useState(false);
  if (!annotations.length) return null;
  const shown = all ? annotations : annotations.slice(0, limit);
  return (
    <ul className="flex flex-col gap-1.5">
      {shown.map((a, i) => {
        const level = LEVEL[a.annotation_level];
        const file = annotationFile(a);
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: annotations have no id and never reorder.
          <li key={i} className="flex items-start gap-2 text-ui">
            <level.icon className={cn("mt-0.5 size-3.5 shrink-0", level.tone)} aria-hidden />
            <span className="min-w-0 wrap-anywhere whitespace-pre-wrap">
              <span className="sr-only">{level.name}: </span>
              {a.title && a.title !== a.message ? (
                <span className="font-medium">{a.title} </span>
              ) : null}
              {all ? a.message : clip(a.message)}
              {file ? (
                <>
                  {" "}
                  <Link
                    to="/$owner/$repo/code"
                    params={{ owner, repo }}
                    search={{ path: file.path, view: "blob", branch: sha }}
                    hash={file.line > 0 ? `L${file.line}` : undefined}
                    className="font-mono text-caption text-muted-foreground hover:text-foreground hover:underline"
                  >
                    {file.path}
                    {file.line > 0 ? `:${file.line}` : ""}
                  </Link>
                </>
              ) : null}
            </span>
          </li>
        );
      })}
      {shown.length < annotations.length ? (
        <li>
          <Button size="xs" variant="ghost" onClick={() => setAll(true)}>
            Show {annotations.length - shown.length} more
          </Button>
        </li>
      ) : null}
    </ul>
  );
}

const clip = (message: string) =>
  message.length > 400 ? `${message.slice(0, 400).trimEnd()}…` : message;

/** Above a job's log: the step that failed it and what was reported. */
export function JobReport({
  owner,
  repo,
  sha,
  job,
}: {
  owner: string;
  repo: string;
  sha: string;
  job: Job;
}) {
  const failed = failedStep(job);
  const query = useJobAnnotations(owner, repo, job.id, job.status === "completed");
  const useful = usefulAnnotations(query.data ?? []);
  const errors = useful.filter((a) => a.annotation_level === "failure");
  const others = useful.filter((a) => a.annotation_level !== "failure");
  const [open, setOpen] = useState(false);
  const generic = query.data?.find((a) => isGeneric(a.message));
  const isFailed = !!failed || errors.length > 0 || job.conclusion === "timed_out";
  if (!isFailed && !others.length) return null;
  return (
    <Panel
      tone={isFailed ? "danger" : undefined}
      label={isFailed ? "Why it failed" : "Annotations"}
      className="flex flex-col gap-2 px-4 py-3"
    >
      {isFailed ? (
        <p className="text-ui wrap-anywhere">
          {failed ? (
            <>
              Failed in <span className="font-medium">{failed.name}</span>
            </>
          ) : (
            "This job failed"
          )}
          {!errors.length && generic ? (
            <span className="text-muted-foreground"> · {firstLine(generic.message)}</span>
          ) : null}
        </p>
      ) : null}
      <AnnotationList owner={owner} repo={repo} sha={sha} annotations={errors} limit={3} />
      {others.length ? (
        open ? (
          <AnnotationList owner={owner} repo={repo} sha={sha} annotations={others} limit={10} />
        ) : (
          <Button
            size="xs"
            variant="ghost"
            className="-ml-2 self-start text-muted-foreground"
            onClick={() => setOpen(true)}
          >
            Show {plural(others.length, "warning or notice", "warnings and notices")}
          </Button>
        )
      ) : null}
    </Panel>
  );
}
