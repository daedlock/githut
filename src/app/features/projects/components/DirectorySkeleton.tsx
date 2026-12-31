import { Container } from "@/app/components/ui/Container";
import { Skeleton, SkeletonGroup } from "@/app/components/ui/skeleton";

export function DirectoryRowsSkeleton() {
  return (
    <SkeletonGroup className="flex flex-col gap-1" label="Loading projects">
      {["52%", "38%", "61%", "44%", "33%"].map((w) => (
        <div key={w} className="flex items-start gap-3 px-4 py-2.5">
          <Skeleton className="mt-0.5 size-4" />
          <div className="flex flex-1 flex-col gap-2 pt-0.5">
            <Skeleton className="h-3.5" style={{ width: w }} />
            <Skeleton className="h-3 w-48" />
          </div>
        </div>
      ))}
    </SkeletonGroup>
  );
}

/** While the directory's code loads: the same frame the page draws, so nothing jumps. */
export function DirectorySkeleton() {
  return (
    <Container className="py-6">
      <div className="mb-2 h-11 rounded-lg bg-muted" />
      <div className="mt-4">
        <DirectoryRowsSkeleton />
      </div>
    </Container>
  );
}
