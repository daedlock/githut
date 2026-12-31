import {
  Columns2,
  FileDiff as FileDiffIcon,
  PanelLeftClose,
  PanelLeftOpen,
  Rows2,
  SlidersHorizontal,
} from "lucide-react";
import {
  type CSSProperties,
  memo,
  type ReactNode,
  type Ref,
  useCallback,
  useDeferredValue,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { EmptyState } from "@/app/components/PageState";
import type { ChangedFile } from "@/app/components/repo/fileTree";
import { Button } from "@/app/components/ui/button";
import { Container } from "@/app/components/ui/Container";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/app/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/app/components/ui/popover";
import { ToggleGroup, ToggleGroupItem } from "@/app/components/ui/toggle-group";
import { useKeybindings } from "@/app/hooks/useKeybindings";
import { cn } from "@/app/lib/cn";
import { tabScrollContainer } from "@/app/lib/tabScope";
import { useSettingsStore } from "@/app/stores/settings";
import { ChangeStatsBadge } from "./ChangeStatsBadge";
import { DiffFileTree, type DiffFileTreeProps } from "./DiffFileTree";
import { type DiffMode, DiffModeContext, type DiffReviewHooks } from "./DiffView";
import { useDiffPrefs } from "./diffPrefs";
import { estimateDiffHeight, type FileCommand, FileDiff, type FileViewedState } from "./FileDiff";
import { holdInView } from "./holdInView";

export type DiffLayoutFile = ChangedFile & {
  patch: string | null | undefined;
  lang?: string;
  previousFilename?: string;
};

export type DiffLayoutHandle = {
  /** Open a file and bring it to the top. */
  reveal: (filename: string) => void;
};

export type DiffLayoutProps = {
  files: DiffLayoutFile[];
  defaultMode?: DiffMode;
  initialSidebarOpen?: boolean;
  className?: string;
  owner?: string;
  repo?: string;
  headRef?: string;
  baseRef?: string;
  /** Commit SHAs for the two sides when known. Media previews prefer them so
   *  they cache forever and resolve for fork PRs; falls back to the refs. */
  headSha?: string;
  baseSha?: string;
  getReviewHooks?: (filename: string) => DiffReviewHooks | undefined;
  /** Viewed state by filename. Missing: no checkboxes. */
  viewed?: ReadonlyMap<string, FileViewedState>;
  onViewedChange?: (filename: string, viewed: boolean) => void;
  commentCounts?: ReadonlyMap<string, number>;
  /** What the diff covers (the commit range picker), beside the file count. */
  scope?: ReactNode;
  /** Right end of the toolbar: comment navigation, submit, discard. */
  reviewActions?: ReactNode;
  /** Above the first file: what this diff leaves out, and threads without a file. */
  notice?: ReactNode;
  /** Shown instead of the default when there are no files. */
  empty?: ReactNode;
  ref?: Ref<DiffLayoutHandle>;
};

// ─── DiffLayout ────────────────────────────────────────────────────────────
//
// Uses CSS `content-visibility: auto` instead of JS virtualization. Every
// file card is in the DOM but the browser skips layout + paint for
// off-screen ones, and FileDiff holds back its contents until it nears the
// screen. This gives:
//   • Zero empty space on fast scroll (no mount/unmount cycle)
//   • Instant scroll-to-file (element already exists in DOM)
//   • Native scrollbar accuracy (real heights, not estimates)
//   • No React reconciliation overhead on scroll
//
// `contain-intrinsic-block-size` gives the browser a height estimate for
// off-screen files so the scrollbar is roughly correct before paint.
// Once painted, the browser remembers the actual size.

/** The toolbar's height; every sticky offset below follows it. */
const TOOLBAR_H = 40;
const TREE_W = 320;
/** Layout width below which the file tree moves into a popover. */
const TREE_INLINE_MIN = 848;
/** Diff column width below which split falls back to unified. */
const SPLIT_MIN = 640;
const STICKY_TOP = "var(--diff-toolbar-height)";
const LAYOUT_VARS = { "--diff-toolbar-height": `${TOOLBAR_H}px` } as CSSProperties;

const FILE_HEADER_H = 40;

export function DiffLayout({
  files,
  initialSidebarOpen = true,
  className,
  owner,
  repo,
  headRef,
  baseRef,
  headSha,
  baseSha,
  getReviewHooks,
  viewed,
  onViewedChange,
  commentCounts,
  scope,
  reviewActions,
  notice,
  empty,
  ref,
}: DiffLayoutProps) {
  const [sidebarOpen, setSidebarOpen] = useState(initialSidebarOpen);
  const mode = useSettingsStore((s) => s.diffMode);
  const setMode = useSettingsStore((s) => s.setDiffMode);
  const [activeFile, setActiveFile] = useState<string | undefined>(files[0]?.filename);
  // One command for every file, and later ones for single files.
  const [commands, setCommands] = useState<{
    all?: FileCommand;
    byFile: ReadonlyMap<string, FileCommand>;
  }>({ byFile: new Map() });

  const fileRefs = useRef<Map<string, HTMLElement>>(new Map());
  const layoutRef = useRef<HTMLDivElement>(null);
  const [layoutWidth, setLayoutWidth] = useState<number | null>(null);
  const [treePopoverOpen, setTreePopoverOpen] = useState(false);

  // Layout follows the island, not the window: measure the layout itself.
  // Measure synchronously only on first mount (so the first paint picks the
  // right tree/split mode). This effect re-runs when the tab is revealed; the
  // width survives that, and a synchronous read there would force a layout
  // of the whole diff inside the click, so the observer's first report
  // (after layout, before paint) covers any change.
  const measured = useRef(false);
  useLayoutEffect(() => {
    const layout = layoutRef.current;
    if (!layout) return;
    const sync = () => setLayoutWidth(layout.clientWidth);
    if (!measured.current) sync();
    measured.current = true;
    const observer = new ResizeObserver(sync);
    observer.observe(layout);
    return () => observer.disconnect();
  }, []);

  // Narrow islands keep the file tree behind the toolbar toggle.
  const treeInline = layoutWidth === null || layoutWidth >= TREE_INLINE_MIN;
  const hasFiles = files.length > 0;
  const showTree = treeInline && sidebarOpen && hasFiles;
  // Split needs room for two code columns; fall back to unified without
  // touching the saved preference.
  const diffWidth = (layoutWidth ?? Number.POSITIVE_INFINITY) - (showTree ? TREE_W : 0);
  const splitFits = diffWidth >= SPLIT_MIN;
  const effectiveMode: DiffMode = splitFits ? mode : "unified";
  // The toggle answers at once; a page of open diffs redraws behind it.
  const drawnMode = useDeferredValue(effectiveMode);
  const toggleTree = useCallback(() => {
    if (treeInline) setSidebarOpen((v) => !v);
    else setTreePopoverOpen((v) => !v);
  }, [treeInline]);

  const totals = useMemo(() => {
    let add = 0;
    let del = 0;
    for (const f of files) {
      add += f.additions;
      del += f.deletions;
    }
    return { add, del };
  }, [files]);

  // Scroll-spy via IntersectionObserver — no JS per scroll tick.
  useEffect(() => {
    const layout = layoutRef.current;
    if (!layout) return;
    // Only changes are reported, so what stays on screen is remembered.
    const visible = new Set<string>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          const name = (e.target as HTMLElement).dataset.filename ?? "";
          if (e.isIntersecting) visible.add(name);
          else visible.delete(name);
        }
        const top = files.find((f) => visible.has(f.filename));
        if (top) setActiveFile(top.filename);
      },
      {
        root: tabScrollContainer(layout),
        // Half a header down: the last sliver of a file isn't the one being read.
        rootMargin: `-${TOOLBAR_H + FILE_HEADER_H / 2}px 0px -55% 0px`,
      },
    );
    for (const file of files) {
      const el = fileRefs.current.get(file.filename);
      if (el) observer.observe(el);
    }
    return () => observer.disconnect();
  }, [files]);

  const register = useCallback((filename: string, el: HTMLElement | null) => {
    if (el) fileRefs.current.set(filename, el);
    else fileRefs.current.delete(filename);
  }, []);

  const scrollToFile = useCallback((filename: string) => {
    const el = fileRefs.current.get(filename);
    if (!el) return;
    holdInView(el, "start");
    setActiveFile(filename);
  }, []);

  useImperativeHandle(
    ref,
    () => ({
      reveal: (filename) => {
        setCommands((prev) => ({
          ...prev,
          byFile: new Map(prev.byFile).set(filename, { open: true, render: true }),
        }));
        scrollToFile(filename);
      },
    }),
    [scrollToFile],
  );

  const step = (by: 1 | -1) => {
    const index = files.findIndex((f) => f.filename === activeFile);
    const next = files[Math.min(files.length - 1, Math.max(0, index + by))];
    if (next) scrollToFile(next.filename);
  };
  useKeybindings({ j: () => step(1), k: () => step(-1), "[": toggleTree });

  const treeProps = { files, activeFile, viewed, commentCounts };
  // Scrolling changes the active file; that must not walk thousands of cards.
  const cards = useMemo(
    () =>
      files.map((file) => (
        <FileSlot
          key={file.filename}
          register={register}
          file={file}
          review={getReviewHooks?.(file.filename)}
          owner={owner}
          repo={repo}
          headRef={headRef}
          baseRef={baseRef}
          headSha={headSha}
          baseSha={baseSha}
          viewed={viewed ? (viewed.get(file.filename) ?? "UNVIEWED") : undefined}
          onViewedChange={onViewedChange}
          commentCount={commentCounts?.get(file.filename)}
          command={commands.byFile.get(file.filename) ?? commands.all}
        />
      )),
    [
      files,
      register,
      getReviewHooks,
      owner,
      repo,
      headRef,
      baseRef,
      headSha,
      baseSha,
      viewed,
      onViewedChange,
      commentCounts,
      commands,
    ],
  );

  return (
    <Container className={cn("bg-background", className)}>
      <div ref={layoutRef} style={LAYOUT_VARS}>
        <div className="sticky top-0 z-30 flex h-10 items-center gap-2 border-b border-border bg-background">
          {hasFiles &&
            (treeInline ? (
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={toggleTree}
                className="text-muted-foreground"
                title={sidebarOpen ? "Hide file tree ([)" : "Show file tree ([)"}
                aria-label={sidebarOpen ? "Hide file tree" : "Show file tree"}
                aria-expanded={sidebarOpen}
                aria-keyshortcuts="["
              >
                {sidebarOpen ? <PanelLeftClose /> : <PanelLeftOpen />}
              </Button>
            ) : (
              <FileTreePopover
                open={treePopoverOpen}
                onOpenChange={setTreePopoverOpen}
                {...treeProps}
                onFileClick={scrollToFile}
              />
            ))}
          <span
            className={cn(
              "shrink-0 items-center gap-2 text-caption text-muted-foreground",
              // The scope and review controls need the room more.
              scope || reviewActions ? "hidden @md/pane:flex" : "flex",
            )}
          >
            <span className="tabular-nums">
              {files.length.toLocaleString("en-US")} {files.length === 1 ? "file" : "files"}
            </span>
            <ChangeStatsBadge additions={totals.add} deletions={totals.del} />
          </span>
          {scope}

          <div className="ml-auto flex min-w-0 items-center gap-1.5">
            <ViewOptions
              onAll={(open) => setCommands({ all: { open }, byFile: new Map() })}
              disabled={!hasFiles}
            />
            {splitFits && (
              <ToggleGroup
                type="single"
                variant="outline"
                size="sm"
                spacing={0}
                value={effectiveMode}
                onValueChange={(next) => next && setMode(next as DiffMode)}
                aria-label="Diff view"
              >
                {/* The shared group rounds its ends by an attribute Radix doesn't set. */}
                <ToggleGroupItem
                  value="unified"
                  aria-label="Unified view"
                  title="Unified view"
                  className="rounded-l-lg!"
                >
                  <Rows2 />
                </ToggleGroupItem>
                <ToggleGroupItem
                  value="split"
                  aria-label="Split view"
                  title="Split view"
                  className="rounded-r-lg! border-l-0"
                >
                  <Columns2 />
                </ToggleGroupItem>
              </ToggleGroup>
            )}
            {reviewActions}
          </div>
        </div>

        <div className="flex min-h-[calc(var(--pane-height,100dvh)-40px)] w-full">
          {showTree && (
            <aside
              aria-label="Changed files"
              className="sticky z-10 -ml-2 w-[320px] flex-shrink-0 self-start overflow-y-auto"
              style={{
                top: STICKY_TOP,
                maxHeight: `calc(var(--pane-height, 100dvh) - ${STICKY_TOP})`,
              }}
            >
              <DiffFileTree {...treeProps} onFileClick={scrollToFile} />
            </aside>
          )}

          <DiffModeContext value={drawnMode}>
            <div className={cn("flex min-w-0 flex-1 flex-col gap-3 py-3", showTree && "pl-2")}>
              {notice}
              {hasFiles
                ? cards
                : (empty ?? (
                    <EmptyState
                      icon={FileDiffIcon}
                      title="No changes"
                      description="There are no file changes to show."
                    />
                  ))}
            </div>
          </DiffModeContext>
        </div>
      </div>
    </Container>
  );
}

type FileSlotProps = {
  register: (filename: string, el: HTMLElement | null) => void;
  file: DiffLayoutFile;
  review: DiffReviewHooks | undefined;
  owner: string | undefined;
  repo: string | undefined;
  headRef: string | undefined;
  baseRef: string | undefined;
  headSha: string | undefined;
  baseSha: string | undefined;
  viewed: FileViewedState | undefined;
  onViewedChange: ((filename: string, viewed: boolean) => void) | undefined;
  commentCount: number | undefined;
  command: FileCommand | undefined;
};

const FileSlot = memo(function FileSlot({ register, file, ...rest }: FileSlotProps) {
  const { filename } = file;
  const setRef = useCallback(
    (el: HTMLDivElement | null) => register(filename, el),
    [register, filename],
  );
  const folded = rest.viewed === "VIEWED" || rest.command?.open === false;
  const height = FILE_HEADER_H + (folded ? 0 : estimateDiffHeight(file));
  return (
    <div
      ref={setRef}
      data-filename={filename}
      style={{
        contentVisibility: "auto",
        containIntrinsicBlockSize: `auto ${height}px`,
        scrollMarginTop: STICKY_TOP,
      }}
    >
      <FileDiff
        filename={filename}
        previousFilename={file.previousFilename}
        status={file.status}
        additions={file.additions}
        deletions={file.deletions}
        patch={file.patch}
        lang={file.lang}
        {...rest}
      />
    </div>
  );
});

/** How diffs are drawn, everywhere, plus folding every file at once. */
function ViewOptions({ onAll, disabled }: { onAll: (open: boolean) => void; disabled: boolean }) {
  const { wrap, hideWhitespace, setWrap, setHideWhitespace } = useDiffPrefs();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant={hideWhitespace ? "secondary" : "ghost"}
          size="icon-sm"
          disabled={disabled}
          aria-label="Diff options"
          title="Diff options"
        >
          <SlidersHorizontal />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuCheckboxItem checked={hideWhitespace} onCheckedChange={setHideWhitespace}>
          Hide whitespace changes
        </DropdownMenuCheckboxItem>
        <DropdownMenuCheckboxItem checked={wrap} onCheckedChange={setWrap}>
          Wrap long lines
        </DropdownMenuCheckboxItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => onAll(false)}>Collapse all files</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => onAll(true)}>Expand all files</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** File tree for narrow islands: a toolbar toggle that opens the tree in a popover. */
function FileTreePopover({
  open,
  onOpenChange,
  onFileClick,
  ...tree
}: DiffFileTreeProps & {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          className="shrink-0 text-muted-foreground"
          title="Show file tree"
          aria-label="Show file tree"
        >
          <PanelLeftOpen />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="max-h-[min(32rem,calc(var(--radix-popover-content-available-height)-8px))] w-[min(320px,calc(100vw-16px))] overflow-y-auto p-0"
      >
        <DiffFileTree
          {...tree}
          onFileClick={(filename) => {
            onFileClick(filename);
            onOpenChange(false);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}
