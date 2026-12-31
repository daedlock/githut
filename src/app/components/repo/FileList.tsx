import { Link } from "@tanstack/react-router";
import {
  ChevronRight,
  CornerLeftUp,
  FileSymlink,
  FileText,
  Folder,
  FolderGit2,
  GitCommitHorizontal,
} from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { Skeleton } from "@/app/components/ui/skeleton";
import { useDirectoryCommits } from "@/app/hooks/useDirectoryCommits";
import type { PathCommit } from "@/app/hooks/usePathCommit";
import { type ContentEntry, DIRECTORY_LIMIT } from "@/app/hooks/useRepoContents";
import { cn } from "@/app/lib/cn";
import { formatFullDate, formatRelativeTime } from "@/app/lib/time";

const FILE_LIST_SKELETON_KEYS = [
  "row-1",
  "row-2",
  "row-3",
  "row-4",
  "row-5",
  "row-6",
  "row-7",
  "row-8",
] as const;

/** Links that keep the branch and drop everything about the file on show. */
function CodeLink({
  owner,
  repo,
  branch,
  path,
  view,
  ...props
}: Omit<ComponentProps<typeof Link>, "to" | "params" | "search"> & {
  owner: string;
  repo: string;
  branch: string | undefined;
  path: string;
  view?: "blob";
}) {
  return (
    <Link
      to="/$owner/$repo/code"
      params={{ owner, repo }}
      search={{ branch, path: path || undefined, view }}
      {...props}
    />
  );
}

export function Breadcrumb({
  owner,
  repo,
  path,
  branch,
}: {
  owner: string;
  repo: string;
  path: string;
  /** The `branch` search param; empty on the default branch. */
  branch: string | undefined;
}) {
  const parts = path ? path.split("/") : [];
  const link =
    "rounded-sm underline-offset-2 outline-none hover:underline focus-visible:ring-1 focus-visible:ring-ring";

  return (
    <nav aria-label="Path" className="min-w-0 font-mono text-body">
      {/* Wraps between folders: every part of a deep path stays readable and reachable. */}
      <ol className="flex flex-wrap items-center gap-x-1">
        <li>
          <CodeLink
            owner={owner}
            repo={repo}
            branch={branch}
            path=""
            className={cn(link, parts.length ? "text-muted-foreground" : "text-foreground")}
          >
            {repo}
          </CodeLink>
        </li>
        {parts.map((part, i) => {
          const segPath = parts.slice(0, i + 1).join("/");
          const isLast = i === parts.length - 1;
          return (
            <li key={segPath} className="flex min-w-0 items-center gap-1">
              <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" />
              {isLast ? (
                <span aria-current="page" className="min-w-0 break-all text-foreground">
                  {part}
                </span>
              ) : (
                <CodeLink
                  owner={owner}
                  repo={repo}
                  branch={branch}
                  path={segPath}
                  className={cn(link, "break-all text-muted-foreground hover:text-foreground")}
                >
                  {part}
                </CodeLink>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

export function FileList({
  owner,
  repo,
  refName,
  entries,
  isPending,
  path,
  commit,
  commitPending,
  actions,
}: {
  owner: string;
  repo: string;
  /** The `branch` search param; empty on the default branch. */
  refName?: string;
  entries: ContentEntry[] | undefined;
  isPending: boolean;
  path: string;
  commit: PathCommit | null | undefined;
  commitPending: boolean;
  /** At the end of the commit strip. */
  actions?: ReactNode;
}) {
  const sorted = entries
    ? [...entries].sort((a, b) => {
        if (a.type === b.type) return a.name.localeCompare(b.name);
        return a.type === "dir" ? -1 : 1;
      })
    : [];

  const showParent = !!path;
  const { data: commits, isPending: commitsPending } = useDirectoryCommits(
    owner,
    repo,
    sorted.map((entry) => entry.path),
    refName,
  );

  return (
    <div className="overflow-hidden rounded-md border border-border">
      {/* commit strip */}
      <div className="flex items-center gap-2 border-b border-border bg-muted px-4 py-2">
        <GitCommitHorizontal className="size-3.5 text-muted-foreground shrink-0" />
        {commitPending ? (
          <span
            className="flex min-w-0 flex-1 h-[1lh] items-center text-ui"
            role="status"
            aria-label="Loading latest commit"
          >
            <Skeleton className="h-3.5 w-64" />
          </span>
        ) : commit ? (
          <>
            <Link
              to="/$owner/$repo/commit/$sha"
              params={{ owner, repo, sha: commit.sha }}
              title={commit.message}
              className="flex-1 min-w-0 truncate rounded-sm text-ui text-foreground underline-offset-2 outline-none hover:underline focus-visible:ring-1 focus-visible:ring-ring"
            >
              {commit.message}
            </Link>
            <span className="ml-auto flex shrink-0 items-center gap-2 text-caption text-muted-foreground">
              <span className="hidden max-w-40 truncate @min-[560px]/pane:inline">
                {commit.authorName}
              </span>
              <span title={formatFullDate(commit.date)}>{formatRelativeTime(commit.date)}</span>
            </span>
          </>
        ) : (
          <span className="flex-1 text-ui text-muted-foreground">No commits found</span>
        )}
        {actions}
      </div>

      {isPending && (
        <span className="sr-only" role="status">
          Loading files
        </span>
      )}
      <table className="w-full table-fixed border-collapse text-body">
        <tbody className={isPending ? "skeleton-fade" : undefined}>
          {isPending ? (
            FILE_LIST_SKELETON_KEYS.map((key) => <SkeletonRow key={key} />)
          ) : (
            <>
              {showParent && (
                <ParentRow
                  owner={owner}
                  repo={repo}
                  branch={refName}
                  path={path.split("/").slice(0, -1).join("/")}
                />
              )}
              {sorted.map((entry) => (
                <FileRow
                  key={entry.path}
                  owner={owner}
                  repo={repo}
                  entryCommit={commits?.[entry.path]}
                  entryCommitPending={commitsPending}
                  entry={entry}
                  branch={refName}
                />
              ))}
            </>
          )}
        </tbody>
      </table>
      {entries?.length === DIRECTORY_LIMIT && (
        <p className="border-t border-border px-4 py-2 text-caption text-muted-foreground">
          GitHub lists at most {DIRECTORY_LIMIT.toLocaleString()} entries here, so some may be
          missing.
        </p>
      )}
    </div>
  );
}

/** Covers its row, so the whole row is the link while the message keeps its own. */
const ROW_LINK =
  "min-w-0 truncate outline-none after:absolute after:inset-0 focus-visible:after:ring-1 focus-visible:after:ring-inset focus-visible:after:ring-ring";

function ParentRow({
  owner,
  repo,
  branch,
  path,
}: {
  owner: string;
  repo: string;
  branch: string | undefined;
  path: string;
}) {
  return (
    <tr className="group relative border-b border-border transition-colors duration-75 hover:bg-muted">
      <td className="min-w-0 py-2 pl-4 pr-4">
        <div className="flex h-[1lh] min-w-0 items-center gap-2 text-body">
          <CornerLeftUp className="size-4 shrink-0 text-muted-foreground" />
          <CodeLink
            owner={owner}
            repo={repo}
            branch={branch}
            path={path}
            data-keyboard-list-item
            aria-label="Parent folder"
            className={cn(ROW_LINK, "font-mono text-code text-muted-foreground")}
          >
            ..
          </CodeLink>
        </div>
      </td>
      <td className="hidden px-4 py-2 @3xl/pane:table-cell @3xl/pane:w-[52%]" />
      <td className="w-[8.5rem] py-2 pr-4">
        <span className="block h-[1lh] text-body" />
      </td>
    </tr>
  );
}

function FileRow({
  owner,
  repo,
  entryCommit,
  entryCommitPending,
  entry,
  branch,
}: {
  owner: string;
  repo: string;
  entryCommit: PathCommit | null | undefined;
  entryCommitPending: boolean;
  entry: ContentEntry;
  branch: string | undefined;
}) {
  const isDir = entry.type === "dir";

  return (
    <tr className="group relative border-b border-border transition-colors duration-75 last:border-0 hover:bg-muted">
      <td className="min-w-0 py-2 pl-4 pr-4">
        <div className="flex h-[1lh] min-w-0 items-center gap-2 text-body">
          {isDir ? (
            <Folder className="size-4 shrink-0 text-muted-foreground" />
          ) : entry.type === "submodule" ? (
            <FolderGit2 className="size-4 shrink-0 text-muted-foreground" />
          ) : entry.type === "symlink" ? (
            <FileSymlink className="size-4 shrink-0 text-muted-foreground" />
          ) : (
            <FileText className="size-4 shrink-0 text-muted-foreground" />
          )}
          <CodeLink
            owner={owner}
            repo={repo}
            branch={branch}
            path={entry.path}
            view={isDir ? undefined : "blob"}
            data-keyboard-list-item
            title={entry.name}
            className={cn(ROW_LINK, "font-mono text-code text-foreground")}
          >
            {entry.name}
          </CodeLink>
          {entry.type === "submodule" && (
            <span className="shrink-0 font-mono text-caption text-muted-foreground">
              @ {entry.sha.slice(0, 7)}
            </span>
          )}
        </div>
      </td>
      <td className="hidden px-4 py-2 @3xl/pane:table-cell @3xl/pane:w-[52%]">
        {entryCommitPending ? (
          <span className="flex h-[1lh] items-center text-body">
            <Skeleton className="h-3.5 w-80 max-w-full" />
          </span>
        ) : entryCommit?.message ? (
          <Link
            to="/$owner/$repo/commit/$sha"
            params={{ owner, repo, sha: entryCommit.sha }}
            title={entryCommit.message}
            className={cn(
              "relative z-10 block truncate rounded-sm text-body underline-offset-2 outline-none",
              "text-muted-foreground hover:text-foreground hover:underline",
              "focus-visible:ring-1 focus-visible:ring-ring",
              "transition-colors duration-75",
            )}
          >
            {entryCommit.message}
          </Link>
        ) : (
          <span className="block truncate text-body text-muted-foreground">—</span>
        )}
      </td>
      <td className="w-[8.5rem] py-2 pr-4 text-right">
        {/* Body-height line box in both states: the caption-sized time must
            not set the row height, or rows grow as each commit arrives. */}
        <span className="flex h-[1lh] items-center justify-end text-body">
          {entryCommitPending ? (
            <Skeleton className="h-3.5 w-16" />
          ) : (
            <span className="whitespace-nowrap font-mono text-caption text-muted-foreground">
              {entryCommit ? formatRelativeTime(entryCommit.date) : ""}
            </span>
          )}
        </span>
      </td>
    </tr>
  );
}

function SkeletonRow() {
  return (
    <tr className="border-b border-border last:border-0">
      <td className="py-2 pl-4 pr-4">
        <div className="flex h-[1lh] min-w-0 items-center gap-2 text-body">
          <Skeleton className="size-4" />
          <span className="flex min-w-0 items-center">
            <Skeleton className="h-3.5 w-32" />
          </span>
        </div>
      </td>
      <td className="hidden px-4 py-2 @3xl/pane:table-cell @3xl/pane:w-[52%]">
        <span className="flex min-w-0 h-[1lh] items-center text-body">
          <Skeleton className="h-3.5 w-80 max-w-full" />
        </span>
      </td>
      <td className="w-[8.5rem] py-2 pr-4">
        <span className="flex h-[1lh] items-center justify-end text-body">
          <Skeleton className="h-3.5 w-16" />
        </span>
      </td>
    </tr>
  );
}
