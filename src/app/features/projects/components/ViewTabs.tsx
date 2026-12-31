/**
 * View tabs (docs/design/projects.md §3): Overview, then the project's saved
 * views via the shared SubTabs. Rename is inline; the menu writes through
 * createProjectV2View / updateProjectV2View / deleteProjectV2View.
 */
import { Link } from "@tanstack/react-router";
import {
  Copy,
  GanttChart,
  LayoutDashboard,
  Link2,
  List,
  MoreHorizontal,
  Pencil,
  Plus,
  SquareKanban,
  Trash2,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/app/components/ui/button";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from "@/app/components/ui/context-menu";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/app/components/ui/dropdown-menu";
import { Input } from "@/app/components/ui/input";
import { SubTabs } from "@/app/components/ui/SubTabs";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/app/components/ui/tooltip";
import { cn } from "@/app/lib/cn";
import type { Layout, View } from "../data/types";

export const LAYOUT_ICON: Record<Layout, typeof List> = {
  TABLE_LAYOUT: List,
  BOARD_LAYOUT: SquareKanban,
  ROADMAP_LAYOUT: GanttChart,
};
export const LAYOUT_LABEL: Record<Layout, string> = {
  TABLE_LAYOUT: "List",
  BOARD_LAYOUT: "Board",
  ROADMAP_LAYOUT: "Roadmap",
};
const LAYOUTS: Layout[] = ["TABLE_LAYOUT", "BOARD_LAYOUT", "ROADMAP_LAYOUT"];

/** The view being named after it was made: opening it can mount these tabs afresh. */
let newViewId: string | null = null;

export function ViewTabs({
  views,
  activeKey,
  dirtyViewId,
  canEdit,
  search,
  onCreate,
  onRename,
  onDuplicate,
  onLayout,
  onDelete,
  onCopyLink,
  className,
}: {
  className?: string;
  views: View[];
  /** "overview" or a view number. */
  activeKey: string;
  dirtyViewId: string | null;
  canEdit: boolean;
  search: (key: string) => Record<string, unknown>;
  onCreate: (layout: Layout) => Promise<View | undefined>;
  onRename: (view: View, name: string) => void;
  onDuplicate: (view: View) => void;
  onLayout: (view: View, layout: Layout) => void;
  onDelete: (view: View) => void;
  onCopyLink: (view: View) => void;
}) {
  const [renaming, setRenaming] = useState(newViewId);
  // The menu holds focus until it has closed, so the name field waits for that.
  const renameAfterMenu = useRef<string | null>(null);
  const onMenuClosed = (e: Event) => {
    if (!renameAfterMenu.current) return;
    e.preventDefault();
    setRenaming(renameAfterMenu.current);
    renameAfterMenu.current = null;
  };

  const viewMenu = (v: View, kind: "context" | "dropdown") => {
    const Item = kind === "context" ? ContextMenuItem : DropdownMenuItem;
    const Sep = kind === "context" ? ContextMenuSeparator : DropdownMenuSeparator;
    const Sub = kind === "context" ? ContextMenuSub : DropdownMenuSub;
    const SubTrigger = kind === "context" ? ContextMenuSubTrigger : DropdownMenuSubTrigger;
    const SubContent = kind === "context" ? ContextMenuSubContent : DropdownMenuSubContent;
    return (
      <>
        {canEdit && (
          <>
            <Item
              onSelect={() => {
                renameAfterMenu.current = v.id;
              }}
            >
              <Pencil />
              Rename
            </Item>
            <Item onSelect={() => onDuplicate(v)}>
              <Copy />
              Duplicate
            </Item>
            <Sub>
              <SubTrigger>
                {(() => {
                  const I = LAYOUT_ICON[v.layout];
                  return <I />;
                })()}
                Layout
              </SubTrigger>
              <SubContent>
                {LAYOUTS.map((l) => {
                  const I = LAYOUT_ICON[l];
                  return (
                    <Item key={l} disabled={l === v.layout} onSelect={() => onLayout(v, l)}>
                      <I />
                      {LAYOUT_LABEL[l]}
                    </Item>
                  );
                })}
              </SubContent>
            </Sub>
          </>
        )}
        <Item onSelect={() => onCopyLink(v)}>
          <Link2 />
          Copy link
        </Item>
        {canEdit && views.length > 1 && (
          <>
            <Sep />
            <Item variant="destructive" onSelect={() => onDelete(v)}>
              <Trash2 />
              Delete view
            </Item>
          </>
        )}
      </>
    );
  };

  return (
    <SubTabs
      label="Project views"
      className={cn("py-0", className)}
      iconClassName="@max-sm/pane:hidden"
      tabs={[
        {
          key: "overview",
          label: "Overview",
          icon: LayoutDashboard,
          active: activeKey === "overview",
          link: (children, className) => (
            <Link
              to="."
              search={search("overview") as never}
              className={className}
              aria-current={activeKey === "overview" ? "page" : undefined}
              aria-keyshortcuts="G 0"
            >
              {children}
            </Link>
          ),
        },
        ...views.map((v) => {
          const key = String(v.number);
          const active = activeKey === key;
          return {
            key: v.id,
            label:
              renaming === v.id ? (
                <RenameInput
                  initial={v.name}
                  onDone={(name) => {
                    newViewId = null;
                    setRenaming(null);
                    if (name && name !== v.name) onRename(v, name);
                  }}
                />
              ) : (
                v.name
              ),
            icon: LAYOUT_ICON[v.layout],
            dot: dirtyViewId === v.id,
            active,
            link: (children: React.ReactNode, className: string) => (
              <Link
                to="."
                search={search(key) as never}
                className={className}
                aria-current={active ? "page" : undefined}
              >
                {children}
              </Link>
            ),
            wrap: (tab: React.ReactNode) => (
              <ContextMenu>
                <ContextMenuTrigger asChild>{tab}</ContextMenuTrigger>
                <ContextMenuContent className="w-48" onCloseAutoFocus={onMenuClosed}>
                  {viewMenu(v, "context")}
                </ContextMenuContent>
              </ContextMenu>
            ),
            menu: (
              <DropdownMenu>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <DropdownMenuTrigger asChild>
                      <Button
                        variant="ghost"
                        size="icon-xs"
                        aria-label={`${v.name} view actions`}
                        className="text-muted-foreground"
                      >
                        <MoreHorizontal />
                      </Button>
                    </DropdownMenuTrigger>
                  </TooltipTrigger>
                  <TooltipContent>View actions</TooltipContent>
                </Tooltip>
                <DropdownMenuContent align="start" className="w-48" onCloseAutoFocus={onMenuClosed}>
                  {viewMenu(v, "dropdown")}
                </DropdownMenuContent>
              </DropdownMenu>
            ),
          };
        }),
      ]}
      trailing={
        canEdit ? (
          <DropdownMenu>
            <Tooltip>
              <TooltipTrigger asChild>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon-sm" aria-label="New view">
                    <Plus />
                  </Button>
                </DropdownMenuTrigger>
              </TooltipTrigger>
              <TooltipContent>New view</TooltipContent>
            </Tooltip>
            <DropdownMenuContent align="start" className="w-44">
              {LAYOUTS.map((l) => {
                const I = LAYOUT_ICON[l];
                return (
                  <DropdownMenuItem
                    key={l}
                    onSelect={async () => {
                      const view = await onCreate(l);
                      if (!view) return;
                      newViewId = view.id;
                      setRenaming(view.id);
                    }}
                  >
                    <I />
                    New {LAYOUT_LABEL[l].toLowerCase()} view
                  </DropdownMenuItem>
                );
              })}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : undefined
      }
    />
  );
}

function RenameInput({ initial, onDone }: { initial: string; onDone: (name: string) => void }) {
  const [value, setValue] = useState(initial);
  const ref = useRef<HTMLInputElement>(null);
  const done = useRef(false);
  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);
  const finish = (name: string) => {
    if (done.current) return;
    done.current = true;
    onDone(name.trim());
  };
  return (
    <Input
      ref={ref}
      aria-label="View name"
      value={value}
      onChange={(e) => setValue(e.target.value)}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Enter") {
          e.preventDefault();
          finish(value);
        }
        if (e.key === "Escape") {
          e.preventDefault();
          finish(initial);
        }
      }}
      onBlur={() => finish(value)}
      className="h-6 w-36 px-1.5 text-ui"
    />
  );
}
