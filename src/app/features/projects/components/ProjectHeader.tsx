/**
 * Project identity in the page's one header row (docs/design/projects.md §3):
 * the health pill and the ⋯ menu. The name itself lives in the island's
 * breadcrumb, so the page doesn't repeat it.
 */
import {
  Archive,
  CircleDot,
  Copy,
  ExternalLink,
  MoreHorizontal,
  RotateCcw,
  Settings2,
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
import { Tooltip, TooltipContent, TooltipTrigger } from "@/app/components/ui/tooltip";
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
  className,
}: {
  update: StatusUpdate;
  onClick?: () => void;
  className?: string;
}) {
  if (!update.status) return null;
  const h = HEALTH[update.status];
  const content = (
    <>
      <span aria-hidden className="size-1.5 rounded-full" style={{ backgroundColor: h.tone }} />
      <span className={cn(update.status === "INACTIVE" && "text-muted-foreground")}>{h.label}</span>
      {update.targetDate && !onClick && (
        <>
          <MetaDot />
          <span className="text-muted-foreground">{fmtDate(update.targetDate)}</span>
        </>
      )}
    </>
  );
  const cls =
    "inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md text-ui tabular-nums text-foreground";
  if (!onClick) return <span className={cn(cls, className)}>{content}</span>;
  const target = update.targetDate ? `, target ${fmtDate(update.targetDate)}` : "";
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          onClick={onClick}
          aria-label={`Project health: ${h.label}${target}. Open updates`}
          className={cn(
            cls,
            "px-2 outline-none transition-colors duration-120 hover:bg-muted focus-visible:ring-1 focus-visible:ring-ring",
            className,
          )}
        >
          {content}
        </button>
      </TooltipTrigger>
      <TooltipContent>Latest status update{target}</TooltipContent>
    </Tooltip>
  );
}

export function ProjectMenu({
  meta,
  archived,
  archivedCount,
  onArchived,
  onSettings,
  onCopyLink,
  onToggleClosed,
}: {
  meta: ProjectMeta;
  archived: boolean;
  archivedCount: number | undefined;
  onArchived: (archived: boolean) => void;
  onSettings: () => void;
  onCopyLink: () => void;
  onToggleClosed: () => void;
}) {
  return (
    <DropdownMenu>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon-sm" aria-label="Project actions">
              <MoreHorizontal />
            </Button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent>Project actions</TooltipContent>
      </Tooltip>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuItem onSelect={() => onArchived(!archived)}>
          {archived ? <CircleDot /> : <Archive />}
          {archived ? "Show active items" : "Show archived items"}
          {!archived && archivedCount != null && (
            <DropdownMenuShortcut className="font-mono tabular-nums">
              {archivedCount}
            </DropdownMenuShortcut>
          )}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={onSettings}>
          <Settings2 />
          Project settings
          <DropdownMenuShortcut>⌘,</DropdownMenuShortcut>
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={onCopyLink}>
          <Copy />
          Copy link
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <a href={meta.url} target="_blank" rel="noreferrer">
            <ExternalLink />
            Open in GitHub
          </a>
        </DropdownMenuItem>
        {(meta.closed ? meta.viewerCanReopen : meta.viewerCanClose) && (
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
  );
}
