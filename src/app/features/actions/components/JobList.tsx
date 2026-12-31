import { ChevronsUpDown, LayoutDashboard } from "lucide-react";
import { useMemo, useState } from "react";
import { Button } from "@/app/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/app/components/ui/command";
import { Input } from "@/app/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/app/components/ui/popover";
import { StatusIcon } from "@/app/components/ui/StatusPill";
import { Skeleton, SkeletonGroup } from "@/app/components/ui/skeleton";
import { cn } from "@/app/lib/cn";
import { groupJobs } from "../lib/groupJobs";
import { statusLabel, toUiStatus } from "../lib/statusMap";
import type { Job } from "../schemas";
import { JobDuration } from "./Duration";

const jobStatus = (job: Job) => toUiStatus(job.status, job.conclusion);

type Props = {
  jobs: Job[];
  jobsPending: boolean;
  /** The job on screen, or undefined for the summary. */
  selected: number | undefined;
  onSelect: (jobId: number | undefined) => void;
};

const MANY = 15;

/** The run's jobs beside its content, for wide panes. */
export function JobNav({ jobs, jobsPending, selected, onSelect }: Props) {
  const [query, setQuery] = useState("");
  const groups = useMemo(() => {
    const q = query.trim().toLowerCase();
    return groupJobs(q ? jobs.filter((job) => job.name.toLowerCase().includes(q)) : jobs);
  }, [jobs, query]);
  const done = jobs.filter((job) => job.status === "completed").length;
  const row =
    "flex h-8 w-full shrink-0 cursor-pointer items-center gap-2 rounded-md px-2 text-left text-ui outline-none hover:bg-muted focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring";
  return (
    <nav aria-label="Run" className="flex min-h-0 flex-col gap-4">
      <button
        type="button"
        onClick={() => onSelect(undefined)}
        aria-current={selected === undefined ? "page" : undefined}
        className={cn(row, selected === undefined && "bg-accent font-medium hover:bg-accent")}
      >
        <LayoutDashboard className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        Summary
      </button>
      <div className="flex min-h-0 flex-col gap-1">
        <h2 className="flex items-center justify-between px-2 text-caption text-muted-foreground">
          Jobs
          {jobs.length ? (
            <span className="tabular-nums" title={`${done} of ${jobs.length} finished`}>
              {done === jobs.length ? jobs.length : `${done}/${jobs.length}`}
            </span>
          ) : null}
        </h2>
        {jobs.length > MANY ? (
          <Input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter jobs"
            aria-label="Filter jobs"
            className="mb-1 h-7 text-ui"
          />
        ) : null}
        <div className="flex max-h-[calc(var(--pane-height,100dvh)-16rem)] flex-col gap-0.5 overflow-y-auto">
          {jobsPending ? (
            <SkeletonGroup label="Loading jobs" className="flex flex-col gap-4 px-2 py-2">
              {[72, 56, 80].map((width) => (
                <Skeleton key={width} className="h-4" style={{ width: `${width}%` }} />
              ))}
            </SkeletonGroup>
          ) : null}
          {groups.map((group) => (
            <div key={group.name ?? `alone-${group.jobs[0]!.job.id}`} className="contents">
              {group.name ? (
                <h3
                  className="mt-2 truncate px-2 text-caption text-muted-foreground"
                  title={group.name}
                >
                  {group.name}
                </h3>
              ) : null}
              {group.jobs.map(({ job, label }) => (
                <button
                  key={job.id}
                  type="button"
                  onClick={() => onSelect(job.id)}
                  aria-current={selected === job.id ? "page" : undefined}
                  title={job.name}
                  className={cn(
                    row,
                    selected === job.id && "bg-accent font-medium hover:bg-accent",
                  )}
                >
                  <StatusIcon variant={jobStatus(job).kind} className="shrink-0" />
                  <span className="min-w-0 flex-1 truncate">{label}</span>
                </button>
              ))}
            </div>
          ))}
          {query && !groups.length ? (
            <p className="px-2 py-2 text-ui text-muted-foreground">No jobs match.</p>
          ) : null}
        </div>
      </div>
    </nav>
  );
}

/** The same choice as one button, for narrow panes. */
export function JobPicker({ jobs, selected, onSelect }: Props) {
  const [open, setOpen] = useState(false);
  const job = jobs.find((j) => j.id === selected);
  const pick = (id?: number) => {
    setOpen(false);
    onSelect(id);
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="outline" className="w-full justify-start" aria-label="Choose a job">
          {job ? (
            <StatusIcon variant={jobStatus(job).kind} />
          ) : (
            <LayoutDashboard data-icon="inline-start" />
          )}
          <span className="min-w-0 truncate">{job?.name ?? "Summary"}</span>
          <span className="ml-auto shrink-0 font-normal text-muted-foreground tabular-nums">
            {jobs.length ? `${jobs.length} ${jobs.length === 1 ? "job" : "jobs"}` : ""}
          </span>
          <ChevronsUpDown data-icon="inline-end" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-(--radix-popover-trigger-width) p-1">
        <Command>
          {jobs.length > 6 ? <CommandInput placeholder="Find a job" className="text-ui" /> : null}
          <CommandList>
            <CommandEmpty className="text-ui">No jobs match.</CommandEmpty>
            <CommandGroup>
              <CommandItem value="Summary" onSelect={() => pick()} className="text-ui">
                <LayoutDashboard />
                Summary
              </CommandItem>
              {jobs.map((j) => (
                <CommandItem
                  key={j.id}
                  value={`${j.name} ${j.id}`}
                  onSelect={() => pick(j.id)}
                  className="text-ui"
                >
                  <StatusIcon variant={jobStatus(j).kind} className="shrink-0" />
                  <span className="min-w-0 wrap-anywhere">{j.name}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

/** Every job with its result and time. */
export function JobList({ jobs, onSelect }: { jobs: Job[]; onSelect: (jobId: number) => void }) {
  return (
    <div className="flex flex-col gap-4">
      {groupJobs(jobs).map((group) => (
        <div key={group.name ?? `alone-${group.jobs[0]!.job.id}`} className="flex flex-col gap-1">
          {group.name ? (
            <h3 className="px-4 text-caption text-muted-foreground wrap-anywhere">{group.name}</h3>
          ) : null}
          {group.jobs.map(({ job, label }) => {
            const ui = jobStatus(job);
            return (
              <button
                key={job.id}
                type="button"
                onClick={() => onSelect(job.id)}
                className="flex w-full cursor-pointer items-start gap-3 rounded-lg px-4 py-2.5 text-left text-ui outline-none hover:bg-muted focus-visible:ring-1 focus-visible:ring-ring"
              >
                <StatusIcon variant={ui.kind} className="mt-0.5 shrink-0" />
                <span className="min-w-0 flex-1 wrap-anywhere">{label}</span>
                <span className="hidden shrink-0 text-muted-foreground @3xl/pane:block">
                  {statusLabel(ui)}
                </span>
                <span className="w-16 shrink-0 text-right text-muted-foreground">
                  <JobDuration job={job} />
                </span>
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}
