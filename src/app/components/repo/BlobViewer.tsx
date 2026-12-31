import { Link, useNavigate } from "@tanstack/react-router";
import {
  Copy,
  Download,
  Ellipsis,
  ExternalLink,
  FileWarning,
  FolderGit2,
  Link as LinkIcon,
  Pencil,
  Trash2,
  WrapText,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { type ActiveLineRange, CodeView, useCodeTokens } from "@/app/components/code";
import { FileHistoryTrigger } from "@/app/components/code/FileHistoryTrigger";
import type { CodeLine } from "@/app/components/code/types";
import { MarkupRenderer } from "@/app/components/MarkupRenderer";
import { EmptyState } from "@/app/components/PageState";
import { BlameView } from "@/app/components/repo/BlameView";
import { BlobMedia } from "@/app/components/repo/BlobMedia";
import { DeleteFileDialog } from "@/app/components/repo/DeleteFileDialog";
import { copyText, downloadFile } from "@/app/components/repo/downloads";
import { FileHistoryPanel } from "@/app/components/repo/FileHistoryPanel";
import { lineHash, nextLineRange, parseLineInput } from "@/app/components/repo/lineHash";
import { resolveRepoPath } from "@/app/components/repo/markupLinks";
import { NotebookView } from "@/app/components/repo/NotebookView";
import { parseNotebook } from "@/app/components/repo/notebook";
import { Button } from "@/app/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/app/components/ui/dropdown-menu";
import { Input } from "@/app/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/app/components/ui/popover";
import { useRepo } from "@/app/hooks/useRepo";
import type { RepoFile } from "@/app/hooks/useRepoFile";
import { bucketNumber, fileExtension, track } from "@/app/lib/analytics";
import { cn } from "@/app/lib/cn";
import { detectLang } from "@/app/lib/detectLang";
import { formatBytes } from "@/app/lib/github/fileBytes";
import { extensionOf, githubBlobUrl } from "@/app/lib/github/media";
import { toInternalHref } from "@/app/lib/githubUrl";

/** Past these, colouring a file holds up the page for longer than it helps. */
const HIGHLIGHT_BYTES = 512 * 1024;
const HIGHLIGHT_LINE = 20_000;
/** Same for laying it out as a document. */
const RENDER_BYTES = 2 * 1024 * 1024;

const NO_LINES: CodeLine[] = [];
const WRAP_KEY = "githut-wrap-code";

function dirname(path: string): string {
  const i = path.lastIndexOf("/");
  return i === -1 ? "" : path.slice(0, i);
}

function findFirstMatchingLine(
  lines: string[],
  query: string | undefined,
): ActiveLineRange | undefined {
  const parts = query?.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!parts?.length) return undefined;
  const index = lines.findIndex((line) => {
    const lower = line.toLowerCase();
    return parts.every((part) => lower.includes(part));
  });
  return index >= 0 ? { start: index + 1, end: index + 1 } : undefined;
}

export type BlobMode = "preview" | "source" | "history" | "blame";

const MODE_LABEL: Record<BlobMode, string> = {
  preview: "Preview",
  source: "Source",
  history: "History",
  blame: "Blame",
};

function readWrap(): boolean {
  try {
    return localStorage.getItem(WRAP_KEY) === "1";
  } catch {
    return false;
  }
}

/** Files that read better laid out than as text. */
function isRenderable(path: string, lang: string): boolean {
  return (
    lang === "markdown" ||
    lang === "mdx" ||
    lang === "org" ||
    /^(svg|ipynb)$/.test(extensionOf(path))
  );
}

export function BlobViewer({
  file,
  owner,
  repo,
  ref,
  onBranch = false,
  headSha,
  mode: requestedMode,
  activeLineRange,
  searchQuery,
  onModeChange,
  onLineRangeChange,
  onLoadLarge,
}: {
  file: RepoFile;
  owner: string;
  repo: string;
  ref?: string;
  /** False for a tag or commit, which can't be edited. */
  onBranch?: boolean;
  /** The commit `ref` points at now, for links that keep showing this version. */
  headSha?: string;
  mode?: BlobMode;
  activeLineRange?: ActiveLineRange;
  searchQuery?: string;
  onModeChange?: (mode: BlobMode) => void;
  onLineRangeChange?: (range: ActiveLineRange) => void;
  /** Reads a file that is too big to open without asking. */
  onLoadLarge?: () => void;
}) {
  const lang = detectLang(file.path);
  const isText = file.kind === "text" && !file.lfs;
  const renderable = isText && file.size <= RENDER_BYTES && isRenderable(file.path, lang);
  const rawLines = useMemo(() => file.content.split("\n"), [file.content]);
  // A trailing newline ends the last line; it doesn't start another.
  const lineCount =
    rawLines.length > 1 && rawLines.at(-1) === "" ? rawLines.length - 1 : rawLines.length;

  useEffect(() => {
    track("file_opened", {
      ext: fileExtension(file.path),
      size: bucketNumber(file.size, [1_000, 10_000, 50_000, 250_000, 1_000_000]),
      lines: bucketNumber(lineCount, [50, 200, 500, 1_000, 5_000]),
      binary: file.kind === "binary",
      renderable,
    });
  }, [file.path, file.size, file.kind, lineCount, renderable]);

  const searchLineRange = useMemo(
    () => findFirstMatchingLine(rawLines, searchQuery),
    [rawLines, searchQuery],
  );
  const highlightedLineRange = activeLineRange ?? searchLineRange;

  // A link to a line, or a search hit, is about the source.
  const fallback: BlobMode = renderable && !highlightedLineRange ? "preview" : "source";
  const available: BlobMode[] = [
    ...(renderable ? (["preview"] as const) : []),
    "source",
    "history",
    ...(isText ? (["blame"] as const) : []),
  ];
  const mode = requestedMode && available.includes(requestedMode) ? requestedMode : fallback;
  const assetContext = { owner, repo, ref, basePath: dirname(file.path) };

  const [wrap, setWrap] = useState(readWrap);
  function toggleWrap() {
    setWrap(!wrap);
    try {
      localStorage.setItem(WRAP_KEY, wrap ? "0" : "1");
    } catch {
      // Private windows may refuse: the choice then lasts for this file.
    }
  }

  return (
    <div className="min-w-0 overflow-hidden rounded-lg border border-border bg-background">
      <BlobHeader
        file={file}
        owner={owner}
        repo={repo}
        refName={ref}
        onBranch={onBranch}
        headSha={headSha}
        mode={mode}
        modes={available}
        lineCount={isText ? lineCount : undefined}
        lineRange={mode === "preview" ? undefined : activeLineRange}
        wrap={wrap}
        onToggleWrap={toggleWrap}
        onModeChange={onModeChange}
        onLineRangeChange={onLineRangeChange}
      />
      {mode === "history" ? (
        <FileHistoryPanel
          owner={owner}
          repo={repo}
          path={file.path}
          branch={ref}
          showHeader={false}
        />
      ) : mode === "blame" ? (
        <BlameView file={file} owner={owner} repo={repo} ref={ref} showHeader={false} />
      ) : !isText ? (
        <NotText file={file} owner={owner} repo={repo} refName={ref} onLoadLarge={onLoadLarge} />
      ) : mode === "preview" ? (
        <Preview file={file} owner={owner} repo={repo} assetContext={assetContext} />
      ) : file.content === "" ? (
        <p className="px-4 py-8 text-center text-ui text-muted-foreground">This file is empty.</p>
      ) : (
        <SourceView
          file={file}
          rawLines={rawLines}
          lineCount={lineCount}
          lang={lang}
          wrap={wrap}
          range={highlightedLineRange}
          onRangeChange={onLineRangeChange}
        />
      )}
    </div>
  );
}

function SourceView({
  file,
  rawLines,
  lineCount,
  lang,
  wrap,
  range,
  onRangeChange,
}: {
  file: RepoFile;
  rawLines: string[];
  lineCount: number;
  lang: string;
  wrap: boolean;
  range?: ActiveLineRange;
  onRangeChange?: (range: ActiveLineRange) => void;
}) {
  const plain = useMemo(
    () => file.size > HIGHLIGHT_BYTES || rawLines.some((line) => line.length > HIGHLIGHT_LINE),
    [file.size, rawLines],
  );
  const { data: tokens } = useCodeTokens(plain ? "" : file.content, plain ? "text" : lang);
  const plainLines = useMemo(
    () => (plain ? rawLines.map((content): CodeLine => [{ content }]) : NO_LINES),
    [plain, rawLines],
  );
  const lines = useMemo(
    () => (plain ? plainLines : (tokens ?? NO_LINES)).slice(0, lineCount),
    [plain, plainLines, tokens, lineCount],
  );
  return (
    <>
      {plain && (
        <p className="border-b border-border px-3 py-1.5 text-caption text-muted-foreground">
          Shown without syntax colours: the file is too large to highlight.
        </p>
      )}
      <CodeView
        lines={lines}
        activeLineRange={range}
        wrap={wrap}
        onLineClick={
          onRangeChange && ((line, extend) => onRangeChange(nextLineRange(range, line, extend)))
        }
      />
    </>
  );
}

function Preview({
  file,
  owner,
  repo,
  assetContext,
}: {
  file: RepoFile;
  owner: string;
  repo: string;
  assetContext: { owner: string; repo: string; ref?: string; basePath: string };
}) {
  const extension = extensionOf(file.path);
  const notebook = useMemo(
    () => (extension === "ipynb" ? parseNotebook(file.content) : null),
    [extension, file.content],
  );
  if (extension === "svg") return <BlobMedia file={file} owner={owner} repo={repo} />;
  if (extension === "ipynb")
    return notebook ? (
      <NotebookView {...notebook} assetContext={assetContext} />
    ) : (
      <EmptyState
        icon={FileWarning}
        title="Can't lay out this notebook"
        description="It isn't in the current Jupyter format. Source shows the file as it is."
        className="py-12"
      />
    );
  return (
    <div className="readme-prose p-4 @min-[560px]/pane:p-6">
      <MarkupRenderer path={file.path} assetContext={assetContext} repoContext={{ owner, repo }}>
        {file.content}
      </MarkupRenderer>
    </div>
  );
}

/** Everything a repository can hold that isn't readable text. */
function NotText({
  file,
  owner,
  repo,
  refName,
  onLoadLarge,
}: {
  file: RepoFile;
  owner: string;
  repo: string;
  refName?: string;
  onLoadLarge?: () => void;
}) {
  if (file.kind === "oversize")
    return (
      <EmptyState
        icon={FileWarning}
        title="This file is large"
        description={`At ${formatBytes(file.size)} it may take a while to open and slow this tab down.`}
        action={
          <div className="flex items-center gap-2">
            {onLoadLarge && (
              <Button size="sm" variant="secondary" onClick={onLoadLarge}>
                Open it anyway
              </Button>
            )}
            <Button size="sm" variant="ghost" onClick={() => downloadFile(owner, repo, file)}>
              <Download data-icon="inline-start" />
              Download
            </Button>
          </div>
        }
        className="py-12"
      />
    );
  if (file.lfs)
    return (
      <EmptyState
        icon={FileWarning}
        title="Stored with Git LFS"
        description={`The repository only holds a pointer to this ${formatBytes(file.lfs.size)} file. GitHub serves the file itself.`}
        action={
          <Button asChild size="sm" variant="secondary">
            <a
              href={githubBlobUrl(owner, repo, refName ?? "HEAD", file.path).replace(
                "/blob/",
                "/raw/",
              )}
              target="_blank"
              rel="noreferrer"
            >
              <Download data-icon="inline-start" />
              Download from GitHub
            </a>
          </Button>
        }
        className="py-12"
      />
    );
  if (file.kind === "submodule") {
    const href = file.submoduleUrl?.replace(/\.git$/, "");
    const internal = href ? toInternalHref(href) : null;
    return (
      <EmptyState
        icon={FolderGit2}
        title="Submodule"
        description={
          <>
            Another repository, pinned at{" "}
            <span className="font-mono text-caption">{file.sha.slice(0, 7)}</span>
            {file.submoduleUrl && <> of {file.submoduleUrl}</>}.
          </>
        }
        action={
          internal ? (
            <Button asChild size="sm" variant="secondary">
              <Link to={`${internal}/tree/${file.sha}` as string}>Open the repository</Link>
            </Button>
          ) : (
            href?.startsWith("https://") && (
              <Button asChild size="sm" variant="secondary">
                <a href={href} target="_blank" rel="noreferrer">
                  <ExternalLink data-icon="inline-start" />
                  Open the repository
                </a>
              </Button>
            )
          )
        }
        className="py-12"
      />
    );
  }
  if (file.kind === "symlink") {
    const target = resolveRepoPath(dirname(file.path), file.symlinkTarget ?? "");
    return (
      <EmptyState
        icon={LinkIcon}
        title="Symbolic link"
        description={
          <>
            Points to <span className="font-mono text-caption">{file.symlinkTarget}</span>
          </>
        }
        action={
          target && !file.symlinkTarget?.startsWith("/") ? (
            <Button asChild size="sm" variant="secondary">
              <Link
                to="/$owner/$repo/code"
                params={{ owner, repo }}
                search={{ branch: refName, path: target, view: "blob" }}
              >
                Open it
              </Link>
            </Button>
          ) : undefined
        }
        className="py-12"
      />
    );
  }
  return <BlobMedia key={file.sha} file={file} owner={owner} repo={repo} />;
}

function BlobHeader({
  file,
  owner,
  repo,
  refName,
  onBranch,
  headSha,
  mode,
  modes,
  lineCount,
  lineRange,
  wrap,
  onToggleWrap,
  onModeChange,
  onLineRangeChange,
}: {
  file: RepoFile;
  owner: string;
  repo: string;
  refName?: string;
  onBranch: boolean;
  headSha?: string;
  mode: BlobMode;
  modes: BlobMode[];
  lineCount?: number;
  lineRange?: ActiveLineRange;
  wrap: boolean;
  onToggleWrap: () => void;
  onModeChange?: (mode: BlobMode) => void;
  onLineRangeChange?: (range: ActiveLineRange) => void;
}) {
  const navigate = useNavigate();
  const [deleting, setDeleting] = useState(false);
  const canPush = !!useRepo(owner, repo).data?.permissions?.push;
  const isText = file.kind === "text" && !file.lfs;
  const editable = isText && onBranch && !!refName;
  const hasBytes = file.kind !== "submodule" && file.kind !== "symlink";

  function permalink() {
    const path = file.path.split("/").map(encodeURIComponent).join("/");
    const hash = lineHash(lineRange);
    return `${location.origin}/${owner}/${repo}/blob/${headSha}/${path}${hash && `#${hash}`}`;
  }

  return (
    <div className="flex h-10 items-center justify-between gap-2 border-b border-border bg-muted px-2">
      <div className="flex min-w-0 items-center rounded-lg bg-background p-0.5">
        {modes.map((item) => (
          <Button
            key={item}
            variant="ghost"
            size="xs"
            aria-pressed={mode === item}
            onClick={() => {
              if (mode === item) return;
              track("blob_mode_changed", { mode: item });
              onModeChange?.(item);
            }}
            className={cn(
              mode === item ? "bg-accent text-foreground" : "text-muted-foreground",
              "px-1.5 @min-[560px]/pane:px-2",
            )}
          >
            {MODE_LABEL[item]}
          </Button>
        ))}
      </div>

      <div className="flex shrink-0 items-center gap-1">
        <div className="hidden items-center gap-1 font-mono text-caption tabular-nums text-muted-foreground @min-[560px]/pane:flex">
          {lineCount !== undefined && onLineRangeChange && (
            <GoToLine lineCount={lineCount} onGo={onLineRangeChange} />
          )}
          {hasBytes && <span className="px-1.5">{formatBytes(file.size)}</span>}
        </div>
        {refName && (
          <FileHistoryTrigger
            path={file.path}
            sha={refName}
            branch={refName}
            className="hidden @min-[560px]/pane:inline-flex"
          />
        )}
        {isText && mode === "source" && (
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label="Wrap long lines"
            title="Wrap long lines"
            aria-pressed={wrap}
            className={cn("hidden @min-[560px]/pane:inline-flex", wrap && "bg-accent")}
            onClick={onToggleWrap}
          >
            <WrapText />
          </Button>
        )}
        {isText && (
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label="Copy contents"
            title="Copy contents"
            onClick={() => copyText(file.content, "Contents")}
          >
            <Copy />
          </Button>
        )}
        {editable && (
          <Button asChild size="icon-xs" variant="ghost">
            <Link
              to="/$owner/$repo/edit"
              params={{ owner, repo }}
              search={{ path: file.path, branch: refName }}
              aria-label="Edit file"
              title="Edit file"
            >
              <Pencil />
            </Link>
          </Button>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              size="icon-xs"
              variant="ghost"
              aria-label="More file actions"
              title="More file actions"
            >
              <Ellipsis />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            <DropdownMenuItem onSelect={() => copyText(file.path, "Path")}>
              <Copy />
              Copy path
            </DropdownMenuItem>
            <DropdownMenuItem
              disabled={!headSha}
              onSelect={() => copyText(permalink(), "Permalink")}
            >
              <LinkIcon />
              {lineRange ? "Copy permalink to lines" : "Copy permalink"}
            </DropdownMenuItem>
            {isText && mode === "source" && (
              <DropdownMenuItem onSelect={onToggleWrap}>
                <WrapText />
                {wrap ? "Don't wrap long lines" : "Wrap long lines"}
              </DropdownMenuItem>
            )}
            <DropdownMenuSeparator />
            {isText && (
              <DropdownMenuItem onSelect={() => openRaw(file)}>
                <ExternalLink />
                View raw
              </DropdownMenuItem>
            )}
            {hasBytes && (
              <DropdownMenuItem onSelect={() => downloadFile(owner, repo, file)}>
                <Download />
                Download
              </DropdownMenuItem>
            )}
            <DropdownMenuItem asChild>
              <a
                href={githubBlobUrl(owner, repo, refName ?? "HEAD", file.path)}
                target="_blank"
                rel="noreferrer"
              >
                <ExternalLink />
                Open on GitHub
              </a>
            </DropdownMenuItem>
            {onBranch && refName && canPush && file.kind !== "submodule" && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive" onSelect={() => setDeleting(true)}>
                  <Trash2 />
                  Delete file
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {onBranch && refName && (
        <DeleteFileDialog
          open={deleting}
          onOpenChange={setDeleting}
          owner={owner}
          repo={repo}
          branch={refName}
          path={file.path}
          sha={file.sha}
          onDeleted={(branch) =>
            navigate({
              to: "/$owner/$repo/code",
              params: { owner, repo },
              search: { path: dirname(file.path) || undefined, branch },
            })
          }
        />
      )}
    </div>
  );
}

/** The text on its own in a browser tab, from what is already loaded: private files have no plain URL. */
function openRaw(file: RepoFile) {
  const url = URL.createObjectURL(new Blob([file.content], { type: "text/plain;charset=utf-8" }));
  window.open(url, "_blank", "noopener");
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

function GoToLine({
  lineCount,
  onGo,
}: {
  lineCount: number;
  onGo: (range: ActiveLineRange) => void;
}) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const range = parseLineInput(value);
  const valid = !!range && range.start <= lineCount;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button size="xs" variant="ghost" title="Go to line" className="font-mono text-caption">
          {lineCount.toLocaleString()} {lineCount === 1 ? "line" : "lines"}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-64">
        <form
          className="flex items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!range || !valid) return;
            onGo({ start: range.start, end: Math.min(range.end, lineCount) });
            setOpen(false);
            setValue("");
          }}
        >
          <Input
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder={`Line, 1 to ${lineCount}, or 10-20`}
            aria-label="Go to line"
            className="font-mono text-ui"
          />
          <Button type="submit" size="sm" disabled={!valid}>
            Go
          </Button>
        </form>
      </PopoverContent>
    </Popover>
  );
}
