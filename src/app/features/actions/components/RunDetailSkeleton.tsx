import { Skeleton, SkeletonGroup } from "@/app/components/ui/skeleton";

export function RunDetailSkeleton() {
  return (
    <SkeletonGroup label="Loading workflow run" className="flex flex-col gap-6">
      <div className="flex items-start gap-3">
        <Skeleton className="mt-1 size-5 shrink-0 rounded-full" />
        <div className="flex flex-1 flex-col gap-2.5">
          <Skeleton className="h-6 w-2/3" />
          <Skeleton className="h-4 w-1/2" />
        </div>
      </div>
      <div className="flex flex-col gap-6 @3xl/pane:flex-row @3xl/pane:gap-8">
        <div className="flex shrink-0 flex-col gap-4 @3xl/pane:w-60">
          <Skeleton className="h-8 w-full" />
          <div className="hidden flex-col gap-4 px-2 @3xl/pane:flex">
            {[72, 56, 80, 64].map((width) => (
              <Skeleton key={width} className="h-4" style={{ width: `${width}%` }} />
            ))}
          </div>
        </div>
        <div className="min-w-0 flex-1">
          <ContentSkeleton />
        </div>
      </div>
    </SkeletonGroup>
  );
}

export function ContentSkeleton() {
  return (
    <SkeletonGroup label="Loading jobs" className="flex flex-col gap-4">
      <Skeleton className="h-7 w-1/3" />
      <Skeleton className="h-72 w-full rounded-lg" />
    </SkeletonGroup>
  );
}
