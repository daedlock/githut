/**
 * Loading, empty and error states (docs/design/projects.md §9). Skeletons
 * mirror each layout's final geometry exactly.
 */
import { AlertCircle, Archive, SquareKanban } from "lucide-react";
import { type ReactNode, useState } from "react";
import { Button } from "@/app/components/ui/button";
import { Container } from "@/app/components/ui/Container";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/app/components/ui/dialog";
import { Skeleton, SkeletonGroup } from "@/app/components/ui/skeleton";
import type { Layout } from "../data/types";

const ROW_WIDTHS = ["58%", "42%", "66%", "36%", "52%", "47%", "61%", "39%"];

function ListSkeleton() {
  return (
    <Container className="pt-2">
      <SkeletonGroup className="flex flex-col gap-1" label="Loading items">
        <div className="flex min-h-10 items-center gap-2 rounded-md bg-muted/60 px-3">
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
    <SkeletonGroup className="flex gap-3 px-4 pt-2 @xl/pane:px-6" label="Loading board">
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

function Centered({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 px-5 py-16 text-center">
      {icon}
      {children}
    </div>
  );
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
    <Centered
      icon={
        archived ? (
          <Archive className="size-5 text-(--color-fg-faint)" aria-hidden />
        ) : (
          <SquareKanban className="size-5 text-(--color-fg-faint)" aria-hidden />
        )
      }
    >
      <p className="text-body text-muted-foreground">
        {archived ? "No archived items." : filtered ? "No items match." : "No items in this view."}
      </p>
      {filtered && (
        <Button variant="link" size="sm" onClick={onClear}>
          Clear filters
        </Button>
      )}
    </Centered>
  );
}

function ErrorState({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const message = error instanceof Error ? error.message : "";
  const scope = /scope|project/i.test(message) && /permission|scope|access/i.test(message);
  return (
    <Centered icon={<AlertCircle className="size-5 text-destructive" aria-hidden />}>
      <p className="text-body text-muted-foreground">
        {scope
          ? "Githut needs permission to read your projects."
          : /unavailable/i.test(message)
            ? message
            : "Couldn't load this project."}
      </p>
      <Button variant={scope ? "default" : "outline"} size="sm" onClick={onRetry}>
        {scope ? "Authorize" : "Retry"}
      </Button>
    </Centered>
  );
}

export const ProjectStates = { Loading, Empty, Error: ErrorState };

/** A confirm built on the app Dialog (no scroll lock; DESIGN.md › Settings). */
export function useConfirm() {
  const [req, setReq] = useState<{
    title: string;
    body: ReactNode;
    action: string;
    destructive?: boolean;
    resolve: (ok: boolean) => void;
  } | null>(null);
  const confirm = (opts: {
    title: string;
    body: ReactNode;
    action: string;
    destructive?: boolean;
  }) => new Promise<boolean>((resolve) => setReq({ ...opts, resolve }));
  const close = (ok: boolean) => {
    req?.resolve(ok);
    setReq(null);
  };
  const dialog = (
    <Dialog open={!!req} onOpenChange={(o) => !o && close(false)}>
      <DialogContent className="max-w-sm" showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>{req?.title}</DialogTitle>
          <DialogDescription>{req?.body}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="ghost" onClick={() => close(false)}>
            Cancel
          </Button>
          <Button
            variant={req?.destructive ? "destructive" : "default"}
            onClick={() => close(true)}
            autoFocus
          >
            {req?.action}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
  return { confirm, dialog };
}
