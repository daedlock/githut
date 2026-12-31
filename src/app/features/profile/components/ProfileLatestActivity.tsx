import { Link } from "@tanstack/react-router";
import { Activity } from "lucide-react";
import { useMemo } from "react";
import { Card } from "@/app/components/ui/card";
import { Skeleton, SkeletonGroup } from "@/app/components/ui/skeleton";
import { cn } from "@/app/lib/cn";
import { formatRelativeTime } from "@/app/lib/time";
import { type ActivityItem, latestActivity } from "../activity";
import type { GitHubEvent } from "../schemas";
import { ProfileSectionHeader } from "./ProfileSectionHeader";
import { SectionError, type SectionQuery } from "./SectionError";

const MAX = 6;

/** The last few public events; each opens the pull request, issue or commit it's about. */
export function ProfileLatestActivity({ events }: { events: SectionQuery<GitHubEvent[]> }) {
  const items = useMemo(() => latestActivity(events.data ?? [], MAX), [events.data]);

  return (
    <Card variant="muted" className="flex flex-col gap-3 px-4 py-4 @3xl/pane:px-5 @3xl/pane:py-5">
      <ProfileSectionHeader title="Latest activity" icon={<Activity className="size-3.5" />} />
      {events.data === undefined && events.error ? (
        <SectionError what="activity" error={events.error} onRetry={events.refetch} />
      ) : events.isPending ? (
        <ActivitySkeleton />
      ) : items.length === 0 ? (
        <p className="py-2 text-ui text-muted-foreground">
          No public activity in the last 30 days.
        </p>
      ) : (
        <ul className="-mx-2 flex flex-col">
          {items.map((item) => (
            <ActivityRow key={item.id} item={item} />
          ))}
        </ul>
      )}
    </Card>
  );
}

function ActivityRow({ item }: { item: ActivityItem }) {
  const Icon = item.icon;
  const [path, hash] = item.href.split("#");
  return (
    <li>
      <Link
        to={path as string}
        hash={hash}
        title={`${item.repo}${item.title ? `: ${item.title}` : ""}`}
        className="flex min-w-0 items-center gap-2 rounded-md px-2 py-1 text-ui outline-none transition-colors hover:bg-background focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Icon className={cn("size-3.5 shrink-0", item.tone)} aria-hidden />
        <span className="shrink-0 text-muted-foreground">{item.verb}</span>
        <span className="min-w-0 truncate">
          <span className="font-mono text-code text-foreground">{item.target}</span>
          {item.title && <span className="ml-2 text-muted-foreground">{item.title}</span>}
        </span>
        <span className="ml-auto shrink-0 text-caption tabular-nums text-muted-foreground">
          {formatRelativeTime(item.iso)}
        </span>
      </Link>
    </li>
  );
}

function ActivitySkeleton() {
  return (
    <SkeletonGroup label="Loading activity" className="flex flex-col">
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <div key={i} className="flex h-7 items-center gap-2">
          <Skeleton className="size-3.5 shrink-0 rounded-full" />
          <Skeleton className="h-3 w-12" />
          <Skeleton className="h-3 w-32" />
          <Skeleton className="ml-auto h-3 w-14" />
        </div>
      ))}
    </SkeletonGroup>
  );
}
