import { Link } from "@tanstack/react-router";
import { Lock, Pin, Star, Trophy } from "lucide-react";
import { useMemo } from "react";
import { Card } from "@/app/components/ui/card";
import { Skeleton, SkeletonGroup } from "@/app/components/ui/skeleton";
import { cn } from "@/app/lib/cn";
import { formatRelativeTime } from "@/app/lib/time";
import type { RepoSummary } from "@/shared/types";
import { ProfileSectionHeader } from "./ProfileSectionHeader";

const TOP = 3;

export type ProfilePinnedProps = {
  pinned: RepoSummary[] | undefined;
  repos: RepoSummary[] | undefined;
  isLoading: boolean;
};

/** What the account pinned; when it pinned nothing, its three most starred. */
export function ProfilePinned({ pinned, repos, isLoading }: ProfilePinnedProps) {
  const top = useMemo(() => {
    if (pinned?.length) return pinned;
    if (!repos) return [];
    return [...repos]
      .filter((r) => r.stars > 0)
      .sort((a, b) => b.stars - a.stars)
      .slice(0, TOP);
  }, [pinned, repos]);

  if (isLoading) return <PinnedSkeleton />;
  if (top.length === 0) return null;

  return (
    <section className="flex flex-col gap-3">
      <ProfileSectionHeader
        title={pinned?.length ? "Pinned" : "Most starred"}
        icon={pinned?.length ? <Pin className="size-3.5" /> : <Trophy className="size-3.5" />}
      />

      <div className="grid grid-cols-1 gap-2 @min-[36rem]/pane:grid-cols-2 @min-[36rem]/pane:gap-3 @4xl/pane:grid-cols-3">
        {top.map((r) => (
          <PinnedCard key={r.id} repo={r} />
        ))}
      </div>
    </section>
  );
}

function PinnedCard({ repo }: { repo: RepoSummary }) {
  return (
    <Link
      to="/$owner/$repo"
      params={{ owner: repo.owner.login, repo: repo.name }}
      className={cn(
        "group h-full outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--color-focus)]",
      )}
    >
      <Card variant="muted" className="flex h-full min-h-[112px] flex-col gap-2 px-4 py-3.5">
        <header className="flex items-baseline justify-between gap-2">
          <span className="min-w-0 truncate font-mono text-body font-medium text-foreground group-hover:text-[color:var(--color-brand)]">
            {repo.name}
            {repo.visibility === "private" && (
              <Lock className="ml-1.5 inline size-3 text-muted-foreground" aria-label="Private" />
            )}
          </span>
          <span className="inline-flex shrink-0 items-center gap-1 font-mono text-caption tabular-nums text-muted-foreground">
            <Star className="size-3" aria-hidden />
            {formatStars(repo.stars)}
          </span>
        </header>

        <p
          className={cn(
            "flex-1 line-clamp-3 text-caption leading-relaxed",
            repo.description
              ? "text-muted-foreground"
              : "italic text-[color:var(--color-fg-faint)]",
          )}
        >
          {repo.description ?? "No description"}
        </p>

        <footer className="flex items-center justify-between gap-2 text-caption text-(--color-fg-faint)">
          {repo.language ? (
            <span className="inline-flex items-center gap-1.5">
              <span
                aria-hidden
                className="inline-block size-2 rounded-full"
                style={{ backgroundColor: "var(--chart-slot-1)" }}
              />
              <span className="text-muted-foreground">{repo.language}</span>
            </span>
          ) : (
            <span />
          )}
          <span className="font-mono tabular-nums">{formatRelativeTime(repo.pushedAt)}</span>
        </footer>
      </Card>
    </Link>
  );
}

function PinnedSkeleton() {
  return (
    <SkeletonGroup label="Loading pinned repositories" className="flex flex-col gap-3">
      <Skeleton className="h-3 w-32" />
      <div className="grid grid-cols-1 gap-3 @min-[36rem]/pane:grid-cols-2 @4xl/pane:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-[112px] rounded-xl" />
        ))}
      </div>
    </SkeletonGroup>
  );
}

function formatStars(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}m`;
  if (n >= 10_000) return `${Math.round(n / 1000)}k`;
  if (n >= 1_000) return `${(n / 1000).toFixed(1)}k`;
  return String(n);
}
