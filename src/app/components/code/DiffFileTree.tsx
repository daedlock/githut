import {
  Check,
  ChevronDown,
  ChevronRight,
  Folder,
  FolderOpen,
  FoldVertical,
  ListFilter,
  MessageSquare,
  Search,
  UnfoldVertical,
  X,
} from "lucide-react";
import { memo, useCallback, useMemo, useRef, useState } from "react";
import { FileIcon } from "@/app/components/repo/FileIcon";
import {
  buildFileTree,
  type ChangedFile,
  collectDirPaths,
  type FileTreeDir,
  type FileTreeNode,
} from "@/app/components/repo/fileTree";
import { Button } from "@/app/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/app/components/ui/dropdown-menu";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@/app/components/ui/input-group";
import { Kbd } from "@/app/components/ui/kbd";
import { Progress } from "@/app/components/ui/progress";
import { useKeybindings } from "@/app/hooks/useKeybindings";
import { cn } from "@/app/lib/cn";
import { extensionOf } from "@/app/lib/github/media";
import type { FileViewedState } from "./FileDiff";

export type DiffFileTreeProps = {
  files: ChangedFile[];
  activeFile: string | undefined;
  onFileClick: (filename: string) => void;
  viewed?: ReadonlyMap<string, FileViewedState>;
  commentCounts?: ReadonlyMap<string, number>;
};

type Filter = {
  query: string;
  extensions: ReadonlySet<string>;
  unviewed: boolean;
  commented: boolean;
};
const NO_FILTER: Filter = { query: "", extensions: new Set(), unviewed: false, commented: false };

const extensionLabel = (path: string) => {
  const ext = extensionOf(path);
  return ext ? `.${ext}` : "No extension";
};

/**
 * The files of a diff as one keyboard-driven tree: a single tab stop, arrows
 * to move, left and right to fold.
 */
export const DiffFileTree = memo(function DiffFileTree({
  files,
  activeFile,
  onFileClick,
  viewed,
  commentCounts,
}: DiffFileTreeProps) {
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const [filter, setFilter] = useState(NO_FILTER);
  const [focusPath, setFocusPath] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const treeRef = useRef<HTMLDivElement>(null);
  useKeybindings({ "/": () => searchRef.current?.focus() });

  const query = filter.query.trim().toLowerCase();
  const picked = filter.extensions.size > 0 || filter.unviewed || filter.commented;
  const filtering = !!query || picked;
  const matches = useMemo(
    () =>
      filtering
        ? files.filter(
            (f) =>
              f.filename.toLowerCase().includes(query) &&
              (filter.extensions.size === 0 || filter.extensions.has(extensionLabel(f.filename))) &&
              (!filter.unviewed || viewed?.get(f.filename) !== "VIEWED") &&
              (!filter.commented || !!commentCounts?.get(f.filename)),
          )
        : files,
    [files, filtering, query, filter, viewed, commentCounts],
  );
  const tree = useMemo(() => buildFileTree(matches), [matches]);
  // A filter opens every folder; what was folded comes back when it clears.
  const rows = useMemo(
    () => flatten(tree, filtering ? new Set() : collapsed),
    [tree, filtering, collapsed],
  );
  const groups = useMemo(() => {
    const out: Row[][] = [];
    for (let i = 0; i < rows.length; i += GROUP_ROWS) out.push(rows.slice(i, i + GROUP_ROWS));
    return out;
  }, [rows]);
  const extensions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const f of files) {
      const ext = extensionLabel(f.filename);
      counts.set(ext, (counts.get(ext) ?? 0) + 1);
    }
    return [...counts].sort((a, b) => b[1] - a[1]);
  }, [files]);
  const viewedCount = useMemo(
    () => files.filter((f) => viewed?.get(f.filename) === "VIEWED").length,
    [files, viewed],
  );
  const hasDirs = tree.some((n) => n.type === "dir");

  const setFolded = useCallback((path: string, folded: boolean) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (folded) next.add(path);
      else next.delete(path);
      return next;
    });
  }, []);

  const stop =
    rows.find((r) => r.node.path === focusPath)?.node.path ??
    rows.find((r) => r.node.path === activeFile)?.node.path ??
    rows[0]?.node.path;

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const path = (e.target as Element).closest<HTMLElement>("[data-tree-path]")?.dataset.treePath;
    const index = rows.findIndex((r) => r.node.path === path);
    const row = rows[index];
    if (!row) return;
    let next: number | undefined;
    if (e.key === "ArrowDown") next = index + 1;
    else if (e.key === "ArrowUp") next = index - 1;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = rows.length - 1;
    else if (e.key === "ArrowRight" && row.node.type === "dir") {
      if (row.open) next = index + 1;
      else setFolded(row.node.path, false);
    } else if (e.key === "ArrowLeft") {
      if (row.open && !filtering) setFolded(row.node.path, true);
      else next = rows.slice(0, index).findLastIndex((r) => r.depth < row.depth);
    } else return;
    e.preventDefault();
    const target = next === undefined ? undefined : rows[next]?.node.path;
    if (!target) return;
    treeRef.current
      ?.querySelector<HTMLElement>(`[data-tree-path="${CSS.escape(target)}"]`)
      ?.focus();
  }

  return (
    <div className="bg-background">
      <div className="sticky top-0 z-10 flex flex-col gap-2 bg-background px-2 pt-3 pb-2">
        <div className="flex items-center gap-1">
          <InputGroup className="min-w-0 flex-1">
            <InputGroupAddon align="inline-start">
              <Search />
            </InputGroupAddon>
            <InputGroupInput
              ref={searchRef}
              type="search"
              name="diff-file-filter"
              aria-label="Filter files by name or extension"
              autoComplete="off"
              value={filter.query}
              onChange={(e) => setFilter({ ...filter, query: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  if (filter.query) setFilter({ ...filter, query: "" });
                  else e.currentTarget.blur();
                } else if (e.key === "ArrowDown") {
                  e.preventDefault();
                  treeRef.current?.querySelector<HTMLElement>("[data-tree-path]")?.focus();
                } else if (e.key === "Enter" && matches[0]) onFileClick(matches[0].filename);
              }}
              placeholder="Filter files"
            />
            <InputGroupAddon align="inline-end">
              {filter.query ? (
                <InputGroupButton
                  size="icon-xs"
                  onClick={() => {
                    setFilter({ ...filter, query: "" });
                    searchRef.current?.focus();
                  }}
                  aria-label="Clear filter"
                >
                  <X />
                </InputGroupButton>
              ) : (
                <Kbd>/</Kbd>
              )}
            </InputGroupAddon>
          </InputGroup>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant={picked ? "secondary" : "ghost"}
                size="icon-sm"
                aria-label={picked ? "Filter by type, on" : "Filter by type"}
                title="Filter by type"
              >
                <ListFilter />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="max-h-96 w-56">
              {viewed && (
                <DropdownMenuCheckboxItem
                  checked={filter.unviewed}
                  onCheckedChange={(unviewed) => setFilter({ ...filter, unviewed })}
                  onSelect={(e) => e.preventDefault()}
                >
                  Not viewed
                </DropdownMenuCheckboxItem>
              )}
              {commentCounts && (
                <DropdownMenuCheckboxItem
                  checked={filter.commented}
                  onCheckedChange={(commented) => setFilter({ ...filter, commented })}
                  onSelect={(e) => e.preventDefault()}
                >
                  With comments
                </DropdownMenuCheckboxItem>
              )}
              {(viewed || commentCounts) && <DropdownMenuSeparator />}
              <DropdownMenuLabel>File type</DropdownMenuLabel>
              {extensions.map(([ext, count]) => (
                <DropdownMenuCheckboxItem
                  key={ext}
                  checked={filter.extensions.has(ext)}
                  onCheckedChange={(on) => {
                    const next = new Set(filter.extensions);
                    if (on) next.add(ext);
                    else next.delete(ext);
                    setFilter({ ...filter, extensions: next });
                  }}
                  onSelect={(e) => e.preventDefault()}
                >
                  <span className="min-w-0 flex-1 truncate">{ext}</span>
                  <span className="text-caption tabular-nums text-muted-foreground">{count}</span>
                </DropdownMenuCheckboxItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          {hasDirs && (
            <Button
              variant="ghost"
              size="icon-sm"
              disabled={filtering}
              onClick={() =>
                setCollapsed(collapsed.size > 0 ? new Set() : new Set(collectDirPaths(tree)))
              }
              aria-label={collapsed.size > 0 ? "Expand all folders" : "Collapse all folders"}
              title={collapsed.size > 0 ? "Expand all folders" : "Collapse all folders"}
            >
              {collapsed.size > 0 ? <UnfoldVertical /> : <FoldVertical />}
            </Button>
          )}
        </div>
        {(viewed || filtering) && (
          <div className="flex items-center gap-2 px-1 text-caption text-muted-foreground">
            <span className="shrink-0 tabular-nums" aria-live="polite">
              {filtering
                ? `${matches.length} of ${files.length} files`
                : `${viewedCount} of ${files.length} viewed`}
            </span>
            {viewed && !filtering && (
              <Progress
                value={files.length ? (viewedCount / files.length) * 100 : 0}
                aria-label="Files viewed"
                className="h-1 min-w-0 flex-1"
              />
            )}
            {picked && (
              <Button
                variant="link"
                size="xs"
                className="ml-auto h-auto p-0"
                onClick={() => setFilter({ ...NO_FILTER, query: filter.query })}
              >
                Clear
              </Button>
            )}
          </div>
        )}
      </div>

      <div
        ref={treeRef}
        role="tree"
        aria-label="Changed files"
        tabIndex={-1}
        onKeyDown={onKeyDown}
        onFocus={(e) => {
          const path = (e.target as Element).closest<HTMLElement>("[data-tree-path]")?.dataset;
          if (path?.treePath) setFocusPath(path.treePath);
        }}
        className="px-2 pb-3 outline-none"
      >
        {rows.length === 0 ? (
          <p className="px-2 py-6 text-center text-ui text-muted-foreground">
            No files match this filter.
          </p>
        ) : (
          groups.map((group) => (
            <RowGroup
              key={group[0]!.node.path}
              rows={group}
              active={group.some((r) => r.node.path === activeFile) ? activeFile : undefined}
              stop={group.some((r) => r.node.path === stop) ? stop : undefined}
              viewed={viewed}
              commentCounts={commentCounts}
              onToggle={setFolded}
              onFileClick={onFileClick}
            />
          ))
        )}
      </div>
    </div>
  );
});

type Row = { node: FileTreeNode; depth: number; open: boolean };

function flatten(nodes: FileTreeNode[], collapsed: ReadonlySet<string>, depth = 0): Row[] {
  const out: Row[] = [];
  for (const node of nodes) {
    const open = node.type === "dir" && !collapsed.has(node.path);
    out.push({ node, depth, open });
    if (open && node.type === "dir") out.push(...flatten(node.children, collapsed, depth + 1));
  }
  return out;
}

/**
 * Scrolling the diff moves the active file many times a second. Grouped, that
 * redraws the rows around it and not thousands.
 */
const GROUP_ROWS = 60;
const RowGroup = memo(function RowGroup({
  rows,
  active,
  stop,
  viewed,
  commentCounts,
  onToggle,
  onFileClick,
}: {
  rows: Row[];
  /** Set only when the row is in this group. */
  active: string | undefined;
  stop: string | undefined;
  onToggle: (path: string, folded: boolean) => void;
} & Pick<DiffFileTreeProps, "viewed" | "commentCounts" | "onFileClick">) {
  return rows.map(({ node, depth, open }) =>
    node.type === "dir" ? (
      <DirRow
        key={node.path}
        node={node}
        depth={depth}
        open={open}
        tabStop={node.path === stop}
        onToggle={onToggle}
      />
    ) : (
      <FileRow
        key={node.path}
        file={node.file}
        name={node.name}
        depth={depth}
        active={node.path === active}
        tabStop={node.path === stop}
        viewed={viewed?.get(node.path)}
        comments={commentCounts?.get(node.path) ?? 0}
        onClick={onFileClick}
      />
    ),
  );
});

// Rows off screen skip layout: a diff can have thousands.
const ROW =
  "group flex h-7 w-full items-center gap-1.5 rounded-lg pr-2 text-left text-ui outline-none [contain-intrinsic-size:auto_28px] [content-visibility:auto] focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring";

const DirRow = memo(function DirRow({
  node,
  depth,
  open,
  tabStop,
  onToggle,
}: {
  node: FileTreeDir;
  depth: number;
  open: boolean;
  tabStop: boolean;
  onToggle: (path: string, folded: boolean) => void;
}) {
  const DirIcon = open ? FolderOpen : Folder;
  return (
    <button
      type="button"
      role="treeitem"
      aria-expanded={open}
      aria-level={depth + 1}
      tabIndex={tabStop ? 0 : -1}
      data-tree-path={node.path}
      onClick={() => onToggle(node.path, open)}
      title={`${node.path} · ${node.fileCount} ${node.fileCount === 1 ? "file" : "files"}`}
      className={cn(ROW, "hover:bg-muted")}
      style={{ paddingLeft: `${depth * 16 + 8}px` }}
    >
      {open ? (
        <ChevronDown className="size-3 shrink-0 text-muted-foreground" />
      ) : (
        <ChevronRight className="size-3 shrink-0 text-muted-foreground" />
      )}
      <DirIcon className="size-3.5 shrink-0 text-muted-foreground" />
      <span className="min-w-0 flex-1 truncate text-foreground">{node.name}</span>
      <RowStats
        additions={node.additions}
        deletions={node.deletions}
        // An open folder's files show their own counts just below.
        className={cn(
          open &&
            "opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 [@media(hover:none)]:opacity-100",
        )}
      />
    </button>
  );
});

const FileRow = memo(function FileRow({
  file,
  name,
  depth,
  active,
  tabStop,
  viewed,
  comments,
  onClick,
}: {
  file: ChangedFile;
  name: string;
  depth: number;
  active: boolean;
  tabStop: boolean;
  viewed: FileViewedState | undefined;
  comments: number;
  onClick: (filename: string) => void;
}) {
  return (
    <button
      type="button"
      role="treeitem"
      aria-level={depth + 1}
      aria-selected={active}
      tabIndex={tabStop ? 0 : -1}
      data-tree-path={file.filename}
      onClick={() => onClick(file.filename)}
      title={file.filename}
      className={cn(ROW, active ? "bg-accent text-foreground" : "hover:bg-muted")}
      style={{ paddingLeft: `${depth * 16 + 26}px` }}
    >
      <FileIcon filename={file.filename} className={cn(viewed === "VIEWED" && "opacity-50")} />
      <span
        className={cn("min-w-0 flex-1 truncate", viewed === "VIEWED" && "text-muted-foreground")}
      >
        {name}
      </span>
      {comments > 0 && (
        <span className="flex shrink-0 items-center gap-0.5 text-caption tabular-nums text-muted-foreground">
          <MessageSquare className="size-3" aria-hidden />
          {comments}
          <span className="sr-only">{comments === 1 ? "comment" : "comments"}</span>
        </span>
      )}
      <RowStats additions={file.additions} deletions={file.deletions} />
      {viewed === "VIEWED" && (
        <Check className="size-3.5 shrink-0 text-[var(--color-success)]" aria-label="Viewed" />
      )}
      {viewed === "DISMISSED" && (
        <span
          role="img"
          className="mx-1 size-1.5 shrink-0 rounded-full bg-[var(--color-warning)]"
          aria-label="Changed since viewed"
          title="Changed since viewed"
        />
      )}
    </button>
  );
});

function RowStats({
  additions,
  deletions,
  className,
}: {
  additions: number;
  deletions: number;
  className?: string;
}) {
  return (
    <span className={cn("shrink-0 font-mono text-micro tabular-nums", className)}>
      <span className="text-[var(--diff-add-marker)]">+{additions}</span>{" "}
      <span className="text-[var(--diff-del-marker)]">−{deletions}</span>
    </span>
  );
}
