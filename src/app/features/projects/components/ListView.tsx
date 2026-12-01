/**
 * The List layout (docs/design/projects.md §5.1, §11). Virtualized always (one
 * code path), with the active group header kept mounted and sticky, roving
 * focus (one tab stop), and FLIP done by hand on mounted rows from virtual
 * offsets (no layout reads in a loop, transform only).
 */

import {
  DndContext,
  type DragEndEvent,
  type DragMoveEvent,
  DragOverlay,
  PointerSensor,
  pointerWithin,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import { defaultRangeExtractor, type Range, useVirtualizer } from "@tanstack/react-virtual";
import { Plus } from "lucide-react";
import {
  Fragment,
  type ReactNode,
  type RefObject,
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Button } from "@/app/components/ui/button";
import { Container } from "@/app/components/ui/Container";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/app/components/ui/tooltip";
import { GroupHeader, useGroupToggleKeys } from "@/app/features/repo/components/GroupedList";
import { cn } from "@/app/lib/cn";
import { DURATION, EASE_CSS } from "@/app/lib/motion";
import type { Item } from "../data/types";
import type { ItemGroup } from "../model/grouping";
import { GroupLead } from "./GroupLead";
import { MetaDot } from "./glyphs";
import { ItemRow, type RowConfig } from "./ItemRow";

export type ListEntry =
  | { type: "header"; key: string; group: ItemGroup; first: boolean }
  | { type: "composer"; key: string; group: ItemGroup }
  | { type: "item"; key: string; item: Item; group: ItemGroup };

const ROW = 44;
const HEADER = 44;
const HEADER_GAP = 12;

export function flattenGroups(
  groups: ItemGroup[],
  grouped: boolean,
  collapsed: ReadonlySet<string>,
  showEmpty: boolean,
  composerGroup: string | null,
): ListEntry[] {
  const out: ListEntry[] = [];
  let first = true;
  for (const g of groups) {
    if (grouped && !g.items.length && !showEmpty && composerGroup !== g.key) continue;
    if (grouped) {
      out.push({ type: "header", key: `h:${g.key}`, group: g, first });
      first = false;
    }
    if (grouped && collapsed.has(g.key)) continue;
    if (composerGroup === g.key) out.push({ type: "composer", key: `c:${g.key}`, group: g });
    for (const item of g.items) out.push({ type: "item", key: item.id, item, group: g });
  }
  return out;
}

/** Motion state shared with the page: own actions arm it before data changes. */
export interface ListMotion {
  armedUntil: number;
  /** Rows the user acted on: they move at the 200ms "move" duration. */
  primary: Set<string>;
  /** Where a row should FLIP from instead of its last slot (e.g. the drag overlay), in content px. */
  fromOverride: Map<string, number>;
}
export const newListMotion = (): ListMotion => ({
  armedUntil: 0,
  primary: new Set(),
  fromOverride: new Map(),
});
export function armMotion(m: ListMotion, primary: Iterable<string> = [], ms = 1500) {
  m.armedUntil = performance.now() + ms;
  for (const id of primary) m.primary.add(id);
}

export interface ListApi {
  scrollToKey: (key: string) => void;
}

export interface ListViewProps {
  groups: ItemGroup[];
  grouped: boolean;
  collapsed: ReadonlySet<string>;
  onCollapse: (keys: string[], collapsed: boolean) => void;
  showEmpty: boolean;
  config: RowConfig;
  scrollRef: RefObject<HTMLDivElement | null>;
  /** Item holding the list's tab stop. */
  focusedId: string | null;
  onFocusItem: (id: string) => void;
  panelItemId: string | null;
  departing: ReadonlyMap<string, string>;
  pendingIds: ReadonlySet<string>;
  composerGroup: string | null;
  renderComposer: (group: ItemGroup) => ReactNode;
  onAddInGroup?: (group: ItemGroup) => void;
  sumLabel: (group: ItemGroup) => string | null;
  /** Armed by own actions: the next data change animates (§11). */
  motionRef: RefObject<ListMotion>;
  /** Imperative handle for j/k into rows that aren't mounted. */
  apiRef?: RefObject<ListApi | null>;
  reduced: boolean;
  empty: ReactNode;
  /** Manual order only: drop an item into a group after another (null = top). */
  onDropItem?: (item: Item, group: ItemGroup, afterId: string | null) => void;
}

export function ListView(props: ListViewProps) {
  const {
    groups,
    grouped,
    collapsed,
    onCollapse,
    showEmpty,
    config,
    scrollRef,
    focusedId,
    panelItemId,
    departing,
    pendingIds,
    composerGroup,
    renderComposer,
    sumLabel,
    motionRef,
    reduced,
  } = props;
  const entries = useMemo(
    () => flattenGroups(groups, grouped, collapsed, showEmpty, composerGroup),
    [groups, grouped, collapsed, showEmpty, composerGroup],
  );
  const indexById = useMemo(() => new Map(entries.map((e, i) => [e.key, i])), [entries]);
  const headerIndexes = useMemo(
    () => entries.flatMap((e, i) => (e.type === "header" ? [i] : [])),
    [entries],
  );
  const activeHeader = useRef(0);
  const focusedIndex = focusedId ? (indexById.get(focusedId) ?? -1) : -1;
  const root = useRef<HTMLDivElement>(null);

  const [dragging, setDragging] = useState<{ item: Item; width: number } | null>(null);
  const dragIndex = dragging ? (indexById.get(dragging.item.id) ?? -1) : -1;
  const estimateSize = useCallback(
    (i: number) => {
      const e = entries[i]!;
      return e.type === "header" ? HEADER + (e.first ? 0 : HEADER_GAP) : ROW;
    },
    [entries],
  );
  const getItemKey = useCallback((i: number) => entries[i]!.key, [entries]);
  const virtualizer = useVirtualizer({
    count: entries.length,
    getScrollElement: () => scrollRef.current,
    // Stable callbacks: new identities make the virtualizer re-measure all n entries per render.
    estimateSize,
    getItemKey,
    overscan: 8,
    paddingStart: 0,
    rangeExtractor: useCallback(
      (range: Range) => {
        // The sticky header of the group at the top, and the focused row, stay mounted.
        const active =
          [...headerIndexes].reverse().find((i) => i <= range.startIndex) ?? headerIndexes[0];
        activeHeader.current = active ?? -1;
        const set = new Set(defaultRangeExtractor(range));
        if (active != null) set.add(active);
        if (focusedIndex >= 0) set.add(focusedIndex);
        // A dragged row that scrolls away must stay mounted or the drag cancels.
        if (dragIndex >= 0) set.add(dragIndex);
        return [...set].sort((a, b) => a - b);
      },
      [headerIndexes, focusedIndex, dragIndex],
    ),
  });

  useGroupToggleKeys(root, grouped, groups, collapsed, onCollapse);

  // ─── Motion (§11): armed FLIP, enter, and scroll anchoring ───────────────
  // Positions come from virtual offsets and the virtualizer's scroll offset,
  // never from layout reads, so this costs nothing on scroll frames.
  const virtualItems = virtualizer.getVirtualItems();
  const prevRef = useRef<{
    entries: ListEntry[];
    starts: Map<string, number>;
    offset: number;
    anchor: { key: string; pos: number } | null;
  } | null>(null);
  useLayoutEffect(() => {
    const offset = virtualizer.scrollOffset ?? 0;
    const starts = new Map(virtualItems.map((v) => [String(v.key), v.start]));
    const prev = prevRef.current;
    const m = motionRef.current;
    // Opening the composer is your own action: never anchor it away (it would
    // slide under the sticky header); bring it into view below the header.
    const composerAt = entries.findIndex((e) => e.type === "composer");
    const composerOpened =
      !!prev &&
      composerAt >= 0 &&
      !prev.entries.some((e) => e.type === "composer" && e.key === entries[composerAt]!.key);
    if (composerOpened) {
      const start = virtualizer.measurementsCache[composerAt]?.start;
      const height = virtualizer.scrollElement?.clientHeight ?? 0;
      const header = grouped ? 48 : 0;
      if (start != null && (start < offset + header || start + 44 > offset + height))
        virtualizer.scrollToOffset(Math.max(0, start - header));
    }
    if (prev && prev.entries !== entries && m && !composerOpened) {
      const armed = performance.now() < m.armedUntil;
      if (armed && !reduced && root.current) {
        const before = new Set(prev.entries.map((e) => e.key));
        for (const v of virtualItems) {
          const key = String(v.key);
          const node = root.current.querySelector<HTMLElement>(`[data-entry="${CSS.escape(key)}"]`);
          if (!node) continue;
          const from = m.fromOverride.get(key) ?? prev.starts.get(key);
          if (from == null) {
            // A row that just arrived (create, undo, restore) enters: opacity + 4px.
            if (!before.has(key) && entries[v.index]?.type === "item")
              node.animate(
                [
                  { opacity: 0, translate: "0 -4px" },
                  { opacity: 1, translate: "0 0" },
                ],
                { duration: DURATION.base, easing: EASE_CSS },
              );
            continue;
          }
          const delta = from - prev.offset - (v.start - offset);
          if (!delta) continue;
          // Start from where it is on screen now, even mid-animation (interruptible).
          const running = node.getAnimations();
          const current = running.length ? getComputedStyle(node).translate : "none";
          const carried =
            current && current !== "none"
              ? Number.parseFloat(current.split(" ")[1] ?? "0") || 0
              : 0;
          for (const a of running) a.cancel();
          node.animate([{ translate: `0 ${delta + carried}px` }, { translate: "0 0" }], {
            duration: m.primary.has(key) ? DURATION.move : DURATION.base,
            easing: EASE_CSS,
          });
        }
        m.fromOverride.clear();
        m.primary.clear();
      } else if (!armed && prev.anchor) {
        // Background changes (streaming, refresh) never push the view: keep the
        // first visible row where it was.
        const i = indexById.get(prev.anchor.key);
        const start = i != null ? virtualizer.measurementsCache[i]?.start : undefined;
        if (start != null && start - offset !== prev.anchor.pos)
          virtualizer.scrollToOffset(start - prev.anchor.pos);
      }
    }
    const first = virtualItems.find((v) => v.start >= offset && entries[v.index]?.type === "item");
    prevRef.current = {
      entries,
      starts,
      offset,
      anchor: first ? { key: String(first.key), pos: first.start - offset } : null,
    };
  });

  // j/k into rows that aren't mounted: scroll by index (headers have their own sizes).
  if (props.apiRef)
    props.apiRef.current = {
      scrollToKey: (key) => {
        const i = indexById.get(key);
        if (i != null) virtualizer.scrollToIndex(i, { align: "auto" });
      },
    };

  // ─── Drag (§5.1): rows stay put; a 2px brand line marks where it lands ────
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 5 } }),
  );
  const [indicator, setIndicator] = useState<{ key: string; after: boolean } | null>(null);
  const onDragMove = (e: DragMoveEvent) => {
    const over = e.over;
    if (!over) return setIndicator(null);
    const key = String(over.id);
    if (key.startsWith("h:")) return setIndicator({ key, after: true });
    const ev = e.activatorEvent as PointerEvent | TouchEvent;
    const startY = "touches" in ev ? (ev.touches[0]?.clientY ?? 0) : (ev.clientY ?? 0);
    const pointerY = startY + e.delta.y;
    setIndicator({ key, after: pointerY > over.rect.top + over.rect.height / 2 });
  };
  // No move (Esc, dropped outside, dropped on itself): the row glides back
  // from where the overlay was let go instead of snapping.
  const returnFrom = (id: string, overlayTop: number | undefined) => {
    if (reduced || overlayTop == null) return;
    requestAnimationFrame(() => {
      const node = root.current?.querySelector<HTMLElement>(`[data-entry="${CSS.escape(id)}"]`);
      if (!node) return;
      const dy = overlayTop - node.getBoundingClientRect().top;
      if (Math.abs(dy) < 1) return;
      node.animate([{ translate: `0 ${dy}px` }, { translate: "0 0" }], {
        duration: DURATION.move,
        easing: EASE_CSS,
      });
    });
  };
  const onDragEnd = (e: DragEndEvent) => {
    const item = dragging?.item;
    const ind = indicator;
    const overlayTop = e.active.rect.current.translated?.top;
    setDragging(null);
    setIndicator(null);
    document.body.style.cursor = "";
    if (!item) return;
    const back = () => returnFrom(item.id, overlayTop);
    if (!ind || !props.onDropItem || !e.over) return back();
    const at = entries.findIndex((x) => x.key === ind.key);
    const target = entries[at];
    if (!target || target.type === "composer") return back();
    const group = target.group;
    // The item displayed just above the drop point (any group), skipping the dragged one.
    const above = (from: number) => {
      for (let i = from; i >= 0; i--) {
        const x = entries[i]!;
        if (x.type === "item" && x.item.id !== item.id) return x.item.id;
      }
      return null;
    };
    const afterId = target.type === "header" || ind.after ? above(at) : above(at - 1);
    if (target.type === "item" && target.item.id === item.id) return back();
    // The row will FLIP from where the overlay was released (content px).
    const content = root.current?.querySelector<HTMLElement>("[data-list-content]");
    if (overlayTop != null && content && motionRef.current)
      motionRef.current.fromOverride.set(item.id, overlayTop - content.getBoundingClientRect().top);
    props.onDropItem(item, group, afterId);
  };

  if (!entries.length) return <>{props.empty}</>;

  const total = virtualizer.getTotalSize();
  const firstItemKey = entries.find((e) => e.type === "item")?.key;
  const active = activeHeader.current;
  return (
    <div ref={root} className="@container/canvas">
      <DndContext
        sensors={props.onDropItem ? sensors : []}
        collisionDetection={pointerWithin}
        onDragStart={(e) => {
          const entry = entries.find((x) => x.key === String(e.active.id));
          if (entry?.type === "item")
            setDragging({
              item: entry.item,
              width:
                document
                  .querySelector(`[data-item-row="${CSS.escape(entry.item.id)}"]`)
                  ?.getBoundingClientRect().width ?? 600,
            });
          document.body.style.cursor = "grabbing";
        }}
        onDragMove={onDragMove}
        onDragEnd={onDragEnd}
        onDragCancel={(e) => {
          const id = dragging?.item.id;
          setDragging(null);
          setIndicator(null);
          document.body.style.cursor = "";
          if (id) returnFrom(id, e.active.rect.current.translated?.top);
        }}
        autoScroll={{ threshold: { x: 0, y: 0.08 }, acceleration: 4 }}
      >
        <Container className="pt-2 pb-24">
          <div data-list-content className="relative" style={{ height: total }}>
            {virtualItems.map((v) => {
              const entry = entries[v.index]!;
              const isSticky = entry.type === "header" && v.index === active;
              return (
                <div
                  key={v.key}
                  data-entry={entry.key}
                  data-index={v.index}
                  className={cn(isSticky ? "sticky top-0 z-30" : "absolute inset-x-0 top-0")}
                  style={
                    isSticky ? undefined : { transform: `translateY(${v.start}px)`, height: v.size }
                  }
                >
                  {isSticky && <div aria-hidden className="absolute" style={{ top: v.start }} />}
                  {renderEntry(
                    entry,
                    entry.type === "item" &&
                      (entry.item.id === focusedId || (!focusedId && entry.key === firstItemKey)),
                  )}
                </div>
              );
            })}
          </div>
        </Container>
        {/* No drop animation: the insertion line is the slot, and the row FLIPs from the overlay. */}
        <DragOverlay dropAnimation={null}>
          {dragging ? (
            <div
              style={{ width: dragging.width }}
              className={cn(
                "rounded-lg bg-popover shadow-lg ring-1 ring-foreground/10",
                // Pickup: 1 → 1.02 over 120ms (tw-animate-css, no custom keyframes).
                !reduced && "scale-[1.02] animate-in zoom-in-[0.98] duration-120",
              )}
            >
              <ItemRow item={dragging.item} config={config} focused={false} current={false} />
            </div>
          ) : null}
        </DragOverlay>
      </DndContext>
    </div>
  );

  // A render function, not a component: rows must keep their identity across renders.
  function renderEntry(entry: ListEntry, focused: boolean) {
    const p = props;
    if (entry.type === "header") {
      const g = entry.group;
      const sum = sumLabel(g);
      return (
        <DropTarget
          id={entry.key}
          className={cn("relative", !entry.first && "pt-3")}
          disabled={!p.onDropItem}
        >
          {indicator?.key === entry.key && <InsertLine where="bottom" />}
          <GroupHeader
            id={`group-${g.key}`}
            contentId={`group-${g.key}-items`}
            label={g.label}
            count={g.items.length}
            expanded={!collapsed.has(g.key)}
            lead={<GroupLead group={g} />}
            meta={
              <>
                {sum && (
                  <>
                    <MetaDot />
                    <span className="text-caption font-normal tabular-nums text-muted-foreground">
                      {sum}
                    </span>
                  </>
                )}
                {g.lead.kind === "iteration" && g.lead.range && (
                  <>
                    <MetaDot />
                    <span className="text-caption font-normal text-muted-foreground">
                      {g.lead.range}
                    </span>
                  </>
                )}
              </>
            }
            action={
              p.onAddInGroup && g.value ? (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      aria-label={`New item in ${g.label}`}
                      onClick={() => p.onAddInGroup?.(g)}
                    >
                      <Plus />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>New item in {g.label}</TooltipContent>
                </Tooltip>
              ) : undefined
            }
            onToggle={(all) =>
              onCollapse(all ? groups.map((x) => x.key) : [g.key], !collapsed.has(g.key))
            }
            onSet={(c) => onCollapse([g.key], c)}
          />
        </DropTarget>
      );
    }
    if (entry.type === "composer") return <Fragment>{renderComposer(entry.group)}</Fragment>;
    const item = entry.item;
    return (
      <DragRow
        id={item.id}
        disabled={!p.onDropItem || item.content.type === "Redacted"}
        dimmed={dragging?.item.id === item.id}
        line={indicator?.key === item.id ? (indicator.after ? "bottom" : "top") : null}
      >
        <ItemRow
          item={item}
          config={config}
          focused={focused}
          current={item.id === panelItemId}
          departing={departing.get(item.id)}
          pending={pendingIds.has(item.id)}
        />
      </DragRow>
    );
  }
}

/** The insertion line (the docking-insert idiom: 2px brand). */
function InsertLine({ where }: { where: "top" | "bottom" }) {
  return (
    <span
      aria-hidden
      className={cn(
        "pointer-events-none absolute inset-x-2 z-30 h-0.5 rounded-full bg-primary",
        where === "top" ? "-top-[3px]" : "-bottom-[1px]",
      )}
    />
  );
}

function DropTarget({
  id,
  className,
  disabled,
  children,
}: {
  id: string;
  className?: string;
  disabled: boolean;
  children: ReactNode;
}) {
  const { setNodeRef } = useDroppable({ id, disabled });
  return (
    <div ref={setNodeRef} className={className}>
      {children}
    </div>
  );
}

/** A row that drags (pointer/touch) and accepts drops; the origin dims to a slot. */
function DragRow({
  id,
  disabled,
  dimmed,
  line,
  children,
}: {
  id: string;
  disabled: boolean;
  dimmed: boolean;
  line: "top" | "bottom" | null;
  children: ReactNode;
}) {
  const drag = useDraggable({ id, disabled });
  const drop = useDroppable({ id, disabled });
  return (
    <div
      ref={(el) => {
        drag.setNodeRef(el);
        drop.setNodeRef(el);
      }}
      {...drag.listeners}
      {...drag.attributes}
      tabIndex={-1}
      className={cn(
        "relative pb-1 outline-none",
        // The origin becomes a slot of the same height while the overlay travels.
        dimmed &&
          "[&>*]:invisible before:absolute before:inset-x-0 before:top-0 before:bottom-1 before:rounded-lg before:bg-foreground/[0.04]",
      )}
    >
      {line && <InsertLine where={line} />}
      {children}
    </div>
  );
}

/** Move the list's focus by one item and bring it into view. */
export function useListFocus(
  entries: ListEntry[],
  focusedId: string | null,
  setFocused: (id: string) => void,
  scrollToIndex: (index: number) => void,
) {
  return useCallback(
    (direction: 1 | -1) => {
      const items = entries.flatMap((e, i) => (e.type === "item" ? [{ id: e.item.id, i }] : []));
      if (!items.length) return;
      const at = items.findIndex((x) => x.id === focusedId);
      const next =
        items[
          at < 0
            ? direction === 1
              ? 0
              : items.length - 1
            : Math.min(items.length - 1, Math.max(0, at + direction))
        ]!;
      setFocused(next.id);
      scrollToIndex(next.i);
    },
    [entries, focusedId, setFocused, scrollToIndex],
  );
}
