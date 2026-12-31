import { Link } from "@tanstack/react-router";
import { useVirtualizer } from "@tanstack/react-virtual";
import { ChevronRight, Folder, FolderGit2, FolderOpen, Search } from "lucide-react";
import { type KeyboardEvent, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { ErrorState } from "@/app/components/PageState";
import { FileIcon } from "@/app/components/repo/FileIcon";
import {
  ancestorsOf,
  filterTree,
  indexTree,
  type TreeRow,
  visibleRows,
} from "@/app/components/repo/repoTree";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/app/components/ui/input-group";
import { Skeleton, SkeletonGroup } from "@/app/components/ui/skeleton";
import { type RepoTree, useRepoTree } from "@/app/hooks/useRepoTree";
import { cn } from "@/app/lib/cn";

const ROW_H = 28;
const SKELETON_WIDTHS = ["60%", "45%", "70%", "50%", "65%", "40%", "55%"] as const;

/** The repository's files beside an open file, with a filter over every path. */
export function RepoFileTree({
  owner,
  repo,
  refName,
  branch,
  path,
  onNavigate,
  className,
}: {
  owner: string;
  repo: string;
  /** What to list. */
  refName: string | undefined;
  /** The `branch` search param to keep on links; empty on the default branch. */
  branch: string | undefined;
  path: string;
  onNavigate?: () => void;
  className?: string;
}) {
  const tree = useRepoTree(owner, repo, refName, true);
  return (
    <nav aria-label="Files" className={cn("flex min-h-0 flex-col gap-2", className)}>
      {tree.data ? (
        <Tree
          key={refName}
          tree={tree.data}
          owner={owner}
          repo={repo}
          branch={branch}
          path={path}
          onNavigate={onNavigate}
        />
      ) : tree.isError ? (
        <ErrorState
          title="Couldn't load the files"
          error={tree.error}
          onRetry={() => void tree.refetch()}
        />
      ) : (
        <SkeletonGroup label="Loading files" className="flex flex-col gap-3 p-2">
          {SKELETON_WIDTHS.map((width) => (
            <Skeleton key={width} className="h-4" style={{ width }} />
          ))}
        </SkeletonGroup>
      )}
    </nav>
  );
}

function Tree({
  tree,
  owner,
  repo,
  branch,
  path,
  onNavigate,
}: {
  tree: RepoTree;
  owner: string;
  repo: string;
  branch: string | undefined;
  path: string;
  onNavigate?: () => void;
}) {
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set(ancestorsOf(path)));
  const [filter, setFilter] = useState("");
  const query = useDeferredValue(filter.trim());
  const index = useMemo(() => indexTree(tree.entries), [tree.entries]);
  const { rows, more } = useMemo(
    () => (query ? filterTree(tree.entries, query) : { rows: visibleRows(index, open), more: 0 }),
    [query, tree.entries, index, open],
  );

  const scrollRef = useRef<HTMLDivElement>(null);
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_H,
    overscan: 10,
  });

  // Opening a file some other way (a link, Back) shows where it lives.
  const rowsRef = useRef(rows);
  rowsRef.current = rows;
  useEffect(() => {
    setOpen((prev) => {
      const missing = ancestorsOf(path).filter((dir) => !prev.has(dir));
      return missing.length ? new Set([...prev, ...missing]) : prev;
    });
    const frame = requestAnimationFrame(() => {
      const at = rowsRef.current.findIndex((row) => row.path === path);
      if (at >= 0) virtualizer.scrollToIndex(at, { align: "auto" });
    });
    return () => cancelAnimationFrame(frame);
  }, [path, virtualizer]);

  function toggle(row: TreeRow, next = !open.has(row.path)) {
    setOpen((prev) => {
      const copy = new Set(prev);
      if (next) copy.add(row.path);
      else copy.delete(row.path);
      return copy;
    });
  }

  function focusRow(at: number) {
    if (at < 0 || at >= rows.length) return;
    virtualizer.scrollToIndex(at, { align: "auto" });
    requestAnimationFrame(() =>
      scrollRef.current?.querySelector<HTMLElement>(`[data-index="${at}"] > *`)?.focus(),
    );
  }

  function onKeyDown(event: KeyboardEvent) {
    const at = Number(
      (event.target as Element).closest("[data-index]")?.getAttribute("data-index") ?? Number.NaN,
    );
    const row = rows[at];
    if (!row) return;
    if (event.key === "ArrowDown") focusRow(at + 1);
    else if (event.key === "ArrowUp") focusRow(at - 1);
    else if (event.key === "ArrowRight" && row.kind === "dir")
      row.open ? focusRow(at + 1) : toggle(row, true);
    else if (event.key === "ArrowLeft") {
      if (row.open) toggle(row, false);
      else focusRow(rows.findIndex((r) => r.path === ancestorsOf(row.path).at(-1)));
    } else return;
    event.preventDefault();
  }

  // One stop in the tab order: the open file, or the first row.
  const selected = rows.findIndex((row) => row.path === path);
  const tabStop = selected >= 0 ? selected : 0;

  return (
    <>
      <InputGroup className="h-8 shrink-0">
        <InputGroupAddon>
          <Search />
        </InputGroupAddon>
        <InputGroupInput
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              focusRow(0);
            } else if (e.key === "Escape" && filter) {
              e.stopPropagation();
              setFilter("");
            }
          }}
          placeholder="Find a file"
          aria-label="Find a file"
          className="text-ui"
        />
      </InputGroup>
      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto">
        {rows.length === 0 ? (
          <p className="px-2 py-4 text-ui text-muted-foreground">No files match.</p>
        ) : (
          <ul
            onKeyDown={onKeyDown}
            className="relative"
            style={{ height: virtualizer.getTotalSize() }}
          >
            {virtualizer.getVirtualItems().map((item) => {
              const row = rows[item.index];
              if (!row) return null;
              return (
                <li
                  key={row.path}
                  data-index={item.index}
                  className="absolute inset-x-0"
                  style={{ top: item.start, height: ROW_H }}
                >
                  <Row
                    row={row}
                    filtered={!!query}
                    active={row.path === path}
                    tabIndex={item.index === tabStop ? 0 : -1}
                    owner={owner}
                    repo={repo}
                    branch={branch}
                    onToggle={() => toggle(row)}
                    onNavigate={onNavigate}
                  />
                </li>
              );
            })}
          </ul>
        )}
      </div>
      {(more > 0 || tree.truncated) && (
        <p className="shrink-0 px-2 text-caption text-muted-foreground">
          {more > 0
            ? `${more.toLocaleString()} more match. Keep typing to narrow them down.`
            : "This repository is too large for GitHub to list in full, so some files are missing here."}
        </p>
      )}
    </>
  );
}

function Row({
  row,
  filtered,
  active,
  tabIndex,
  owner,
  repo,
  branch,
  onToggle,
  onNavigate,
}: {
  row: TreeRow;
  filtered: boolean;
  active: boolean;
  tabIndex: number;
  owner: string;
  repo: string;
  branch: string | undefined;
  onToggle: () => void;
  onNavigate?: () => void;
}) {
  const className = cn(
    "flex h-full w-full items-center gap-1.5 rounded-md pr-2 text-left font-mono text-caption outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring",
    active
      ? "bg-accent text-foreground"
      : "text-muted-foreground hover:bg-muted hover:text-foreground",
  );
  const style = { paddingLeft: 8 + row.depth * 12 };

  if (row.kind === "dir")
    return (
      <button
        type="button"
        tabIndex={tabIndex}
        aria-expanded={row.open}
        onClick={onToggle}
        className={className}
        style={style}
      >
        <ChevronRight
          className={cn("size-3 shrink-0 transition-transform", row.open && "rotate-90")}
        />
        {row.open ? (
          <FolderOpen className="size-3.5 shrink-0" />
        ) : (
          <Folder className="size-3.5 shrink-0" />
        )}
        <span className="truncate">{row.name}</span>
      </button>
    );
  return (
    <Link
      to="/$owner/$repo/code"
      params={{ owner, repo }}
      search={{ path: row.path, view: "blob", branch }}
      tabIndex={tabIndex}
      aria-current={active ? "page" : undefined}
      title={row.path}
      onClick={onNavigate}
      className={className}
      style={{ paddingLeft: filtered ? 8 : style.paddingLeft + 18 }}
    >
      {row.kind === "submodule" ? (
        <FolderGit2 className="size-3.5 shrink-0" />
      ) : (
        <FileIcon filename={row.name} className="size-3.5 shrink-0" />
      )}
      {filtered ? (
        // The end of a path says more than its start.
        <span className="truncate" dir="rtl">
          <bdi>{row.path}</bdi>
        </span>
      ) : (
        <span className="truncate">{row.name}</span>
      )}
    </Link>
  );
}
