/**
 * Project header (docs/design/projects.md §3): title, health pill, ⋯ menu.
 * Description sits on its own quiet line below.
 */
import {
  Copy,
  ExternalLink,
  MoreHorizontal,
  RotateCcw,
  Settings2,
  SquareKanban,
  XCircle,
} from "lucide-react";
import { Button } from "@/app/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@/app/components/ui/dropdown-menu";
import { Skeleton } from "@/app/components/ui/skeleton";
import { cn } from "@/app/lib/cn";
import type { Health, ProjectMeta, StatusUpdate } from "../data/types";
import { fmtDate } from "./fields";
import { MetaDot } from "./glyphs";

export const HEALTH: Record<Health, { label: string; tone: string }> = {
  ON_TRACK: { label: "On track", tone: "var(--color-success)" },
  AT_RISK: { label: "At risk", tone: "var(--color-warning)" },
  OFF_TRACK: { label: "Off track", tone: "var(--color-danger)" },
  COMPLETE: { label: "Complete", tone: "var(--color-pr-merged)" },
  INACTIVE: { label: "Inactive", tone: "var(--color-fg-faint)" },
};

export function HealthPill({
  update,
  onClick,
  compact,
}: {
  update: StatusUpdate;
  onClick?: () => void;
  compact?: boolean;
}) {
  if (!update.status) return null;
  const h = HEALTH[update.status];
  const content = (
    <>
      <span aria-hidden className="size-1.5 rounded-full" style={{ backgroundColor: h.tone }} />
      {!compact && (
        <>
          <span
            className={cn(
              update.status === "INACTIVE" ? "text-muted-foreground" : "text-foreground",
            )}
          >
            {h.label}
          </span>
          {update.targetDate && (
            <>
              <MetaDot />
              <span className="text-muted-foreground">{fmtDate(update.targetDate)}</span>
            </>
          )}
        </>
      )}
    </>
  );
  const cls =
    "inline-flex h-6 shrink-0 items-center gap-1.5 rounded-full bg-muted px-2 text-caption tabular-nums";
  return onClick ? (
    <button
      type="button"
      onClick={onClick}
      aria-label={`Project health: ${h.label}${update.targetDate ? `, target ${fmtDate(update.targetDate)}` : ""}. Open updates`}
      className={cn(
        cls,
        "outline-none transition-colors duration-120 hover:bg-accent focus-visible:ring-1 focus-visible:ring-foreground/15",
      )}
    >
      {content}
    </button>
  ) : (
    <span className={cls}>{content}</span>
  );
}

export function ProjectHeader({
  meta,
  title,
  onOpenUpdates,
  onSettings,
  onCopyLink,
  onToggleClosed,
}: {
  meta: ProjectMeta | undefined;
  /** From the directory cache while meta loads (§9: header renders at once). */
  title: string | undefined;
  onOpenUpdates: () => void;
  onSettings: () => void;
  onCopyLink: () => void;
  onToggleClosed: () => void;
}) {
  const name = meta?.title ?? title;
  return (
    <div className="flex flex-col gap-1">
      <div className="flex h-10 items-center gap-3">
        <SquareKanban aria-hidden className="size-4 shrink-0 text-(--color-fg-faint)" />
        {name ? (
          <h1 className="min-w-0 truncate text-heading font-[475] tracking-tight text-foreground">
            {name}
          </h1>
        ) : (
          <Skeleton className="h-5 w-48" />
        )}
        {meta?.closed && (
          <span className="shrink-0 rounded-full bg-muted px-2 text-caption leading-6 text-muted-foreground">
            Closed
          </span>
        )}
        {meta?.latestUpdate && (
          <span className="flex min-w-0">
            <span className="hidden @lg/pane:flex">
              <HealthPill update={meta.latestUpdate} onClick={onOpenUpdates} />
            </span>
            <span className="flex @lg/pane:hidden">
              <HealthPill update={meta.latestUpdate} onClick={onOpenUpdates} compact />
            </span>
          </span>
        )}
        <div className="ml-auto flex shrink-0 items-center gap-1">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-sm" aria-label="Project actions">
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52">
              <DropdownMenuItem onSelect={onSettings}>
                <Settings2 />
                Settings…
                <DropdownMenuShortcut>⌘,</DropdownMenuShortcut>
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={onCopyLink}>
                <Copy />
                Copy link
              </DropdownMenuItem>
              {meta && (
                <DropdownMenuItem asChild>
                  <a href={meta.url} target="_blank" rel="noreferrer">
                    <ExternalLink />
                    Open in GitHub
                  </a>
                </DropdownMenuItem>
              )}
              {meta && (meta.closed ? meta.viewerCanReopen : meta.viewerCanClose) && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onSelect={onToggleClosed}>
                    {meta.closed ? <RotateCcw /> : <XCircle />}
                    {meta.closed ? "Reopen project" : "Close project"}
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
      {meta?.shortDescription && (
        <p className="truncate pl-7 text-ui text-muted-foreground">{meta.shortDescription}</p>
      )}
    </div>
  );
}
