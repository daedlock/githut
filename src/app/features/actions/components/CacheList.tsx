import { Database, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { EmptyState, ErrorState } from "@/app/components/PageState";
import { Button } from "@/app/components/ui/button";
import { ConfirmDialog } from "@/app/components/ui/confirm-dialog";
import { Input } from "@/app/components/ui/input";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/app/components/ui/tooltip";
import { formatFullDate, formatRelativeTime } from "@/app/lib/time";
import { useActionsAccess, useCaches, useCacheUsage } from "../hooks";
import { formatBytes, plural } from "../lib/format";
import { CACHE_SORTS, type CacheSort, type RunsSearch, shortRef } from "../lib/runFilters";
import { useSentinel } from "../lib/useSentinel";
import { useDeleteCache } from "../mutations";
import type { ActionsCache } from "../schemas";
import { QueryError } from "./Notice";
import { BranchPicker, Picker } from "./Picker";
import { RunListSkeleton } from "./RunList";

export function CacheList({
  owner,
  repo,
  search,
  onChange,
}: {
  owner: string;
  repo: string;
  search: RunsSearch;
  onChange: (search: Partial<RunsSearch>) => void;
}) {
  const [typed, setTyped] = useState(search.key ?? "");
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  // Follow Back and Clear, but never over something still being typed.
  useEffect(() => {
    if (timer.current === undefined) setTyped(search.key ?? "");
  }, [search.key]);
  const type = (value: string) => {
    setTyped(value);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      timer.current = undefined;
      onChange({ key: value.trim() || undefined });
    }, 250);
  };
  const sort: CacheSort = search.sort ?? "last_accessed_at";
  const query = useCaches(owner, repo, {
    key: search.key,
    ref: search.branch && `refs/heads/${search.branch}`,
    sort,
  });
  const usage = useCacheUsage(owner, repo).data;
  const { canWrite } = useActionsAccess(owner, repo);
  const remove = useDeleteCache(owner, repo);
  const [deleting, setDeleting] = useState<ActionsCache | null>(null);
  const caches = [
    ...new Map(query.data?.pages.flatMap((p) => p.actions_caches).map((c) => [c.id, c])).values(),
  ];
  const filtered = !!(search.key || search.branch);
  const more = useSentinel(
    query.hasNextPage && !query.isFetchingNextPage && !query.isError,
    () => void query.fetchNextPage(),
  );

  return (
    <div className="flex flex-col gap-3">
      <header className="flex flex-col gap-1">
        <h1 className="text-heading font-[475] tracking-tight">Caches</h1>
        <p className="text-ui text-muted-foreground tabular-nums">
          {usage
            ? `${plural(usage.active_caches_count, "cache")} using ${formatBytes(usage.active_caches_size_in_bytes)}. `
            : ""}
          GitHub removes the ones unused for 7 days.
        </p>
      </header>
      <div className="flex flex-wrap items-center gap-1 rounded-lg bg-muted p-2">
        <Input
          type="search"
          value={typed}
          onChange={(e) => type(e.target.value)}
          placeholder="Key starts with"
          aria-label="Filter by key"
          className="h-7 min-w-40 flex-1 bg-background text-ui"
        />
        <BranchPicker
          owner={owner}
          repo={repo}
          value={search.branch}
          onChange={(branch) => onChange({ branch })}
        />
        <Picker
          label="Sort"
          value={sort}
          options={Object.entries(CACHE_SORTS).map(([value, label]) => ({ value, label }))}
          onChange={(next) => onChange({ sort: next as CacheSort })}
        />
      </div>
      {query.isError && query.data ? (
        <QueryError
          title="Couldn't load more caches."
          error={query.error}
          onRetry={() =>
            void (query.isFetchNextPageError ? query.fetchNextPage() : query.refetch())
          }
        />
      ) : null}
      {query.isPending ? (
        <RunListSkeleton label="Loading caches" />
      ) : !query.data ? (
        <ErrorState
          title="Couldn't load the caches"
          error={query.error}
          onRetry={() => void query.refetch()}
        />
      ) : !caches.length ? (
        <EmptyState
          icon={Database}
          title={filtered ? "No caches match" : "No caches"}
          description={
            filtered
              ? "Try the start of the key, or another branch."
              : "Workflows that use actions/cache or a setup action with caching keep them here."
          }
          action={
            filtered ? (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => onChange({ key: undefined, branch: undefined })}
              >
                Clear filters
              </Button>
            ) : undefined
          }
        />
      ) : (
        <ul className="flex flex-col gap-1">
          {caches.map((cache) => (
            <li
              key={cache.id}
              className="flex items-start gap-3 rounded-lg px-4 py-2.5 hover:bg-muted"
            >
              <Database className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <p className="line-clamp-2 font-mono text-ui wrap-anywhere" title={cache.key}>
                  {cache.key}
                </p>
                <p className="flex flex-wrap gap-x-3 text-ui text-muted-foreground">
                  <span className="tabular-nums">{formatBytes(cache.size_in_bytes)}</span>
                  {cache.ref ? <span className="font-mono">{shortRef(cache.ref)}</span> : null}
                  {cache.last_accessed_at ? (
                    <span title={formatFullDate(cache.last_accessed_at)}>
                      Used {formatRelativeTime(cache.last_accessed_at)}
                    </span>
                  ) : null}
                </p>
              </div>
              {canWrite ? (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      aria-label={`Delete cache ${cache.key}`}
                      onClick={() => setDeleting(cache)}
                    >
                      <Trash2 />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>Delete cache</TooltipContent>
                </Tooltip>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      <div ref={more} />
      {query.isFetchingNextPage ? (
        <p className="py-3 text-center text-ui text-muted-foreground">Loading more…</p>
      ) : null}
      {deleting ? (
        <ConfirmDialog
          open
          onOpenChange={(open) => {
            if (!open) setDeleting(null);
          }}
          title="Delete this cache?"
          description={
            <>
              <span className="font-mono wrap-anywhere">{deleting.key}</span> will be removed from
              GitHub. The next run that wants it has to build it again.
            </>
          }
          confirmLabel="Delete cache"
          destructive
          onConfirm={async () => {
            await remove.mutateAsync(deleting.id);
            toast.success("Cache deleted");
          }}
        />
      ) : null}
    </div>
  );
}
