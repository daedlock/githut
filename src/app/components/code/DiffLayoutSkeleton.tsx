import { Container } from "@/app/components/ui/Container";
import { Skeleton, SkeletonGroup } from "@/app/components/ui/skeleton";

/** Keep the same container, toolbar, file tree, and gutters as DiffLayout. */
export function DiffLayoutSkeleton({
  sidebar = true,
  review = false,
}: {
  sidebar?: boolean;
  review?: boolean;
}) {
  return (
    <Container>
      <SkeletonGroup label="Loading changed files">
        <div className="flex h-10 items-center gap-2 border-b border-border">
          <Skeleton className="size-7" />
          <Skeleton className="h-4 w-28" />
          <Skeleton className="ml-auto h-7 w-7" />
          <Skeleton className="hidden h-7 w-16 @md/pane:block" />
          {review && <Skeleton className="h-6 w-28" />}
        </div>
        <div className="flex w-full">
          {sidebar && (
            <div className="-ml-2 hidden w-[320px] shrink-0 flex-col gap-3.5 px-2 pt-3 @4xl/pane:flex">
              <Skeleton className="h-8 w-full" />
              {[72, 88, 60, 80, 68].map((width) => (
                <Skeleton key={width} className="h-3.5" style={{ width: `${width}%` }} />
              ))}
            </div>
          )}
          <div className="flex min-w-0 flex-1 flex-col gap-3 py-3 @4xl/pane:pl-2">
            {[0, 1].map((file) => (
              <div key={file} className="overflow-hidden rounded-lg border border-border">
                <div className="flex h-10 items-center gap-3 border-b border-border bg-muted px-3">
                  <Skeleton className="size-4 shrink-0" />
                  <Skeleton className="h-3.5 w-64" />
                </div>
                <div className="flex flex-col gap-2 p-4">
                  {[72, 56, 84, 48, 64, 76].map((width) => (
                    <div key={width} className="flex gap-4">
                      <Skeleton className="h-3 w-6 shrink-0" />
                      <Skeleton className="h-3" style={{ width: `${width}%` }} />
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      </SkeletonGroup>
    </Container>
  );
}
