import { Link } from "@tanstack/react-router";
import { CheckCircle2, CircleDot, FileCode2, FolderGit2, GitPullRequest } from "lucide-react";
import { LiveUpdates } from "@/app/components/LiveUpdates";
import { EmptyState, ErrorState } from "@/app/components/PageState";
import { Button } from "@/app/components/ui/button";
import { Container } from "@/app/components/ui/Container";
import { Skeleton, SkeletonGroup } from "@/app/components/ui/skeleton";
import { DashRow } from "@/app/features/dashboard/components/DashRow";
import {
  type DashboardItem,
  useWorkMeta,
  useWorkSection,
  type WorkSectionKey,
} from "@/app/features/dashboard/hooks";
import { useRecentItems } from "@/app/hooks/useCommandPaletteItems";
import { useListNavigation } from "@/app/hooks/useListNavigation";
import { describeError } from "@/app/lib/github/errors";
import type { RecentKind } from "@/app/lib/recentItems";

const SECTIONS: { key: WorkSectionKey; title: string }[] = [
  { key: "review", title: "Review requested" },
  { key: "assigned", title: "Assigned to you" },
  { key: "mine", title: "Your open pull requests" },
  { key: "mentioned", title: "Mentions you" },
];

type Section = ReturnType<typeof useWorkSection>;

/**
 * Everything open that involves you, across repositories (GLOSSARY → Your
 * work). Each section loads and fails by itself, so one bad answer never hides
 * the rest or passes for an empty list.
 */
export function YourWorkView() {
  const queries: Record<WorkSectionKey, Section> = {
    review: useWorkSection("review"),
    assigned: useWorkSection("assigned"),
    mine: useWorkSection("mine"),
    mentioned: useWorkSection("mentioned"),
  };
  const all = Object.values(queries);
  const pending = all.some((query) => query.isPending);
  const failed = all.every((query) => query.isError && !query.data);
  const nothing = all.every((query) => query.isSuccess && query.data.items.length === 0);
  useListNavigation(!pending);

  if (failed)
    return (
      <Container>
        <ErrorState
          title="Couldn't load your work"
          error={queries.review.error}
          onRetry={() => {
            for (const query of all) void query.refetch();
          }}
        />
        <RecentlyViewed />
      </Container>
    );

  return (
    <Container>
      <LiveUpdates ready={!pending} announce={false}>
        <div className="flex flex-col gap-7">
          {nothing ? (
            <EmptyState
              icon={CheckCircle2}
              title="Nothing needs you"
              description="Review requests, assigned issues, your open pull requests and mentions show up here."
            />
          ) : (
            SECTIONS.map(({ key, title }) => (
              <WorkSection key={key} title={title} query={queries[key]} own={key === "mine"} />
            ))
          )}
          <RecentlyViewed />
        </div>
      </LiveUpdates>
    </Container>
  );
}

const NO_ITEMS: DashboardItem[] = [];

function WorkSection({ title, query, own }: { title: string; query: Section; own: boolean }) {
  const items = query.data?.items ?? NO_ITEMS;
  const meta = useWorkMeta(items);
  if (query.isSuccess && items.length === 0) return null;
  const left = Math.min(query.data?.total ?? 0, 1000) - items.length;
  return (
    <section aria-label={title} className="flex flex-col gap-1">
      <SectionHeading title={title} count={query.data?.total} />
      {query.isError && (
        <div role="alert" className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2">
          <span className="text-ui text-muted-foreground">
            {query.data ? "Couldn't refresh this list." : "Couldn't load this list."}{" "}
            {describeError(query.error)}
          </span>
          <Button
            size="sm"
            variant="secondary"
            disabled={query.isFetching}
            onClick={() => void query.refetch()}
          >
            Try again
          </Button>
        </div>
      )}
      {query.isPending && <RowSkeletons label={`Loading ${title.toLowerCase()}`} />}
      {items.map((item) => (
        <DashRow key={item.id} item={item} meta={meta.get(item.node_id)} showAuthor={!own} />
      ))}
      {query.data?.incomplete && (
        <p className="px-4 py-1 text-ui text-muted-foreground">
          GitHub's search timed out, so some items may be missing.
        </p>
      )}
      {query.hasNextPage && (
        <Button
          size="sm"
          variant="ghost"
          className="ml-2 self-start"
          disabled={query.isFetchingNextPage}
          onClick={() => void query.fetchNextPage()}
        >
          {query.isFetchingNextPage ? "Loading…" : `Show more (${left} left)`}
        </Button>
      )}
    </section>
  );
}

function SectionHeading({ title, count }: { title: string; count?: number }) {
  return (
    <div className="flex h-8 items-center gap-2 px-4">
      <h2 className="text-ui font-medium text-foreground">{title}</h2>
      {count !== undefined && (
        <span className="font-mono text-caption tabular-nums text-muted-foreground">{count}</span>
      )}
    </div>
  );
}

function RowSkeletons({ label }: { label: string }) {
  return (
    <SkeletonGroup label={label} className="flex flex-col gap-1">
      {[0, 1, 2].map((index) => (
        <div key={index} className="flex gap-3 px-4 py-2.5">
          <Skeleton className="mt-0.5 size-4 rounded-full" />
          <div className="flex flex-1 flex-col gap-2 pt-0.5">
            <Skeleton className="h-4 w-3/5" />
            <Skeleton className="h-3 w-2/5" />
          </div>
        </div>
      ))}
    </SkeletonGroup>
  );
}

const RECENT_ICONS: Partial<Record<RecentKind, typeof CircleDot>> = {
  issue: CircleDot,
  pr: GitPullRequest,
  repo: FolderGit2,
};

/** Pages you closed lately, kept on this device. */
function RecentlyViewed() {
  const items = useRecentItems(20)
    .filter((item) => item.kind !== "page" && item.kind !== "action")
    .slice(0, 8);
  if (!items.length) return null;
  return (
    <section aria-label="Recently viewed" className="flex flex-col gap-1">
      <SectionHeading title="Recently viewed" />
      {items.map((item) => {
        const Icon = RECENT_ICONS[item.kind] ?? FileCode2;
        const url = new URL(item.href, "https://githut.invalid");
        return (
          <Link
            key={item.id}
            to={url.pathname}
            search={Object.fromEntries(url.searchParams) as never}
            hash={url.hash.slice(1) || undefined}
            data-keyboard-list-item
            className="flex h-9 min-w-0 items-center gap-3 rounded-lg px-4 outline-none transition-colors hover:bg-muted focus-visible:ring-1 focus-visible:ring-ring"
          >
            <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            <span className="min-w-0 truncate text-ui text-foreground">{item.label}</span>
            {item.meta && item.meta !== item.label && (
              <span className="min-w-0 truncate font-mono text-caption text-muted-foreground">
                {item.meta}
              </span>
            )}
          </Link>
        );
      })}
    </section>
  );
}
