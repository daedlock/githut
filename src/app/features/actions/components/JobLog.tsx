import { useRouter } from "@tanstack/react-router";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  ArrowDown,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Clock3,
  Copy,
  Download,
  Ellipsis,
  ExternalLink,
  Link2,
  Search,
  WrapText,
  X,
} from "lucide-react";
import {
  type KeyboardEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { copyText } from "@/app/components/repo/downloads";
import { Button } from "@/app/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/app/components/ui/dropdown-menu";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@/app/components/ui/input-group";
import { StatusIcon } from "@/app/components/ui/StatusPill";
import { Skeleton, SkeletonGroup } from "@/app/components/ui/skeleton";
import { Toggle } from "@/app/components/ui/toggle";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/app/components/ui/tooltip";
import { useDebouncedValue } from "@/app/hooks/useDebouncedValue";
import { cn } from "@/app/lib/cn";
import { describeError } from "@/app/lib/github/errors";
import { downloadText } from "../lib/download";
import { failedStep, jobFailure } from "../lib/failure";
import {
  buildRows,
  findMatches,
  type LogRow,
  locate,
  MAX_ROWS,
  plainText,
  rowOfLine,
  stepMatch,
} from "../lib/logView";
import { statusLabel, toUiStatus } from "../lib/statusMap";
import { type LogState, useJobLog } from "../lib/useJobLog";
import { useLogPrefs } from "../lib/useLogPrefs";
import type { Job, Step } from "../schemas";
import { JobDuration } from "./Duration";
import { LogLineRow } from "./LogLineRow";

const STEP_HEIGHT = 32;
const LINE_HEIGHT = 18;

const toggled = (set: ReadonlySet<number>, value: number) => {
  const next = new Set(set);
  if (!next.delete(value)) next.add(value);
  return next;
};
const having = (set: ReadonlySet<number>, value: number | undefined) =>
  value === undefined || set.has(value) ? set : new Set(set).add(value);

/**
 * A job's steps and its log in one scrolling list. It opens on what matters:
 * the linked line, else the lines that failed the job, else the running step.
 */
export function JobLog({
  owner,
  repo,
  job,
  line,
  onLineChange,
}: {
  owner: string;
  repo: string;
  job: Job;
  /** The linked line, counted from 1 over the whole job. */
  line?: number;
  onLineChange: (line: number | undefined) => void;
}) {
  const router = useRouter();
  const { query: log, lines, split, state, live } = useJobLog(owner, repo, job);
  const [prefs, setPrefs] = useLogPrefs();
  const [openSteps, setOpenSteps] = useState<ReadonlySet<number>>(new Set());
  const [openGroups, setOpenGroups] = useState<ReadonlySet<number>>(new Set());
  const [search, setSearch] = useState("");
  const query = useDebouncedValue(search.trim(), 200);
  const [current, setCurrent] = useState<number | null>(null);
  const [atEnd, setAtEnd] = useState(true);
  const [top, setTop] = useState(0);
  const scroller = useRef<HTMLElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const pending = useRef<number | null>(null);
  const focused = useRef(false);

  const rows = useMemo(
    () => buildRows({ lines, steps: job.steps, split, openSteps, openGroups }),
    [lines, job.steps, split, openSteps, openGroups],
  );
  const matches = useMemo(() => {
    const found = findMatches(lines, query);
    // The part of an overlong log that isn't shown can't be gone to.
    const from = split.reliable ? 0 : lines.length - MAX_ROWS;
    return from > 0 ? found.filter((i) => i >= from) : found;
  }, [lines, query, split]);

  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scroller.current,
    estimateSize: (i) => (rows[i]?.type === "line" ? LINE_HEIGHT : STEP_HEIGHT),
    getItemKey: (i) => rowKey(rows[i]!),
    overscan: 20,
    scrollPaddingStart: STEP_HEIGHT,
  });

  const reveal = useCallback(
    (index: number) => {
      const at = locate(lines, split, index);
      setOpenSteps((open) => having(open, at.step));
      setOpenGroups((open) => having(open, at.group));
      // The rows may only exist after the step has opened.
      pending.current = index;
    },
    [lines, split],
  );

  // Open on the right place once, when the log arrives.
  useEffect(() => {
    if (focused.current || state !== "ready") return;
    focused.current = true;
    if (line && line <= lines.length) return reveal(line - 1);
    const failure = failedStep(job) ? jobFailure(job, lines, split) : null;
    if (failure) return reveal(failure.focus);
    if (!split.reliable) pending.current = lines.length - 1;
  }, [state, line, lines, job, split, reveal]);

  // No dependencies: a line already on screen changes no rows when revealed.
  useLayoutEffect(() => {
    if (pending.current === null) return;
    const row = rowOfLine(rows, pending.current);
    if (row < 0) return;
    pending.current = null;
    virtualizer.scrollToIndex(row, { align: "center" });
  });

  const active = live ? job.steps.find((s) => s.status === "in_progress")?.number : undefined;
  useEffect(() => {
    setOpenSteps((open) => having(open, active));
  }, [active]);
  // Follow a running job until the reader scrolls away.
  const count = rows.length;
  useLayoutEffect(() => {
    if (live && atEnd && count) virtualizer.scrollToIndex(count - 1, { align: "end" });
  }, [live, atEnd, count, virtualizer]);

  const goTo = (index: number | null) => {
    if (index === null) return;
    setCurrent(index);
    reveal(index);
  };
  // A new search starts from its first match.
  const searched = useRef("");
  useEffect(() => {
    if (searched.current === query) return;
    searched.current = query;
    const first = matches[0] ?? null;
    setCurrent(first);
    if (first !== null) reveal(first);
  }, [query, matches, reveal]);

  const selected = line ? line - 1 : null;
  const selectLine = useCallback(
    (index: number) => onLineChange(index + 1 === line ? undefined : index + 1),
    [line, onLineChange],
  );
  const toggleGroup = useCallback(
    (index: number) => setOpenGroups((open) => toggled(open, index)),
    [],
  );

  const onKeyDown = (event: KeyboardEvent) => {
    if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === "f") {
      // The browser's own search only sees the lines on screen.
      if (state !== "ready") return;
      event.preventDefault();
      searchInput.current?.select();
    }
  };

  const items = virtualizer.getVirtualItems();
  const pinned = pinnedStep(rows, items.find((item) => item.end > top)?.index ?? 0);
  const gutter = String(lines.length).length;
  const position = current === null ? -1 : matches.indexOf(current);
  const fileName = `${job.name.replace(/[^\w.-]+/g, "-")}-${job.id}.log`;

  return (
    <section
      aria-label={`Steps and log of ${job.name}`}
      onKeyDown={onKeyDown}
      className="overflow-hidden rounded-lg border border-border bg-(--color-code-bg)"
    >
      {/* biome-ignore lint/a11y/useSemanticElements: a toolbar, not a form. */}
      <div
        role="group"
        aria-label="Log tools"
        className="flex h-10 items-center gap-1 border-b border-border bg-background px-2"
      >
        <InputGroup className="h-7 min-w-0 flex-1 @3xl/pane:max-w-80">
          <InputGroupAddon align="inline-start">
            <Search />
          </InputGroupAddon>
          <InputGroupInput
            ref={searchInput}
            type="search"
            aria-label="Search the log"
            placeholder="Search the log"
            value={search}
            disabled={state !== "ready"}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                goTo(stepMatch(matches, current, e.shiftKey ? -1 : 1));
              } else if (e.key === "Escape" && search) {
                e.stopPropagation();
                setSearch("");
              }
            }}
            className="text-ui [&::-webkit-search-cancel-button]:hidden"
          />
          {query ? (
            <InputGroupAddon align="inline-end" className="gap-0.5">
              <span role="status" className="px-1 text-caption tabular-nums whitespace-nowrap">
                {matches.length
                  ? `${(position + 1).toLocaleString("en-US")} of ${matches.length.toLocaleString("en-US")}`
                  : "No matches"}
              </span>
              <InputGroupButton
                size="icon-xs"
                aria-label="Previous match"
                disabled={!matches.length}
                onClick={() => goTo(stepMatch(matches, current, -1))}
              >
                <ChevronUp />
              </InputGroupButton>
              <InputGroupButton
                size="icon-xs"
                aria-label="Next match"
                disabled={!matches.length}
                onClick={() => goTo(stepMatch(matches, current, 1))}
              >
                <ChevronDown />
              </InputGroupButton>
              <InputGroupButton
                size="icon-xs"
                aria-label="Clear search"
                onClick={() => setSearch("")}
              >
                <X />
              </InputGroupButton>
            </InputGroupAddon>
          ) : null}
        </InputGroup>
        <div className="ml-auto flex shrink-0 items-center gap-1">
          {selected !== null && lines[selected] ? (
            <WithTip label={`Copy link to line ${selected + 1}`}>
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label={`Copy link to line ${selected + 1}`}
                onClick={() =>
                  void copyText(window.location.origin + router.state.location.href, "Link")
                }
              >
                <Link2 />
              </Button>
            </WithTip>
          ) : null}
          <WithTip label="Wrap long lines">
            <Toggle
              size="sm"
              aria-label="Wrap long lines"
              pressed={prefs.wrap}
              onPressedChange={(wrap) => setPrefs({ wrap })}
            >
              <WrapText />
            </Toggle>
          </WithTip>
          <WithTip label="Show timestamps (UTC)">
            <Toggle
              size="sm"
              aria-label="Show timestamps"
              pressed={prefs.timestamps}
              onPressedChange={(timestamps) => setPrefs({ timestamps })}
            >
              <Clock3 />
            </Toggle>
          </WithTip>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="icon-sm" variant="ghost" aria-label="More log actions">
                <Ellipsis />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuItem
                disabled={!log.data}
                onSelect={() => void copyText(plainText(lines), "Log")}
              >
                <Copy />
                Copy the whole log
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled={!log.data}
                onSelect={() => downloadText(log.data ?? "", fileName)}
              >
                <Download />
                Download the raw log
              </DropdownMenuItem>
              {job.html_url ? (
                <DropdownMenuItem asChild>
                  <a href={job.html_url} target="_blank" rel="noreferrer">
                    <ExternalLink />
                    View this job on GitHub
                  </a>
                </DropdownMenuItem>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      <LogNotice
        state={state}
        error={log.error}
        stale={log.isError && lines.length > 0}
        url={job.html_url}
        queued={live}
        onRetry={() => void log.refetch()}
      />

      <div className="relative">
        {pinned ? (
          <button
            type="button"
            onClick={() => virtualizer.scrollToIndex(pinned.row, { align: "start" })}
            title="Go to the start of this step"
            style={{ height: STEP_HEIGHT }}
            className="absolute inset-x-0 top-0 z-30 flex cursor-pointer items-center gap-2 border-b border-border bg-background px-3 text-left text-ui outline-none hover:bg-muted focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring"
          >
            <StatusIcon
              variant={toUiStatus(pinned.step.status, pinned.step.conclusion).kind}
              size={3}
            />
            <span className="min-w-0 truncate">{pinned.step.name}</span>
          </button>
        ) : null}
        <section
          ref={scroller}
          // biome-ignore lint/a11y/noNoninteractiveTabindex: the log must scroll by keyboard.
          tabIndex={0}
          aria-label="Log"
          onScroll={(e) => {
            const el = e.currentTarget;
            setAtEnd(el.scrollHeight - el.scrollTop - el.clientHeight < 24);
            setTop(el.scrollTop);
          }}
          className="font-feature-settings-code [font-feature-settings:'calt'_0,'liga'_0]! max-h-[max(20rem,calc(var(--pane-height,100dvh)-13rem))] overflow-auto text-code leading-[18px] outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring"
          style={{ fontFamily: "var(--font-code)" }}
        >
          <div className="relative min-w-full" style={{ height: virtualizer.getTotalSize() }}>
            {items.map((item) => {
              const row = rows[item.index]!;
              return (
                <div
                  key={item.key}
                  data-index={item.index}
                  ref={virtualizer.measureElement}
                  className={cn("absolute top-0 left-0", prefs.wrap ? "w-full" : "min-w-full")}
                  style={{ transform: `translateY(${item.start}px)` }}
                >
                  {row.type === "line" ? (
                    <LogLineRow
                      line={lines[row.index]!}
                      index={row.index}
                      gutter={gutter}
                      inGroup={row.inGroup}
                      group={row.group}
                      wrap={prefs.wrap}
                      timestamps={prefs.timestamps}
                      query={query}
                      current={!!query && current === row.index}
                      selected={selected === row.index}
                      onSelect={selectLine}
                      onToggleGroup={toggleGroup}
                    />
                  ) : row.type === "step" ? (
                    <StepRow
                      step={row.step}
                      open={row.open}
                      expandable={row.expandable}
                      onToggle={() => setOpenSteps((open) => toggled(open, row.step.number))}
                      onCopy={() => {
                        const range = split.ranges.get(row.step.number);
                        if (range) void copyText(plainText(lines, ...range), "Step log");
                      }}
                    />
                  ) : (
                    <p className="border-y border-border bg-background px-3 py-1.5 font-sans text-caption text-muted-foreground">
                      {row.type === "note"
                        ? row.text
                        : `Full log · ${row.lines.toLocaleString("en-US")} lines. GitHut couldn't tell which lines belong to which step, so it shows them together.`}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </section>
        {state === "loading" ? <LogSkeleton /> : null}
        {live && !atEnd ? (
          <Button
            size="sm"
            variant="secondary"
            className="absolute right-4 bottom-3 z-40 border border-border shadow-md"
            onClick={() => virtualizer.scrollToIndex(rows.length - 1, { align: "end" })}
          >
            <ArrowDown data-icon="inline-start" />
            Jump to latest
          </Button>
        ) : null}
      </div>
    </section>
  );
}

function rowKey(row: LogRow): string | number {
  if (row.type === "line") return row.index;
  return row.type === "step" ? `step-${row.step.number}` : row.type === "note" ? row.id : "full";
}

/** The step whose lines are at the top while its own row has scrolled away. */
function pinnedStep(rows: LogRow[], first: number) {
  if (rows[first]?.type === "step") return null;
  for (let i = first - 1; i >= 0; i--) {
    const row = rows[i]!;
    if (row.type === "full") return null;
    if (row.type === "step") return { row: i, step: row.step };
  }
  return null;
}

function WithTip({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className="inline-flex">{children}</span>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

function StepRow({
  step,
  open,
  expandable,
  onToggle,
  onCopy,
}: {
  step: Step;
  open: boolean;
  expandable: boolean;
  onToggle: () => void;
  onCopy: () => void;
}) {
  const ui = toUiStatus(step.status, step.conclusion);
  const content = (
    <>
      {expandable ? (
        <ChevronRight
          aria-hidden
          className={cn("size-3.5 shrink-0 text-muted-foreground", open && "rotate-90")}
        />
      ) : (
        <span aria-hidden className="size-3.5 shrink-0" />
      )}
      <StatusIcon variant={ui.kind} size={3} className="shrink-0" />
      <span
        className={cn(
          "min-w-0 truncate",
          (ui.kind === "skipped" || !step.started_at) && "text-muted-foreground",
        )}
      >
        {step.name}
      </span>
      <span className="sr-only">{statusLabel(ui)}</span>
      <span className="ml-auto shrink-0 text-caption text-muted-foreground">
        {ui.kind === "skipped" ? "Skipped" : <JobDuration job={step} />}
      </span>
    </>
  );
  return (
    <div
      style={{ height: STEP_HEIGHT }}
      className="group/step flex items-center bg-background font-sans text-ui"
    >
      {expandable ? (
        <button
          type="button"
          aria-expanded={open}
          onClick={onToggle}
          className="flex h-full min-w-0 flex-1 cursor-pointer items-center gap-2 px-3 text-left outline-none hover:bg-muted focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring"
        >
          {content}
        </button>
      ) : (
        <div className="flex h-full min-w-0 flex-1 items-center gap-2 px-3">{content}</div>
      )}
      {open ? (
        <Button
          size="icon-xs"
          variant="ghost"
          className="mr-2"
          aria-label={`Copy the log of ${step.name}`}
          title="Copy this step's log"
          onClick={onCopy}
        >
          <Copy />
        </Button>
      ) : null}
    </div>
  );
}

const NOTICES: Partial<Record<LogState, string>> = {
  live: "GitHub makes the log available when the job finishes. The steps update by themselves, and the log opens here once it's ready.",
  preparing:
    "The job is done. GitHub is still preparing its log, which usually takes a few seconds.",
  gone: "This log is no longer on GitHub. It has expired or was deleted, so only the steps are left.",
  denied: "Your account can't read this log. Logs need read access to the repository.",
};

function LogNotice({
  state,
  error,
  stale,
  url,
  queued,
  onRetry,
}: {
  state: LogState;
  error: unknown;
  stale: boolean;
  url: string | null;
  queued: boolean;
  onRetry: () => void;
}) {
  const text = stale
    ? `Couldn't refresh the log. ${describeError(error)}`
    : state === "error"
      ? `Couldn't load the log. ${describeError(error)}`
      : state === "none"
        ? queued
          ? "Waiting for a runner. The steps appear when the job starts."
          : "This job ended before any of its steps ran, so it has no log."
        : NOTICES[state];
  if (!text) return null;
  const failed = stale || state === "error";
  return (
    <div
      role={failed ? "alert" : "status"}
      className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-border bg-muted px-4 py-2.5 text-ui text-muted-foreground"
    >
      <p className={cn("min-w-0 flex-1 basis-64", failed && "text-destructive")}>{text}</p>
      {failed ? (
        <Button size="sm" variant="secondary" onClick={onRetry}>
          Try again
        </Button>
      ) : state === "live" && url ? (
        <Button asChild size="sm" variant="secondary">
          <a href={url} target="_blank" rel="noreferrer">
            Live output on GitHub
            <ExternalLink data-icon="inline-end" />
          </a>
        </Button>
      ) : null}
    </div>
  );
}

function LogSkeleton() {
  return (
    <SkeletonGroup label="Loading the log" className="skeleton-fade flex flex-col gap-2 p-4">
      {[62, 80, 45, 71].map((width) => (
        <Skeleton key={width} className="h-3" style={{ width: `${width}%` }} />
      ))}
    </SkeletonGroup>
  );
}
