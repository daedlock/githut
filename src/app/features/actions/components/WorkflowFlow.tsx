import { ChevronDown, ChevronUp, Maximize2, Minus, Plus } from "lucide-react";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/app/components/ui/button";
import { StatusIcon } from "@/app/components/ui/StatusPill";
import { Skeleton } from "@/app/components/ui/skeleton";
import { useRepoFile } from "@/app/hooks/useRepoFile";
import { plural } from "../lib/format";
import { statusLabel, toUiStatus } from "../lib/statusMap";
import {
  buildWorkflowGraph,
  type FlowNode,
  GROUP_LIMIT,
  NODE_WIDTH,
  nodeTitle,
  parseWorkflow,
  ROW_HEIGHT,
  shortJobName,
} from "../lib/workflowGraph";
import type { Job, WorkflowRun } from "../schemas";
import { JobDuration } from "./Duration";
import { JobList } from "./JobList";
import { QueryError } from "./Notice";

const MIN_ZOOM = 0.4;
const MAX_ZOOM = 1.5;
// Below this the job names can't be read, so a wide graph scrolls instead.
const MIN_FIT = 0.7;

/** Where a run's workflow file is, or null for the ones GitHub makes up. */
export const workflowPath = (run: WorkflowRun): string | null => {
  const path = run.path.split("@")[0] ?? "";
  return path.startsWith(".github/") ? path : null;
};

/** The jobs as the workflow connects them. */
export const WorkflowFlow = memo(function WorkflowFlow({
  owner,
  repo,
  run,
  jobs,
  jobsPending,
  onSelectJob,
}: {
  owner: string;
  repo: string;
  run: WorkflowRun;
  jobs: Job[];
  jobsPending: boolean;
  onSelectJob: (id: number) => void;
}) {
  const viewport = useRef<HTMLElement>(null);
  const [width, setWidth] = useState(0);
  // Null follows the pane's width.
  const [chosen, setChosen] = useState<number | null>(null);
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const path = workflowPath(run);
  const file = useRepoFile(owner, repo, path ?? "", run.head_sha, { enabled: !!path });
  const graph = useMemo(
    () =>
      buildWorkflowGraph(file.data ? parseWorkflow(file.data.content) : { jobs: [] }, jobs, open),
    [file.data, jobs, open],
  );
  const byId = useMemo(() => new Map(graph.nodes.map((node) => [node.id, node])), [graph.nodes]);
  const drawn = graph.nodes.length > 0;

  useEffect(() => {
    const el = viewport.current;
    if (!el || !drawn) return;
    const observer = new ResizeObserver(() => setWidth(el.clientWidth));
    observer.observe(el);
    return () => observer.disconnect();
  }, [drawn]);

  if (path && file.isPending) return <Skeleton className="h-56 w-full rounded-lg" />;

  const fit = width ? Math.max(MIN_FIT, Math.min(1, width / graph.width)) : 1;
  const zoom = chosen ?? fit;
  const zoomBy = (step: number) =>
    setChosen(Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round((zoom + step) * 10) / 10)));
  const toggle = (id: string) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  return (
    <div className="flex flex-col gap-4">
      {file.isError ? (
        <QueryError
          title="Couldn't read the workflow file, so the connections between jobs are missing."
          error={file.error}
          onRetry={() => void file.refetch()}
        />
      ) : graph.warning ? (
        <p role="status" className="text-ui text-muted-foreground">
          {graph.warning}
        </p>
      ) : null}
      {drawn ? (
        <div className="relative overflow-hidden rounded-lg border border-border bg-(--color-bg-subtle)">
          <section
            ref={viewport}
            className="max-h-[calc(var(--pane-height,100dvh)*0.7)] overflow-auto outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring"
            // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling region must be reachable by keyboard.
            tabIndex={0}
            aria-label="Workflow graph"
          >
            <div
              className="mx-auto"
              style={{ width: graph.width * zoom, height: graph.height * zoom }}
            >
              <div
                className="relative origin-top-left"
                style={{ width: graph.width, height: graph.height, transform: `scale(${zoom})` }}
              >
                <svg
                  className="pointer-events-none absolute inset-0 text-(--color-fg-faint)"
                  width={graph.width}
                  height={graph.height}
                  aria-hidden="true"
                >
                  {graph.edges.map(({ from, to }) => {
                    const a = byId.get(from)!;
                    const b = byId.get(to)!;
                    const x1 = a.x + NODE_WIDTH;
                    const y1 = a.y + a.height / 2;
                    const y2 = b.y + b.height / 2;
                    const middle = (x1 + b.x) / 2;
                    return (
                      <path
                        key={`${from}:${to}`}
                        d={`M ${x1} ${y1} C ${middle} ${y1}, ${middle} ${y2}, ${b.x} ${y2}`}
                        fill="none"
                        stroke="currentColor"
                        strokeWidth={1.5}
                      />
                    );
                  })}
                </svg>
                {graph.nodes.map((node) => (
                  <FlowCard
                    key={node.id}
                    node={node}
                    run={run}
                    jobsPending={jobsPending}
                    open={open.has(node.id)}
                    onToggle={toggle}
                    onSelectJob={onSelectJob}
                  />
                ))}
              </div>
            </div>
          </section>
          <div className="absolute right-2 bottom-2 z-20 flex items-center rounded-md border border-border bg-background">
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label="Zoom out"
              disabled={zoom <= MIN_ZOOM}
              onClick={() => zoomBy(-0.1)}
            >
              <Minus />
            </Button>
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label="Zoom in"
              disabled={zoom >= MAX_ZOOM}
              onClick={() => zoomBy(0.1)}
            >
              <Plus />
            </Button>
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label="Fit to width"
              disabled={chosen === null}
              onClick={() => setChosen(null)}
            >
              <Maximize2 />
            </Button>
          </div>
        </div>
      ) : null}
      {graph.unmatched.length ? (
        <div className="flex flex-col gap-2">
          {drawn ? (
            <p className="px-4 text-caption text-muted-foreground">
              {plural(graph.unmatched.length, "job")} whose place in the graph can't be told
            </p>
          ) : null}
          <JobList jobs={graph.unmatched} onSelect={onSelectJob} />
        </div>
      ) : null}
    </div>
  );
});

function FlowCard({
  node,
  run,
  jobsPending,
  open,
  onToggle,
  onSelectJob,
}: {
  node: FlowNode;
  run: WorkflowRun;
  jobsPending: boolean;
  open: boolean;
  onToggle: (id: string) => void;
  onSelectJob: (id: number) => void;
}) {
  const grouped = node.matrix || node.reusable || node.total > 1;
  return (
    <section
      aria-label={
        node.needs.length ? `${node.name}, runs after ${node.needs.join(", ")}` : node.name
      }
      className="absolute overflow-hidden rounded-lg border border-(--color-control-border) bg-background"
      style={{ left: node.x, top: node.y, width: NODE_WIDTH, height: node.height }}
    >
      {grouped ? (
        <div
          className="flex h-9 items-center gap-2 bg-muted px-3 text-caption font-medium"
          title={node.name}
        >
          <span className="truncate">{nodeTitle(node.name)}</span>
          <span className="ml-auto shrink-0 font-normal text-muted-foreground tabular-nums">
            {node.total
              ? node.done === node.total
                ? plural(node.total, "job")
                : `${node.done} of ${node.total} done`
              : null}
          </span>
        </div>
      ) : null}
      {node.jobs.map((job) => {
        const ui = toUiStatus(job.status, job.conclusion);
        const name = grouped ? shortJobName(job.name, node) : job.name;
        return (
          <button
            key={job.id}
            type="button"
            onClick={() => onSelectJob(job.id)}
            title={`${job.name}: ${statusLabel(ui)}`}
            aria-label={`${job.name}: ${statusLabel(ui)}. Open its log`}
            className="flex w-full cursor-pointer items-center gap-2.5 px-3 text-left text-ui outline-none hover:bg-muted focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring"
            style={{ height: ROW_HEIGHT }}
          >
            <StatusIcon variant={ui.kind} className="shrink-0" />
            <span className="line-clamp-2 min-w-0 flex-1 leading-4 wrap-anywhere">{name}</span>
            <span className="shrink-0 text-caption text-muted-foreground">
              <JobDuration job={job} />
            </span>
          </button>
        );
      })}
      {node.total > GROUP_LIMIT + 1 ? (
        <button
          type="button"
          aria-expanded={open}
          onClick={() => onToggle(node.id)}
          className="flex w-full cursor-pointer items-center gap-2.5 px-3 text-left text-ui text-muted-foreground outline-none hover:bg-muted focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring"
          style={{ height: ROW_HEIGHT }}
        >
          {open ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
          {open ? "Show fewer" : `Show ${node.total - node.jobs.length} more`}
        </button>
      ) : null}
      {node.total ? null : (
        <div className="flex flex-col justify-center px-3 text-ui" style={{ height: ROW_HEIGHT }}>
          {grouped ? null : (
            <p className="truncate" title={node.name}>
              {nodeTitle(node.name)}
            </p>
          )}
          <p className="text-caption text-muted-foreground">
            {jobsPending
              ? "Loading…"
              : run.status === "completed"
                ? "Did not run"
                : node.needs.length
                  ? "Waiting for the jobs before it"
                  : "Not started"}
          </p>
        </div>
      )}
    </section>
  );
}
