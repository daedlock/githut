import { Link, useNavigate } from "@tanstack/react-router";
import {
  ChevronDown,
  ChevronRight,
  Copy,
  ExternalLink,
  FileSearch,
  FileText,
  History,
  Loader2,
  MessageSquare,
  MoreHorizontal,
} from "lucide-react";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { CodeView } from "@/app/components/code/CodeView";
import { ErrorState } from "@/app/components/PageState";
import { Button } from "@/app/components/ui/button";
import { Checkbox } from "@/app/components/ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/app/components/ui/dropdown-menu";
import { Skeleton } from "@/app/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/app/components/ui/tooltip";
import { useRepoFile } from "@/app/hooks/useRepoFile";
import { cn } from "@/app/lib/cn";
import { fileHistoryOpenSearch } from "@/app/lib/fileHistorySearch";
import {
  githubBlobUrl,
  isBinaryPath,
  mediaKindForPath,
  proxyGitHubImage,
  rawFileUrl,
} from "@/app/lib/github/media";
import { tabScrollContainer } from "@/app/lib/tabScope";
import type { DiffReviewHooks } from "./DiffView";
import { DiffView, type DiffViewProps, useDiffMode } from "./DiffView";
import { computePatch } from "./lineDiff";
import { MediaDiff, type MediaSource } from "./MediaDiff";
import { parseUnifiedDiff } from "./parseDiff";
import type { LineKind } from "./types";
import { useCodeTokens } from "./useCodeTokens";

export type FileStatus = "added" | "removed" | "modified" | "renamed" | "copied" | "changed";

/** `DISMISSED` is GitHub's word for "changed since you viewed it". */
export type FileViewedState = "VIEWED" | "UNVIEWED" | "DISMISSED";

/** Open or close a file from outside. A new object is a new request; `render`
 *  draws the diff now rather than when it nears the screen. */
export type FileCommand = { open: boolean; render?: boolean };

export type FileDiffProps = {
  filename: string;
  previousFilename?: string;
  status: FileStatus;
  additions: number;
  deletions: number;
  patch: string | null | undefined;
  lang?: string;
  defaultCollapsed?: boolean;
  className?: string;
  review?: DiffReviewHooks;
  owner?: string;
  repo?: string;
  headRef?: string;
  baseRef?: string;
  /** Commit SHAs for the two sides when known. Contents are read from these
   *  over `headRef`/`baseRef`: they cache forever and resolve for fork PRs,
   *  whose head branch lives in another repository. */
  headSha?: string;
  baseSha?: string;
  /** When true, render flat without sticky header — used inside scroll containers
   *  that don't share the page's nav offset (e.g. the file-history sheet). */
  embedded?: boolean;
  /** Whether the viewer has ticked the file off. Missing: no checkbox. */
  viewed?: FileViewedState;
  onViewedChange?: (filename: string, viewed: boolean) => void;
  commentCount?: number;
  command?: FileCommand;
};

/** Changed lines past which a diff waits for a click, so a lockfile doesn't stall the page. */
const LARGE_DIFF = 1500;

/**
 * Roughly how tall a file's diff will be. Unloaded files hold this much room:
 * were they only as tall as their header, one screen would load dozens.
 */
export function estimateDiffHeight(file: {
  additions: number;
  deletions: number;
  patch: string | null | undefined;
}): number {
  const changed = file.additions + file.deletions;
  // A notice, a preview or a short message takes the place of lines.
  if (!file.patch || changed > LARGE_DIFF) return 80;
  return (changed + 8) * 20;
}

export const FileDiff = memo(function FileDiff({
  filename,
  previousFilename,
  status,
  additions,
  deletions,
  patch,
  lang,
  defaultCollapsed = false,
  className,
  review,
  owner,
  repo,
  headRef,
  baseRef,
  headSha,
  baseSha,
  embedded = false,
  viewed,
  onViewedChange,
  commentCount = 0,
  command,
}: FileDiffProps) {
  const [collapsed, setCollapsed] = useState(defaultCollapsed || viewed === "VIEWED");
  const sectionRef = useRef<HTMLElement>(null);
  const [mounted, setMounted] = useState(false);
  const [contextOpen, setContextOpen] = useState(false);
  const [showLarge, setShowLarge] = useState(false);

  useEffect(() => {
    if (mounted) return;
    const el = sectionRef.current;
    if (!el) return;
    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) {
          setMounted(true);
          io.disconnect();
        }
      },
      { root: tabScrollContainer(el), rootMargin: "600px 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [mounted]);

  // Ticking a file off folds it; the state can also arrive after the diff.
  const seenViewed = useRef(viewed);
  if (seenViewed.current !== viewed) {
    const before = seenViewed.current;
    seenViewed.current = viewed;
    if (viewed === "VIEWED") setCollapsed(true);
    else if (before === "VIEWED") setCollapsed(false);
  }
  const seenCommand = useRef(command);
  if (seenCommand.current !== command) {
    seenCommand.current = command;
    if (command) {
      setCollapsed(!command.open);
      if (command.render) setMounted(true);
    }
  }

  const mediaKind = mediaKindForPath(filename);
  const binaryPath = isBinaryPath(filename);
  const hasPatch = !!patch;
  const contextTarget = getContextTarget({ filename, previousFilename, status, headRef, baseRef });
  const contentHead = headSha ?? headRef;
  const contentBase = baseSha ?? baseRef;
  const isLarge = additions + deletions > LARGE_DIFF && !showLarge;

  const media = useMemo(
    () =>
      mediaKind && owner && repo
        ? buildMediaSources({
            owner,
            repo,
            filename,
            previousFilename,
            status,
            headRef: contentHead,
            baseRef: contentBase,
          })
        : null,
    [mediaKind, owner, repo, filename, previousFilename, status, contentHead, contentBase],
  );
  const githubTarget = getContextTarget({
    filename,
    previousFilename,
    status,
    headRef: contentHead,
    baseRef: contentBase,
  });
  const githubHref =
    owner && repo && githubTarget
      ? githubBlobUrl(owner, repo, githubTarget.ref, githubTarget.path)
      : undefined;

  function toggleViewed(next: boolean) {
    onViewedChange?.(filename, next);
    // Folding a file scrolled past its start would throw the page to the
    // middle of some later file, so go back to where this one began.
    const el = sectionRef.current;
    const pane = tabScrollContainer(el);
    if (next && el && el.getBoundingClientRect().top < (pane?.getBoundingClientRect().top ?? 0))
      (el.closest("[data-filename]") ?? el).scrollIntoView({ block: "start" });
  }

  const slash = filename.lastIndexOf("/");
  const name = filename.slice(slash + 1);
  const directory = slash < 0 ? "" : filename.slice(0, slash);
  const renamed =
    (status === "renamed" || status === "copied") &&
    previousFilename &&
    previousFilename !== filename;

  const diffView = (text: string) => (
    <DiffInMode
      patch={text}
      lang={lang}
      review={review}
      owner={owner}
      repo={repo}
      path={filename}
      headRef={status === "removed" ? undefined : contentHead}
    />
  );

  return (
    <section
      ref={sectionRef}
      aria-label={filename}
      className={cn("@container/file overflow-visible", className)}
    >
      <div
        className={cn(
          // The page color behind the rounded corners hides code scrolling under them.
          "isolate bg-background",
          embedded
            ? "relative z-[1]"
            : "sticky top-[calc(var(--diff-toolbar-height,40px)-1px)] z-[5]",
        )}
      >
        <header
          className={cn(
            "flex h-10 items-center gap-2 rounded-t-lg border border-border bg-muted pr-1.5 pl-1.5",
            collapsed && "rounded-b-lg",
          )}
        >
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            onClick={() => setCollapsed((c) => !c)}
            aria-expanded={!collapsed}
            aria-label={collapsed ? `Expand ${name}` : `Collapse ${name}`}
          >
            {collapsed ? <ChevronRight /> : <ChevronDown />}
          </Button>

          <StatusBadge status={status} />

          <div
            className="flex min-w-0 flex-1 items-baseline gap-2"
            title={renamed ? `${previousFilename} → ${filename}` : filename}
          >
            {owner && repo && contextTarget && mounted ? (
              <Link
                to="/$owner/$repo/code"
                params={{ owner, repo }}
                search={{ path: contextTarget.path, view: "blob", branch: contextTarget.ref }}
                className="max-w-full shrink-0 truncate rounded-sm font-mono text-code text-foreground outline-none hover:underline focus-visible:ring-1 focus-visible:ring-ring"
              >
                {name}
              </Link>
            ) : (
              <span className="max-w-full shrink-0 truncate font-mono text-code text-foreground">
                {name}
              </span>
            )}
            {(renamed || directory) && (
              // Cut from the left: the folders nearest the file say the most.
              <span className="min-w-0 truncate text-left font-mono text-caption text-muted-foreground [direction:rtl]">
                <bdi dir="ltr">{renamed ? `was ${previousFilename}` : directory}</bdi>
              </span>
            )}
          </div>

          {commentCount > 0 && (
            <span className="flex shrink-0 items-center gap-1 text-caption text-muted-foreground">
              <MessageSquare className="size-3.5" aria-hidden />
              <span className="tabular-nums">{commentCount}</span>
              <span className="sr-only">{commentCount === 1 ? "comment" : "comments"}</span>
            </span>
          )}
          <ChangeStats additions={additions} deletions={deletions} />

          {mounted && viewed && onViewedChange && (
            <ViewedToggle state={viewed} onChange={toggleViewed} />
          )}
          {mounted && owner && repo && (
            <FileMenu
              filename={filename}
              owner={owner}
              repo={repo}
              target={contextTarget}
              githubHref={githubHref}
              contextOpen={contextOpen}
              onToggleContext={
                contextTarget && !binaryPath
                  ? () => {
                      setContextOpen((open) => !open);
                      setCollapsed(false);
                    }
                  : undefined
              }
              onComment={
                review?.onCommentFile &&
                (() => {
                  setCollapsed(false);
                  review.onCommentFile!();
                })
              }
            />
          )}
        </header>
      </div>

      {!collapsed && !mounted && (
        <div style={{ height: estimateDiffHeight({ additions, deletions, patch }) }} />
      )}
      {!collapsed && mounted && (
        <div className="overflow-hidden rounded-b-lg border border-t-0 border-border bg-[var(--color-code-bg)]">
          {contextOpen && owner && repo && contextTarget && (
            <FileContextPanel
              owner={owner}
              repo={repo}
              path={contextTarget.path}
              refName={githubTarget?.ref ?? contextTarget.ref}
              lang={lang}
              patch={patch}
              status={status}
            />
          )}
          {mediaKind && media && (
            <MediaDiff
              kind={mediaKind}
              status={status}
              before={media.before}
              after={media.after}
              className={cn(hasPatch && "border-b border-border")}
            />
          )}
          {isLarge ? (
            <>
              <FileComments review={review} />
              <DiffNotice
                text={`Large diff: ${(additions + deletions).toLocaleString("en-US")} changed lines.`}
              >
                <Button size="xs" variant="outline" onClick={() => setShowLarge(true)}>
                  Load diff
                </Button>
              </DiffNotice>
            </>
          ) : hasPatch ? (
            diffView(patch)
          ) : media ? (
            <FileComments review={review} />
          ) : (
            <MissingPatch
              owner={owner}
              repo={repo}
              filename={filename}
              previousFilename={previousFilename}
              status={status}
              omitted={additions > 0 || deletions > 0}
              autoLoad={showLarge}
              binaryPath={binaryPath}
              head={contentHead}
              base={contentBase}
              githubHref={githubHref}
              review={review}
              render={diffView}
            />
          )}
        </div>
      )}
    </section>
  );
});

/** Reads the mode here, so switching it leaves files without a drawn diff alone. */
function DiffInMode(props: Omit<DiffViewProps, "mode">) {
  return <DiffView {...props} mode={useDiffMode()} />;
}

const NO_LINES: ReadonlyMap<string, number> = new Map();

/** A file's comments when there are no lines to put them on. */
function FileComments({ review }: { review: DiffReviewHooks | undefined }) {
  const FileSection = review?.FileSection;
  return FileSection ? <FileSection shown={NO_LINES} /> : null;
}

function DiffNotice({ text, children }: { text: string; children?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-2 px-4 py-6 text-center text-ui text-muted-foreground">
      <span>{text}</span>
      {children}
    </div>
  );
}

/** Both versions together: more than this takes too long to compare in the page. */
const MAX_COMPARE_BYTES = 6 * 1024 * 1024;

/**
 * A file GitHub sent no diff for: a rename, a binary, or one past its size
 * limits. For the last kind the two versions can still be compared here.
 */
function MissingPatch({
  owner,
  repo,
  filename,
  previousFilename,
  status,
  omitted,
  autoLoad,
  binaryPath,
  head,
  base,
  githubHref,
  review,
  render,
}: {
  owner?: string;
  repo?: string;
  filename: string;
  previousFilename?: string;
  status: FileStatus;
  /** GitHub counted changed lines but left them out. */
  omitted: boolean;
  autoLoad: boolean;
  binaryPath: boolean;
  head?: string;
  base?: string;
  githubHref?: string;
  review?: DiffReviewHooks;
  render: (patch: string) => React.ReactNode;
}) {
  const [wanted, setWanted] = useState(autoLoad);
  const needsHead = status !== "removed";
  const needsBase = status !== "added";
  const headFile = useRepoFile(owner ?? "", repo ?? "", filename, head, {
    enabled: wanted && needsHead && !!head,
  });
  const baseFile = useRepoFile(owner ?? "", repo ?? "", previousFilename ?? filename, base, {
    enabled: wanted && needsBase && !!base,
  });
  const files = [needsBase ? baseFile : null, needsHead ? headFile : null].filter(
    (q) => q !== null,
  );
  const failed = files.find((q) => q.isError);
  const ready = wanted && files.every((q) => q.data);
  const kinds = files.map((q) => q.data?.kind);
  const size = files.reduce((n, q) => n + (q.data?.size ?? 0), 0);
  const isText = kinds.every((k) => k === "text");
  const patch = useMemo(() => {
    if (!ready || !isText || size > MAX_COMPARE_BYTES) return null;
    return computePatch(
      needsBase ? (baseFile.data?.content ?? "") : "",
      needsHead ? (headFile.data?.content ?? "") : "",
    ).patch;
  }, [ready, isText, size, needsBase, needsHead, baseFile.data, headFile.data]);

  if (patch) return render(patch);

  const github = githubHref && (
    <Button size="xs" variant="outline" asChild>
      <a href={githubHref} target="_blank" rel="noopener noreferrer">
        Open on GitHub
        <ExternalLink data-icon="inline-end" />
      </a>
    </Button>
  );
  const canLoad = !!owner && !!repo && (!needsHead || !!head) && (!needsBase || !!base);
  let notice: React.ReactNode;
  if (binaryPath)
    notice = <DiffNotice text="Binary file, so there is no text to compare.">{github}</DiffNotice>;
  else if (failed)
    notice = (
      <ErrorState
        className="py-6"
        title="Couldn't load the file to compare"
        error={failed.error}
        onRetry={() => {
          for (const q of files) if (q.isError) void q.refetch();
        }}
      />
    );
  else if (ready && kinds.includes("binary"))
    notice = <DiffNotice text="Binary file, so there is no text to compare.">{github}</DiffNotice>;
  else if (ready && kinds.includes("submodule"))
    notice = <DiffNotice text="This submodule points to another commit.">{github}</DiffNotice>;
  else if (ready && (!isText || size > MAX_COMPARE_BYTES))
    notice = <DiffNotice text="This file is too large to compare here.">{github}</DiffNotice>;
  else if (ready)
    notice = (
      <DiffNotice text="The contents are the same. Only the file's name or permissions changed." />
    );
  else if (wanted)
    notice = (
      <div className="flex justify-center px-4 py-6">
        <Loader2 className="size-4 animate-spin text-muted-foreground" aria-label="Loading diff" />
      </div>
    );
  else if ((status === "renamed" || status === "copied") && !omitted)
    notice = (
      <DiffNotice text={`${status === "renamed" ? "Renamed" : "Copied"} without changes.`} />
    );
  else
    notice = (
      <DiffNotice
        text={
          omitted
            ? "GitHub left this diff out because it is too large."
            : "GitHub sent no diff for this file. It may be empty, binary, or have new permissions."
        }
      >
        {canLoad && (
          <Button size="xs" variant="outline" onClick={() => setWanted(true)}>
            Load diff
          </Button>
        )}
        {!canLoad && github}
      </DiffNotice>
    );
  return (
    <>
      <FileComments review={review} />
      {notice}
    </>
  );
}

function ViewedToggle({
  state,
  onChange,
}: {
  state: FileViewedState;
  onChange: (viewed: boolean) => void;
}) {
  const changed = state === "DISMISSED";
  const label = changed ? "Changed since viewed" : "Viewed";
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        {/* biome-ignore lint/a11y/noLabelWithoutControl: the checkbox inside is the control */}
        <label className="flex h-6 shrink-0 cursor-pointer items-center gap-1.5 rounded-md px-1.5 text-caption text-muted-foreground hover:text-foreground">
          <Checkbox
            checked={state === "VIEWED"}
            onCheckedChange={(next) => onChange(next === true)}
            aria-label={label}
          />
          <span className={cn("hidden @sm/file:inline", changed && "text-[var(--color-warning)]")}>
            {label}
          </span>
        </label>
      </TooltipTrigger>
      <TooltipContent>
        {changed
          ? "This file changed after you viewed it"
          : state === "VIEWED"
            ? "Mark as not viewed"
            : "Mark as viewed and collapse"}
      </TooltipContent>
    </Tooltip>
  );
}

function FileMenu({
  filename,
  owner,
  repo,
  target,
  githubHref,
  contextOpen,
  onToggleContext,
  onComment,
}: {
  filename: string;
  owner: string;
  repo: string;
  target: ContextTarget | null;
  githubHref: string | undefined;
  contextOpen: boolean;
  onToggleContext?: () => void;
  onComment?: () => void;
}) {
  const navigate = useNavigate();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label={`More for ${filename}`}
          title="More"
        >
          <MoreHorizontal />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52">
        {onComment && (
          <>
            <DropdownMenuItem onSelect={onComment}>
              <MessageSquare />
              Comment on file
            </DropdownMenuItem>
            <DropdownMenuSeparator />
          </>
        )}
        <DropdownMenuItem
          onSelect={() => {
            navigator.clipboard.writeText(filename).then(
              () => toast.success("Path copied"),
              () => toast.error("Couldn't copy the path"),
            );
          }}
        >
          <Copy />
          Copy path
        </DropdownMenuItem>
        {target && (
          <DropdownMenuItem asChild>
            <Link
              to="/$owner/$repo/code"
              params={{ owner, repo }}
              search={{ path: target.path, view: "blob", branch: target.ref }}
            >
              <FileText />
              View file
            </Link>
          </DropdownMenuItem>
        )}
        {onToggleContext && (
          <DropdownMenuItem onSelect={onToggleContext}>
            <FileSearch />
            {contextOpen ? "Hide whole file" : "Show whole file here"}
          </DropdownMenuItem>
        )}
        {target && (
          <DropdownMenuItem
            onSelect={() =>
              navigate({
                to: ".",
                // The sheet's keys sit on top of whatever this route has.
                search: ((prev: Record<string, unknown>) => ({
                  ...prev,
                  ...fileHistoryOpenSearch({
                    path: target.path,
                    sha: target.ref,
                    branch: target.ref,
                  }),
                })) as never,
                resetScroll: false,
              })
            }
          >
            <History />
            File history
          </DropdownMenuItem>
        )}
        {githubHref && (
          <DropdownMenuItem asChild>
            <a href={githubHref} target="_blank" rel="noopener noreferrer">
              <ExternalLink />
              Open on GitHub
            </a>
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

type ContextTarget = { path: string; ref: string };

function getContextTarget({
  filename,
  previousFilename,
  status,
  headRef,
  baseRef,
}: {
  filename: string;
  previousFilename?: string;
  status: FileStatus;
  headRef?: string;
  baseRef?: string;
}): ContextTarget | null {
  if (status === "removed") {
    return baseRef ? { path: previousFilename ?? filename, ref: baseRef } : null;
  }
  return headRef ? { path: filename, ref: headRef } : null;
}

/**
 * Which versions of a media file to show. Added files only have an "after",
 * removed files only a "before"; everything else gets both sides, reading the
 * old side from `previousFilename` for renames and copies.
 */
function buildMediaSources({
  owner,
  repo,
  filename,
  previousFilename,
  status,
  headRef,
  baseRef,
}: {
  owner: string;
  repo: string;
  filename: string;
  previousFilename?: string;
  status: FileStatus;
  headRef?: string;
  baseRef?: string;
}): { before?: MediaSource; after?: MediaSource } | null {
  const before =
    status !== "added" && baseRef
      ? toMediaSource(owner, repo, baseRef, previousFilename ?? filename)
      : undefined;
  const after =
    status !== "removed" && headRef ? toMediaSource(owner, repo, headRef, filename) : undefined;
  return before || after ? { before, after } : null;
}

function toMediaSource(owner: string, repo: string, ref: string, path: string): MediaSource {
  return {
    src: proxyGitHubImage(rawFileUrl(owner, repo, ref, path)),
    href: githubBlobUrl(owner, repo, ref, path),
    ref,
    path,
  };
}

export function FileContextPanel({
  owner,
  repo,
  path,
  refName,
  lang = "text",
  patch,
  status,
  loadingVariant = "skeleton",
}: {
  owner: string;
  repo: string;
  path: string;
  refName: string;
  lang?: string;
  patch: string | null | undefined;
  status: FileStatus;
  /** "skeleton" (default) shows shimmer placeholders. "spinner" shows a
   *  small centered loader — better when the panel sits above other live
   *  content (e.g. a diff in a stepped journey) where the placeholders
   *  would clash with what's already on screen. */
  loadingVariant?: "skeleton" | "spinner";
}) {
  const fileQuery = useRepoFile(owner, repo, path, refName);
  const content = fileQuery.data?.content ?? "";
  const { data: tokenLines } = useCodeTokens(content, lang);
  const highlights = useMemo(() => buildLineHighlights(patch, status), [patch, status]);

  return (
    <div className="border-b border-border bg-[var(--color-code-bg)]">
      <div className="flex h-8 items-center gap-2 bg-muted px-3 font-mono text-caption text-muted-foreground">
        <span className="shrink-0 font-sans text-foreground">Whole file</span>
        <span className="truncate">{path}</span>
      </div>
      {fileQuery.isError ? (
        <ErrorState
          className="py-6"
          title="Couldn't load the file"
          error={fileQuery.error}
          onRetry={() => void fileQuery.refetch()}
        />
      ) : fileQuery.isPending || !tokenLines ? (
        loadingVariant === "spinner" ? (
          <div className="flex h-32 items-center justify-center">
            <Loader2
              className="size-4 animate-spin text-muted-foreground"
              aria-label="Loading file"
            />
          </div>
        ) : (
          <div className="skeleton-fade flex flex-col gap-1.5 p-3">
            {CONTEXT_SKELETON_WIDTHS.map((width) => (
              <Skeleton key={width} className="h-4" style={{ width }} />
            ))}
          </div>
        )
      ) : fileQuery.data.kind !== "text" ? (
        <p className="px-4 py-6 text-center text-ui text-muted-foreground">
          {fileQuery.data.kind === "oversize"
            ? "This file is too large to show here."
            : "This file isn't text."}
        </p>
      ) : (
        <CodeView lines={tokenLines} lineHighlights={highlights} className="max-h-[52vh]" />
      )}
    </div>
  );
}

const CONTEXT_SKELETON_WIDTHS = ["58%", "74%", "46%", "82%", "61%", "70%"] as const;

function buildLineHighlights(
  patch: string | null | undefined,
  status: FileStatus,
): ReadonlyMap<number, LineKind> {
  const highlights = new Map<number, LineKind>();
  for (const hunk of parseUnifiedDiff(patch)) {
    for (const line of hunk.lines) {
      if (status === "removed") {
        if (line.kind === "del" && line.oldNum) highlights.set(line.oldNum, "removed");
      } else if (line.kind === "add" && line.newNum) {
        highlights.set(line.newNum, "added");
      }
    }
  }
  return highlights;
}

function StatusBadge({ status }: { status: FileStatus }) {
  const label =
    status === "added"
      ? "A"
      : status === "removed"
        ? "D"
        : status === "renamed"
          ? "R"
          : status === "copied"
            ? "C"
            : "M";
  const tone =
    status === "added"
      ? "text-[var(--diff-add-marker)]"
      : status === "removed"
        ? "text-[var(--diff-del-marker)]"
        : "text-[var(--color-fg-faint)]";
  return (
    <span
      role="img"
      aria-label={status}
      title={status}
      className={cn("shrink-0 font-mono text-caption font-bold", tone)}
    >
      {label}
    </span>
  );
}

function ChangeStats({ additions, deletions }: { additions: number; deletions: number }) {
  const total = additions + deletions || 1;
  const squares: Array<"add" | "del" | "empty"> = [];
  let aLeft = additions > 0 ? Math.max(1, Math.round((additions / total) * 5)) : 0;
  let dLeft = deletions > 0 ? Math.max(1, Math.round((deletions / total) * 5)) : 0;
  while (aLeft + dLeft > 5) {
    if (aLeft >= dLeft) aLeft--;
    else dLeft--;
  }
  for (let i = 0; i < aLeft; i++) squares.push("add");
  for (let i = 0; i < dLeft; i++) squares.push("del");
  while (squares.length < 5) squares.push("empty");
  return (
    <div className="flex shrink-0 items-center gap-1.5">
      <span className="font-mono text-caption tabular-nums text-[var(--diff-add-marker)]">
        +{additions}
      </span>
      <span className="font-mono text-caption tabular-nums text-[var(--diff-del-marker)]">
        −{deletions}
      </span>
      <span className="hidden items-center gap-px @sm/file:flex" aria-hidden>
        {squares.map((kind, i) => (
          <span
            // biome-ignore lint/suspicious/noArrayIndexKey: five fixed squares.
            key={i}
            className={cn(
              "size-[7px] rounded-[2px]",
              kind === "add" && "bg-[var(--diff-add-marker)]",
              kind === "del" && "bg-[var(--diff-del-marker)]",
              kind === "empty" && "bg-[var(--color-border-strong)]",
            )}
          />
        ))}
      </span>
    </div>
  );
}
