import { CheckCircle2, ChevronRight, CircleDot, Flag, Tag, UserRound } from "lucide-react";
import { type ReactNode, type RefObject, useEffect, useId, useRef } from "react";
import { Avatar } from "@/app/components/ui/avatar";
import { PrStateIcon } from "@/app/features/pulls/components/PrStatePill";
import type { ListGroup, ListGrouping, ListKind } from "@/app/features/repo/listGrouping";
import { cn } from "@/app/lib/cn";
import { useTabScope } from "@/app/lib/tabScope";

type GroupedListProps<T> = {
  groups: ListGroup<T>[];
  groupBy: ListGrouping;
  kind: ListKind;
  collapsedGroups: ReadonlySet<string>;
  onGroupsCollapsed: (keys: string[], collapsed: boolean) => void;
  renderItems: (items: T[], group: ListGroup<T>) => ReactNode;
  /** Replaces the default group icon (e.g. a project status glyph). */
  renderHeaderLead?: (group: ListGroup<T>) => ReactNode;
  /** Extra quiet meta after the count (e.g. an estimate sum). */
  renderHeaderMeta?: (group: ListGroup<T>) => ReactNode;
  /** A trailing action beside (not inside) the toggle button, e.g. add an item. */
  renderHeaderAction?: (group: ListGroup<T>) => ReactNode;
};

export function GroupedList<T>({
  groups,
  groupBy,
  kind,
  collapsedGroups,
  onGroupsCollapsed,
  renderItems,
  renderHeaderLead,
  renderHeaderMeta,
  renderHeaderAction,
}: GroupedListProps<T>) {
  const id = useId();
  const root = useRef<HTMLDivElement>(null);

  useGroupToggleKeys(root, groupBy !== "none", groups, collapsedGroups, onGroupsCollapsed);

  if (groupBy === "none") {
    return (
      <div className="flex flex-col gap-1">
        {groups.map((group) => renderItems(group.items, group))}
      </div>
    );
  }

  return (
    <div ref={root} className="flex flex-col gap-4">
      {groups.map((group) => {
        const expanded = !collapsedGroups.has(group.key);
        const contentId = `${id}-${encodeURIComponent(group.key)}`;
        return (
          <section
            key={group.key}
            data-list-group={group.key}
            aria-labelledby={`${contentId}-heading`}
          >
            <GroupHeader
              id={`${contentId}-heading`}
              contentId={contentId}
              label={group.label}
              count={group.items.length}
              expanded={expanded}
              lead={
                renderHeaderLead ? (
                  renderHeaderLead(group)
                ) : (
                  <GroupIcon group={group} groupBy={groupBy} kind={kind} />
                )
              }
              meta={renderHeaderMeta?.(group)}
              action={renderHeaderAction?.(group)}
              onToggle={(all) =>
                onGroupsCollapsed(all ? groups.map((item) => item.key) : [group.key], expanded)
              }
              onSet={(collapsed) => onGroupsCollapsed([group.key], collapsed)}
            />
            <div id={contentId} hidden={!expanded}>
              {expanded && (
                <div className="flex flex-col gap-1 pt-1">{renderItems(group.items, group)}</div>
              )}
            </div>
          </section>
        );
      })}
    </div>
  );
}

function GroupIcon<T>({
  group,
  groupBy,
  kind,
}: {
  group: ListGroup<T>;
  groupBy: ListGrouping;
  kind: ListKind;
}) {
  if (group.status) {
    if (kind === "pulls") return <PrStateIcon state={group.status} />;
    const Icon = group.status === "open" ? CircleDot : CheckCircle2;
    return (
      <Icon
        aria-hidden
        className={cn(
          "size-4 shrink-0",
          group.status === "open" ? "text-(--color-success)" : "text-muted-foreground",
        )}
      />
    );
  }
  if ((groupBy === "assignee" || groupBy === "author") && !group.missing) {
    return <Avatar login={group.label} avatarUrl={group.avatarUrl} size="xs" />;
  }
  if (groupBy === "label" && !group.missing) {
    return (
      <span
        aria-hidden
        className="mx-0.5 size-3 shrink-0 rounded-full"
        style={{
          backgroundColor: /^[0-9a-f]{6}$/i.test(group.color ?? "")
            ? `#${group.color}`
            : "var(--color-fg-muted)",
        }}
      />
    );
  }
  const Icon = groupBy === "label" ? Tag : groupBy === "milestone" ? Flag : UserRound;
  return <Icon aria-hidden className="size-4 shrink-0 text-muted-foreground" />;
}

/**
 * `t` toggles the hovered or focused group, `Alt+T` every group. Shared by
 * GroupedList and virtualized lists that render GroupHeader themselves.
 */
export function useGroupToggleKeys(
  root: RefObject<HTMLElement | null>,
  enabled: boolean,
  groups: readonly { key: string }[],
  collapsedGroups: ReadonlySet<string>,
  onGroupsCollapsed: (keys: string[], collapsed: boolean) => void,
) {
  const { isFocused } = useTabScope();
  useEffect(() => {
    if (!enabled) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        !isFocused() ||
        event.defaultPrevented ||
        event.repeat ||
        event.metaKey ||
        event.ctrlKey ||
        (event.key.toLowerCase() !== "t" && !(event.altKey && event.code === "KeyT"))
      )
        return;
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        (target.isContentEditable ||
          target.closest(
            "input, textarea, select, [role='textbox'], [role='menu'], [role='dialog']",
          ))
      )
        return;
      const focused = document.activeElement;
      const focusedGroup =
        focused instanceof HTMLElement && root.current?.contains(focused)
          ? focused.closest<HTMLElement>("[data-list-group]")?.dataset.listGroup
          : undefined;
      const hoveredGroup =
        root.current?.querySelector<HTMLElement>("[data-list-group]:hover")?.dataset.listGroup;
      const key = hoveredGroup ?? focusedGroup;
      if (!key || !groups.some((group) => group.key === key)) return;
      event.preventDefault();
      // Keep focus available to keyboard navigation if its row is about to disappear.
      if (
        !collapsedGroups.has(key) &&
        (event.altKey || focusedGroup === key) &&
        focused instanceof HTMLElement &&
        root.current?.contains(focused)
      ) {
        focused.closest("[data-list-group]")?.querySelector<HTMLButtonElement>("button")?.focus();
      }
      onGroupsCollapsed(
        event.altKey ? groups.map((group) => group.key) : [key],
        !collapsedGroups.has(key),
      );
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [enabled, groups, collapsedGroups, onGroupsCollapsed, isFocused, root]);
}

/** The sticky, collapsible group header (DESIGN.md › Group headers). */
export function GroupHeader({
  id,
  contentId,
  label,
  count,
  expanded,
  lead,
  meta,
  action,
  onToggle,
  onSet,
}: {
  id: string;
  contentId: string;
  label: string;
  count: number;
  expanded: boolean;
  lead: ReactNode;
  meta?: ReactNode;
  action?: ReactNode;
  /** Click: toggle this group, or all with Alt. */
  onToggle: (all: boolean) => void;
  /** Arrow keys: collapse (←) or expand (→). */
  onSet: (collapsed: boolean) => void;
}) {
  return (
    <h2 id={id} className="group/header sticky top-0 z-30 flex items-center bg-background">
      <button
        type="button"
        aria-expanded={expanded}
        aria-controls={contentId}
        aria-keyshortcuts="T Alt+T ArrowLeft ArrowRight"
        data-keyboard-list-item
        title="Toggle group · T · Alt-click to toggle all groups"
        className={cn(
          "flex min-h-10 w-full items-center gap-2 rounded-md bg-muted/60 px-3 text-left",
          "text-ui font-medium text-foreground outline-none transition-colors",
          "hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring",
          action && "pr-11",
        )}
        onClick={(event) => {
          // A double-click should toggle once, just like a click on the chevron.
          if (event.detail > 1) return;
          onToggle(event.altKey);
        }}
        onKeyDown={(event) => {
          if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
          if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
          event.preventDefault();
          onSet(event.key === "ArrowLeft");
        }}
      >
        <ChevronRight
          aria-hidden
          className={cn(
            "size-3.5 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none",
            expanded && "rotate-90",
          )}
        />
        <span aria-hidden className="flex shrink-0">
          {lead}
        </span>
        <span className="truncate">{label}</span>
        <span className="text-caption font-normal tabular-nums text-muted-foreground">{count}</span>
        {meta}
      </button>
      {action && (
        // Sibling of the toggle (a button can't hold a button); space is always reserved.
        <span className="absolute right-1.5 flex items-center opacity-0 transition-opacity duration-120 group-hover/header:opacity-100 focus-within:opacity-100 [@media(hover:none)]:opacity-100">
          {action}
        </span>
      )}
    </h2>
  );
}
