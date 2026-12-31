/**
 * Loading, empty and error states (docs/design/projects.md §9). Skeletons
 * mirror each layout's final geometry exactly.
 */
import { Archive, SearchX, SquareKanban } from "lucide-react";
import { type ReactNode, useCallback, useState } from "react";
import { EmptyState, ErrorState } from "@/app/components/PageState";
import { Button } from "@/app/components/ui/button";
import { Container } from "@/app/components/ui/Container";
import { ConfirmDialog } from "@/app/components/ui/confirm-dialog";
import { Skeleton, SkeletonGroup } from "@/app/components/ui/skeleton";
import { explain } from "../data/errors";
import type { Layout } from "../data/types";

const ROW_WIDTHS = ["58%", "42%", "66%", "36%", "52%", "47%", "61%", "39%"];

function ListSkeleton() {
  return (
    <Container className="pt-2">
      <SkeletonGroup className="flex flex-col gap-1" label="Loading items">
        <div className="flex min-h-10 items-center gap-2 rounded-md px-3">
          <Skeleton className="size-3.5 rounded-full" />
          <Skeleton className="h-3 w-24" />
        </div>
        {ROW_WIDTHS.map((w) => (
          <div key={w} className="flex h-10 items-center gap-3 pr-4 pl-10">
            <Skeleton className="size-3.5 rounded-full" />
            <Skeleton className="h-3 w-(--id-w) max-w-20" />
            <Skeleton className="h-3.5" style={{ width: w }} />
            <span className="ml-auto flex items-center gap-1">
              <Skeleton className="h-3 w-14" />
              <Skeleton className="size-5 rounded-full" />
            </span>
          </div>
        ))}
      </SkeletonGroup>
    </Container>
  );
}

function BoardSkeleton() {
  return (
    <SkeletonGroup className="flex gap-3 px-4 pt-2 @3xl/pane:px-6" label="Loading board">
      {[3, 2, 4, 1].map((n, lane) => (
        <div
          key={`lane-${n}`}
          className="flex w-72 shrink-0 flex-col gap-1.5 rounded-lg bg-muted/60 p-1.5"
        >
          <div className="flex h-10 items-center gap-2 px-1.5">
            <Skeleton className="size-3.5 rounded-full" />
            <Skeleton className="h-3 w-20" />
          </div>
          {["a", "b", "c", "d"].slice(0, n).map((k, i) => (
            <div
              key={k}
              className="flex flex-col gap-2 rounded-lg bg-background p-3 ring-1 ring-(--color-island-edge)"
            >
              <Skeleton className="h-2.5 w-16" />
              <Skeleton
                className="h-3.5"
                style={{ width: ROW_WIDTHS[(lane + i) % ROW_WIDTHS.length] }}
              />
              <Skeleton className="h-3 w-24" />
            </div>
          ))}
        </div>
      ))}
    </SkeletonGroup>
  );
}

function RoadmapSkeleton() {
  return (
    <SkeletonGroup className="flex flex-col" label="Loading roadmap">
      <div className="h-14 border-b border-(--color-island-edge)" />
      {ROW_WIDTHS.map((w, i) => (
        <div key={w} className="flex h-10 items-center">
          <div className="flex w-64 shrink-0 items-center gap-2 px-4">
            <Skeleton className="size-3.5 rounded-full" />
            <Skeleton className="h-3.5" style={{ width: w }} />
          </div>
          <Skeleton
            className="h-6 rounded-md"
            style={{ marginLeft: `${(i * 37) % 300}px`, width: `${120 + ((i * 53) % 200)}px` }}
          />
        </div>
      ))}
    </SkeletonGroup>
  );
}

function Loading({ layout }: { layout: Layout }) {
  if (layout === "BOARD_LAYOUT") return <BoardSkeleton />;
  if (layout === "ROADMAP_LAYOUT") return <RoadmapSkeleton />;
  return <ListSkeleton />;
}

function Empty({
  filtered,
  archived,
  onClear,
}: {
  filtered: boolean;
  archived: boolean;
  onClear: () => void;
}) {
  return (
    <EmptyState
      icon={archived ? Archive : filtered ? SearchX : SquareKanban}
      title={
        filtered
          ? `No ${archived ? "archived " : ""}items match`
          : archived
            ? "No archived items"
            : "No items yet"
      }
      description={
        filtered
          ? "Change or clear the search and filters to see more."
          : archived
            ? "Items you archive keep their field values and can be restored from here."
            : "Issues, pull requests and drafts added to this project show up here."
      }
      action={
        filtered && (
          <Button variant="secondary" size="sm" onClick={onClear}>
            Clear filters
          </Button>
        )
      }
    />
  );
}

function LoadError({
  title = "Couldn't load this project",
  error,
  onRetry,
}: {
  title?: string;
  error: unknown;
  onRetry: () => void;
}) {
  const reason = error instanceof Error && /unavailable/i.test(error.message) ? error.message : "";
  return <ErrorState title={title} error={new Error(reason || explain(error))} onRetry={onRetry} />;
}

export const ProjectStates = { Loading, Empty, Error: LoadError };

export interface ConfirmRequest {
  title: string;
  body: ReactNode;
  action: string;
  destructive?: boolean;
  /** Runs while the dialog waits; a rejection is shown there and can be retried. */
  run: () => unknown;
}

/** One confirm dialog for a page's destructive actions. */
export function useConfirm() {
  const [open, setOpen] = useState(false);
  // Outlives `open`, so the text doesn't vanish while the dialog fades out.
  const [req, setReq] = useState<ConfirmRequest | null>(null);
  const confirm = useCallback((next: ConfirmRequest) => {
    setReq(next);
    setOpen(true);
  }, []);
  const dialog = (
    <ConfirmDialog
      open={open}
      onOpenChange={setOpen}
      title={req?.title ?? ""}
      description={req?.body}
      confirmLabel={req?.action ?? "Continue"}
      destructive={req?.destructive}
      onConfirm={async () => {
        try {
          await req?.run();
        } catch (e) {
          throw new Error(explain(e));
        }
      }}
    />
  );
  return { confirm, dialog };
}
