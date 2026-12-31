/**
 * The Board layout (docs/design/projects.md §5.2, §11). Lanes on a raised
 * surface, cards with the island-edge hairline, dnd-kit for pointer/touch
 * drags with an overlay, and keyboard moves that FLIP the real card.
 */
import {
  type CollisionDetection,
  closestCorners,
  DndContext,
  type DragEndEvent,
  type DragOverEvent,
  DragOverlay,
  type DragStartEvent,
  type DropAnimation,
  MeasuringStrategy,
  PointerSensor,
  pointerWithin,
  TouchSensor,
  useDroppable,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import { SortableContext, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Link } from "@tanstack/react-router";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronsLeftRight,
  Columns3,
  EyeOff,
  Gauge,
  Lock,
  MoreHorizontal,
  Plus,
} from "lucide-react";
import {
  memo,
  type ReactNode,
  type RefObject,
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { EmptyState } from "@/app/components/PageState";
import { Avatar } from "@/app/components/ui/avatar";
import { Button } from "@/app/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/app/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/app/components/ui/dropdown-menu";
import { Input } from "@/app/components/ui/input";
import { Skeleton } from "@/app/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/app/components/ui/tooltip";
import { LabelPill } from "@/app/features/issues/components/LabelPill";
import { TipButton } from "@/app/features/pulls/components/TipButton";
import type { BarNotice } from "@/app/features/repo/components/BulkActionBar";
import { BulkRowCheckbox, useBulkRow } from "@/app/features/repo/components/BulkSelection";
import { GroupHeader } from "@/app/features/repo/components/GroupedList";
import { useKeybindings } from "@/app/hooks/useKeybindings";
import { cn } from "@/app/lib/cn";
import { DURATION, EASE_CSS } from "@/app/lib/motion";
import type { Item } from "../data/types";
import { groupItems, type ItemGroup } from "../model/grouping";
import { useLaneLimits } from "../model/laneLimits";
import { hasEditor } from "../model/schema";
import type { ProjectViewState } from "../useProjectView";
import { chipContent } from "./fields";
import { GroupLead } from "./GroupLead";
import { ItemId, itemIdentifier, MetaDot, PriorityIcon } from "./glyphs";
import { type EditTarget, itemAccessibleName, ProgressRing, type RowConfig } from "./ItemRow";

const NONE_LANE = "__none";
const SEP = "\u0001";
/** A board cell: the lane, or band × lane with swimlanes. */
const cellKey = (band: ItemGroup | null, lane: string) =>
  band ? `${band.key}${SEP}${lane}` : lane;

export interface BoardViewProps {
  state: ProjectViewState;
  groups: ItemGroup[];
  config: RowConfig;
  canEdit: boolean;
  scrollRef: RefObject<HTMLDivElement | null>;
  focusedId: string | null;
  onFocusItem: (id: string) => void;
  panelItemId: string | null;
  departing: ReadonlyMap<string, string>;
  collapsed: ReadonlySet<string>;
  hidden: ReadonlySet<string>;
  onCollapse: (keys: string[], collapsed: boolean) => void;
  onHide: (keys: string[], hidden: boolean) => void;
  sumLabel: (g: ItemGroup) => string | null;
  reduced: boolean;
  composerGroup: string | null;
  onAddInGroup: (g: ItemGroup) => void;
  renderComposer: (g: ItemGroup) => ReactNode;
  /** Persist a move; throws to revert. afterId undefined = no reorder. */
  onMove: (
    item: Item,
    to: ItemGroup,
    afterId: string | null | undefined,
    band?: ItemGroup | null,
  ) => Promise<void>;
  onEdit: (item: Item, target: EditTarget, anchor: HTMLElement) => void;
  onArchive: (item: Item) => void;
  onNotify: (n: Omit<BarNotice, "id">) => void;
  /** With swimlanes, the composer opens in the first band only. */
  firstBandKey?: string;
  /** More items are still arriving, so an empty lane isn't known to be empty. */
  loading?: boolean;
  /** Phone width: one lane at a time behind a lane picker (§3). */
  phone?: boolean;
}

type Lanes = Record<string, string[]>;

const dropAnimation = (reduced: boolean): DropAnimation | null =>
  reduced ? null : { duration: DURATION.base, easing: EASE_CSS };

export function BoardView(props: BoardViewProps) {
  const { groups, config, canEdit, focusedId, onFocusItem, collapsed, hidden, reduced, state } =
    props;
  const lanesShown = useMemo(
    () =>
      groups.filter(
        (g) =>
          !hidden.has(g.key) &&
          (state.showEmpty || g.items.length || g.key === props.composerGroup),
      ),
    [groups, hidden, state.showEmpty, props.composerGroup],
  );
  const byId = useMemo(
    () => new Map(groups.flatMap((g) => g.items.map((i) => [i.id, i] as const))),
    [groups],
  );

  // Phone: one lane at a time. Until the user picks, the first lane with items.
  const [phoneLaneKey, setPhoneLaneKey] = useState<string | null>(null);
  const [phoneEnter, setPhoneEnter] = useState<"left" | "right" | null>(null);
  const phoneIndex = useMemo(() => {
    if (!props.phone) return -1;
    const picked = lanesShown.findIndex((g) => g.key === phoneLaneKey);
    if (picked >= 0) return picked;
    return Math.max(
      0,
      lanesShown.findIndex((g) => g.items.length > 0),
    );
  }, [props.phone, lanesShown, phoneLaneKey]);
  const lanesRendered = props.phone ? lanesShown.slice(phoneIndex, phoneIndex + 1) : lanesShown;
  const pickLane = useCallback(
    (i: number) => {
      const next = lanesShown[Math.max(0, Math.min(lanesShown.length - 1, i))];
      if (!next || i === phoneIndex) return;
      setPhoneEnter(i > phoneIndex ? "right" : "left");
      setPhoneLaneKey(next.key);
    },
    [lanesShown, phoneIndex],
  );
  const swipe = useRef<{ x: number; y: number } | null>(null);
  const swipeProps = props.phone
    ? {
        onTouchStart: (e: React.TouchEvent) => {
          const t = e.touches[0];
          swipe.current = t ? { x: t.clientX, y: t.clientY } : null;
        },
        onTouchEnd: (e: React.TouchEvent) => {
          const s = swipe.current;
          const t = e.changedTouches[0];
          swipe.current = null;
          if (!s || !t || active) return;
          const dx = t.clientX - s.x;
          if (Math.abs(dx) > 60 && Math.abs(t.clientY - s.y) < 40)
            pickLane(phoneIndex + (dx < 0 ? 1 : -1));
        },
      }
    : {};
  const lanePicker =
    props.phone && lanesShown.length > 1 ? (
      <LanePicker lanes={lanesShown} index={phoneIndex} onPick={pickLane} />
    ) : undefined;
  // Swimlanes (§5.2): bands across all lanes. A cell is band × lane; with no
  // swimlanes there's one band and a cell is just its lane.
  const bands: (ItemGroup | null)[] = useMemo(() => {
    if (state.subGroupBy.kind === "none") return [null];
    const all = groups.flatMap((g) => g.items);
    return groupItems(state.schema, all, state.subGroupBy).filter((b) => b.items.length > 0);
  }, [groups, state.subGroupBy, state.schema]);
  const serverLanes: Lanes = useMemo(() => {
    const out: Lanes = {};
    for (const band of bands) {
      const inBand = band ? new Set(band.items.map((i) => i.id)) : null;
      for (const g of groups)
        out[band ? `${band.key}${SEP}${g.key}` : g.key] = g.items
          .filter((i) => !inBand || inBand.has(i.id))
          .map((i) => i.id);
    }
    return out;
  }, [groups, bands]);
  const cellParts = useCallback(
    (key: string) => {
      const [bandKey, laneKey] = key.includes(SEP) ? key.split(SEP) : [null, key];
      return {
        lane: groups.find((g) => g.key === laneKey) ?? null,
        band: bandKey ? (bands.find((b) => b?.key === bandKey) ?? null) : null,
      };
    },
    [groups, bands],
  );
  // Local lanes while dragging (optimistic cross-lane preview); otherwise the server's.
  const [dragLanes, setDragLanes] = useState<Lanes | null>(null);
  const lanes = dragLanes ?? serverLanes;
  const [active, setActive] = useState<Item | null>(null);
  const activeWidth = useRef(288);
  const announce = useAnnouncer();
  // A move into a lane whose value the item can't take (§5.2): lanes without a field value.
  const laneAccepts = useCallback(
    (key: string, item: Item | null) => {
      if (!item || !canEdit || item.content.type === "Redacted") return false;
      const { lane, band } = cellParts(key);
      const laneOk = !!lane && (!!lane.value || lane.items.some((i) => i.id === item.id));
      const bandOk = !band || !!band.value || band.items.some((i) => i.id === item.id);
      return laneOk && bandOk;
    },
    [cellParts, canEdit],
  );

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 5 } }),
  );
  const collision: CollisionDetection = useCallback((args) => {
    const within = pointerWithin(args);
    return within.length ? within : closestCorners(args);
  }, []);

  const laneOf = (id: string, from: Lanes = lanes) =>
    Object.keys(from).find((k) => k === id || from[k]!.includes(id));

  const onDragStart = (e: DragStartEvent) => {
    const item = byId.get(String(e.active.id)) ?? null;
    setActive(item);
    activeWidth.current = e.active.rect.current.initial?.width ?? 288;
    setDragLanes(serverLanes);
    document.body.style.cursor = "grabbing";
    if (item) announce(`Picked up ${item.content.title}`);
  };
  const onDragOver = (e: DragOverEvent) => {
    const id = String(e.active.id);
    const overId = e.over ? String(e.over.id) : null;
    if (!overId || !dragLanes) return;
    const from = laneOf(id, dragLanes);
    const to = laneOf(overId, dragLanes);
    if (!from || !to || from === to) return;
    if (!laneAccepts(to, active)) return;
    setDragLanes((prev) => {
      if (!prev) return prev;
      const next = { ...prev, [from]: prev[from]!.filter((x) => x !== id) };
      const target = [...prev[to]!];
      const at = overId === to ? target.length : Math.max(0, target.indexOf(overId));
      // Hysteresis: insert after the hovered card once the pointer is past its middle.
      const overRect = e.over?.rect;
      const pointerY = (e.activatorEvent as PointerEvent | undefined)?.clientY;
      const below =
        overRect && pointerY != null && e.delta
          ? pointerY + e.delta.y > overRect.top + overRect.height / 2
          : false;
      target.splice(overId === to ? at : at + (below ? 1 : 0), 0, id);
      next[to] = target;
      return next;
    });
  };
  const reset = () => {
    setActive(null);
    setDragLanes(null);
    document.body.style.cursor = "";
  };
  const onDragEnd = async (e: DragEndEvent) => {
    const id = String(e.active.id);
    const item = byId.get(id);
    const working = dragLanes;
    const overId = e.over ? String(e.over.id) : null;
    if (!item || !working || !overId) {
      reset();
      announce("Move cancelled");
      return;
    }
    const to = laneOf(overId, working)!;
    const list = [...working[to]!];
    // Same-lane reorder.
    if (laneOf(id, serverLanes) === to && overId !== to) {
      const from = list.indexOf(id);
      const target = list.indexOf(overId);
      list.splice(from, 1);
      list.splice(target, 0, id);
    }
    const nextLanes = { ...working, [to]: list };
    setDragLanes(nextLanes);
    setActive(null);
    document.body.style.cursor = "";
    const { lane: group, band } = cellParts(to);
    if (!group) return reset();
    const idx = list.indexOf(id);
    const afterId = idx > 0 ? list[idx - 1]! : null;
    const moved = laneOf(id, serverLanes) !== to || serverLanes[to]!.indexOf(id) !== idx;
    if (!moved) {
      setDragLanes(null);
      return;
    }
    announce(`Moved to ${group.label}, position ${idx + 1} of ${list.length}`);
    onFocusItem(id);
    // Armed like a keyboard move, so a server rejection glides the card back.
    const fromLane = laneOf(id, serverLanes);
    const settle = captureFlip([id, ...list, ...(fromLane ? (serverLanes[fromLane] ?? []) : [])]);
    try {
      await props.onMove(item, group, afterId ?? (idx === 0 ? null : undefined), band);
      settle(true);
    } catch {
      // The card returns to where it was (§11 server reject).
      settle(false);
    } finally {
      // A newer drag has lanes of its own.
      setDragLanes((cur) => (cur === nextLanes ? null : cur));
    }
  };

  // ─── Keyboard: ←/→ lanes, ↑/↓ cards, ⇧←/→ move, ⌥↑/↓ reorder, m move-to ──
  const focusCard = useCallback(
    (id: string) => {
      onFocusItem(id);
      requestAnimationFrame(() => {
        const el = document.querySelector<HTMLElement>(`[data-item-link="${CSS_escape(id)}"]`);
        el?.focus({ preventScroll: true });
        el?.closest("[data-card]")?.scrollIntoView({ block: "nearest", inline: "nearest" });
      });
    },
    [onFocusItem],
  );
  // Keyboard navigation stays inside the focused card's band.
  const bandOfFocused = useMemo(
    () => bands.find((b) => !b || b.items.some((i) => i.id === focusedId)) ?? bands[0] ?? null,
    [bands, focusedId],
  );
  const laneIds = useCallback(
    (laneIndex: number) =>
      lanes[cellKey(bandOfFocused ?? null, lanesShown[laneIndex]?.key ?? "")] ?? [],
    [lanes, lanesShown, bandOfFocused],
  );
  const position = useCallback(() => {
    for (let l = 0; l < lanesShown.length; l++) {
      const c = laneIds(l).indexOf(focusedId ?? "");
      if (c >= 0) return { l, c };
    }
    return null;
  }, [lanesShown, laneIds, focusedId]);
  const captureFlip = useBoardFlip(reduced, serverLanes, props.scrollRef);
  const keyboardMove = useCallback(
    async (dir: -1 | 1) => {
      const pos = position();
      if (!pos || !canEdit) return;
      const item = byId.get(focusedId!);
      for (let l = pos.l + dir; l >= 0 && l < lanesShown.length; l += dir) {
        const lane = lanesShown[l]!;
        if (!laneAccepts(cellKey(bandOfFocused, lane.key), item ?? null)) continue;
        const list = laneIds(l);
        announce(`Moved to ${lane.label}, 1 of ${list.length + 1}`);
        const settle = captureFlip([focusedId!, ...laneIds(pos.l), ...list]);
        // Not awaited: the optimistic patch renders now; the FLIP plays on it.
        props.onMove(item!, lane, null, bandOfFocused).then(
          () => settle(true),
          () => settle(false),
        );
        if (props.phone) {
          // One lane at a time: follow the card into its new lane.
          setPhoneEnter(dir > 0 ? "right" : "left");
          setPhoneLaneKey(lane.key);
        }
        focusCard(focusedId!);
        return;
      }
    },
    [
      position,
      canEdit,
      byId,
      focusedId,
      lanesShown,
      laneAccepts,
      laneIds,
      bandOfFocused,
      props,
      announce,
      focusCard,
      captureFlip,
    ],
  );
  const keyboardReorder = useCallback(
    async (dir: -1 | 1) => {
      const pos = position();
      if (!pos || !canEdit || state.sort) return;
      const lane = lanesShown[pos.l]!;
      const ids = laneIds(pos.l);
      const target = pos.c + dir;
      if (target < 0 || target >= ids.length) return;
      const without = ids.filter((x) => x !== focusedId);
      without.splice(target, 0, focusedId!);
      const afterId = target > 0 ? without[target - 1]! : null;
      const settle = captureFlip(ids);
      props.onMove(byId.get(focusedId!)!, lane, afterId, bandOfFocused).then(
        () => settle(true),
        () => settle(false),
      );
      announce(`Position ${target + 1} of ${ids.length}`);
    },
    [
      position,
      canEdit,
      state.sort,
      lanesShown,
      laneIds,
      bandOfFocused,
      focusedId,
      byId,
      props,
      captureFlip,
      announce,
    ],
  );
  useKeybindings(
    useMemo(
      () => ({
        // Modified chords first: a bare arrow binding also matches shifted presses.
        "shift+arrowright": () => void keyboardMove(1),
        "shift+arrowleft": () => void keyboardMove(-1),
        "alt+arrowup": () => void keyboardReorder(-1),
        "alt+arrowdown": () => void keyboardReorder(1),
        arrowdown: () => {
          const p = position();
          const ids = laneIds(p ? p.l : 0);
          const next = p ? ids?.[p.c + 1] : ids?.[0];
          if (next) focusCard(next);
        },
        arrowup: () => {
          const p = position();
          if (!p) return;
          const prev = laneIds(p.l)[p.c - 1];
          if (prev) focusCard(prev);
        },
        j: () => {
          const p = position();
          const ids = laneIds(p ? p.l : 0);
          const next = p ? ids?.[p.c + 1] : ids?.[0];
          if (next) focusCard(next);
        },
        k: () => {
          const p = position();
          if (!p) return;
          const prev = laneIds(p.l)[p.c - 1];
          if (prev) focusCard(prev);
        },
        arrowright: () => {
          if (props.phone) return pickLane(phoneIndex + 1);
          const p = position();
          for (let l = (p?.l ?? -1) + 1; l < lanesShown.length; l++) {
            const ids = laneIds(l);
            if (ids.length && !collapsed.has(lanesShown[l]!.key))
              return focusCard(ids[Math.min(p?.c ?? 0, ids.length - 1)]!);
          }
        },
        arrowleft: () => {
          if (props.phone) return pickLane(phoneIndex - 1);
          const p = position();
          if (!p) return;
          for (let l = p.l - 1; l >= 0; l--) {
            const ids = laneIds(l);
            if (ids.length && !collapsed.has(lanesShown[l]!.key))
              return focusCard(ids[Math.min(p.c, ids.length - 1)]!);
          }
        },
      }),
      [
        position,
        laneIds,
        lanesShown,
        focusCard,
        collapsed,
        keyboardMove,
        keyboardReorder,
        props.phone,
        pickLane,
        phoneIndex,
      ],
    ),
  );

  const laneProps = { ...props, firstBandKey: bands[0]?.key };
  /** Items in a lane across every band, following the card being dragged. */
  const cellCount = (g: ItemGroup) =>
    bands.reduce((n, band) => n + (lanes[cellKey(band, g.key)]?.length ?? 0), 0);
  // A hidden lane's option may have been deleted since; those stay out of the list.
  const hiddenLanes = groups.filter((g) => hidden.has(g.key));
  const hiddenButton =
    hiddenLanes.length > 0 ? (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="sm" className="mt-1.5 shrink-0 text-muted-foreground">
            <EyeOff data-icon="inline-start" />
            {hiddenLanes.length} hidden
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-56">
          {hiddenLanes.map((g) => (
            <DropdownMenuItem key={g.key} onSelect={() => props.onHide([g.key], false)}>
              <GroupLead group={g} />
              <span className="truncate">{g.label}</span>
              <span className="ml-auto text-caption tabular-nums text-muted-foreground">
                {g.items.length}
              </span>
            </DropdownMenuItem>
          ))}
          {hiddenLanes.length > 1 && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => props.onHide([...hidden], false)}>
                Show all
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    ) : null;

  if (!lanesShown.length && !props.loading)
    return (
      <EmptyState
        icon={Columns3}
        title={hiddenLanes.length ? "Nothing in the lanes you can see" : "Nothing in this view"}
        description={
          hiddenLanes.length
            ? "The lanes with items are hidden."
            : "No items match, and empty lanes are turned off in Display."
        }
        action={hiddenButton}
      />
    );

  return (
    <div className="@container/canvas h-full">
      <DndContext
        sensors={canEdit ? sensors : []}
        collisionDetection={collision}
        measuring={{ droppable: { strategy: MeasuringStrategy.Always } }}
        onDragStart={onDragStart}
        onDragOver={onDragOver}
        onDragEnd={(e) => void onDragEnd(e)}
        onDragCancel={() => {
          reset();
          announce("Move cancelled");
        }}
        autoScroll={{ threshold: { x: 0.12, y: 0.12 }, acceleration: 4 }}
      >
        {bands.length === 1 && !bands[0] ? (
          <div
            className="flex h-full items-start gap-3 px-4 pt-2 pb-6 @3xl/pane:px-6"
            {...swipeProps}
          >
            {lanesRendered.map((g) => (
              <Lane
                key={g.key}
                count={cellCount(g)}
                cell={g.key}
                group={g}
                ids={lanes[g.key] ?? []}
                byId={byId}
                props={laneProps}
                accepts={!active || laneAccepts(g.key, active)}
                dragging={!!active}
                collapsedLane={!props.phone && collapsed.has(g.key)}
                showHeader
                picker={lanePicker}
                className={
                  props.phone && phoneEnter && !reduced
                    ? cn(
                        "animate-in fade-in-0 duration-160 ease-snappy",
                        phoneEnter === "right" ? "slide-in-from-right-2" : "slide-in-from-left-2",
                      )
                    : undefined
                }
              />
            ))}
            {!props.phone && hiddenButton}
          </div>
        ) : (
          <div className="flex w-max min-w-full flex-col gap-4 px-4 pt-2 pb-6 @3xl/pane:px-6">
            {/* Lane titles once, sticky above every band. */}
            <div className="sticky top-0 z-30 flex gap-3 bg-background">
              {lanePicker ? (
                <div className="flex h-10 w-[calc(100cqw-2rem)] items-center px-1.5">
                  {lanePicker}
                </div>
              ) : null}
              {(lanePicker ? [] : lanesRendered).map((g) => (
                <div
                  key={g.key}
                  className={cn(
                    // Lane padding (6px) + header padding (12px): titles sit over the card text.
                    "group/lane flex h-10 shrink-0 items-center gap-2 text-ui font-medium",
                    collapsed.has(g.key)
                      ? "w-10 justify-center"
                      : "w-72 px-4.5 @max-[480px]/canvas:w-[calc(100cqw-2rem)]",
                  )}
                >
                  <GroupLead group={g} />
                  {!collapsed.has(g.key) && (
                    <>
                      <span className="truncate">{g.label}</span>
                      <LaneCount
                        viewKey={state.prefKey}
                        lane={g}
                        count={cellCount(g)}
                        loading={props.loading}
                      />
                      {props.sumLabel(g) && (
                        <span className="text-caption tabular-nums text-muted-foreground">
                          {props.sumLabel(g)}
                        </span>
                      )}
                      <LaneMenu group={g} props={laneProps} className="ml-auto" />
                    </>
                  )}
                </div>
              ))}
              {hiddenButton}
            </div>
            {bands.map((band) => {
              if (!band) return null;
              const bandCollapsed = collapsed.has(`band:${band.key}`);
              return (
                <section
                  key={band.key}
                  aria-label={`${band.label}, ${band.items.length} items`}
                  className="flex flex-col gap-2"
                >
                  <div className="sticky left-4 w-[calc(100cqw-2rem)] @3xl/pane:left-6 @3xl/pane:w-[calc(100cqw-3rem)]">
                    <GroupHeader
                      id={`band-${band.key}`}
                      contentId={`band-${band.key}-lanes`}
                      label={band.label}
                      count={band.items.length}
                      expanded={!bandCollapsed}
                      lead={<GroupLead group={band} />}
                      onToggle={() => props.onCollapse([`band:${band.key}`], !bandCollapsed)}
                      onSet={(c) => props.onCollapse([`band:${band.key}`], c)}
                    />
                  </div>
                  {!bandCollapsed && (
                    <div
                      id={`band-${band.key}-lanes`}
                      className="flex items-start gap-3"
                      {...swipeProps}
                    >
                      {lanesRendered.map((g) => {
                        const key = cellKey(band, g.key);
                        return (
                          <Lane
                            key={key}
                            count={lanes[key]?.length ?? 0}
                            cell={key}
                            group={g}
                            band={band}
                            ids={lanes[key] ?? []}
                            byId={byId}
                            props={laneProps}
                            accepts={!active || laneAccepts(key, active)}
                            dragging={!!active}
                            collapsedLane={!props.phone && collapsed.has(g.key)}
                            showHeader={false}
                          />
                        );
                      })}
                    </div>
                  )}
                </section>
              );
            })}
          </div>
        )}
        <DragOverlay dropAnimation={dropAnimation(reduced)}>
          {active ? (
            <div
              style={{ width: activeWidth.current }}
              className={cn(!reduced && "scale-[1.02] transition-transform duration-120")}
            >
              <CardBody item={active} config={config} overlay />
            </div>
          ) : null}
        </DragOverlay>
      </DndContext>
      {announce.node}
    </div>
  );
}

function Lane({
  cell,
  count,
  group,
  band,
  ids,
  byId,
  props,
  accepts,
  dragging,
  collapsedLane,
  showHeader,
  picker,
  className,
}: {
  /** The droppable cell: the lane, or band × lane with swimlanes. */
  cell: string;
  count: number;
  /** Phone: the lane picker takes the title's place. */
  picker?: ReactNode;
  className?: string;
  group: ItemGroup;
  band?: ItemGroup | null;
  showHeader: boolean;
  ids: string[];
  byId: Map<string, Item>;
  props: BoardViewProps;
  accepts: boolean;
  dragging: boolean;
  collapsedLane: boolean;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: cell, disabled: !accepts });
  const sum = props.sumLabel(group);
  if (collapsedLane)
    return (
      <button
        type="button"
        onClick={() => props.onCollapse([group.key], false)}
        aria-label={`Expand ${group.label}`}
        className="flex w-10 shrink-0 flex-col items-center gap-2 self-stretch rounded-lg bg-muted/60 py-3 outline-none transition-colors duration-120 hover:bg-muted focus-visible:ring-1 focus-visible:ring-ring"
      >
        <GroupLead group={group} />
        <span className="text-caption tabular-nums text-muted-foreground">
          {props.loading && !count ? "…" : count}
        </span>
        <span className="text-ui font-medium [writing-mode:vertical-rl]">{group.label}</span>
      </button>
    );
  // Width follows the saved items, not the drag preview, so lanes never resize under a drag.
  const narrow = showHeader && !picker && !group.items.length && props.composerGroup !== group.key;
  return (
    <section
      aria-label={`${group.label}, ${count} items`}
      className={cn(
        "flex max-h-full shrink-0 snap-start flex-col rounded-lg bg-muted/60 p-1.5 transition-colors duration-120 @max-[480px]/canvas:w-[calc(100cqw-2rem)]",
        narrow ? "w-52" : "w-72",
        isOver && accepts && "bg-accent/60",
        dragging && !accepts && "cursor-not-allowed",
        className,
      )}
    >
      {showHeader && (
        <div
          className={cn(
            "group/lane flex h-10 shrink-0 items-center gap-2 px-3",
            picker && "pl-1.5",
          )}
        >
          {picker ?? (
            <>
              <GroupLead group={group} />
              <h3 className="min-w-0 truncate text-ui font-medium">{group.label}</h3>
              <LaneCount
                viewKey={props.state.prefKey}
                lane={group}
                count={count}
                loading={props.loading}
              />
            </>
          )}
          {sum && !picker && (
            <>
              <MetaDot />
              <span className="text-caption tabular-nums text-muted-foreground">{sum}</span>
            </>
          )}
          {dragging && !accepts && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Lock className="size-3 text-(--color-fg-faint)" aria-label="Can't move here" />
              </TooltipTrigger>
              <TooltipContent>Items can't be moved into this lane</TooltipContent>
            </Tooltip>
          )}
          <LaneMenu group={group} props={props} className={picker ? undefined : "ml-auto"} />
        </div>
      )}
      <div
        ref={setNodeRef}
        className="flex min-h-10 flex-col gap-1.5 overflow-y-auto pb-0.5 [scrollbar-width:thin]"
      >
        {props.composerGroup === group.key &&
          (!band || band.key === props.firstBandKey) &&
          props.renderComposer(group)}
        {props.loading && !ids.length && showHeader && (
          <div aria-hidden className="flex flex-col gap-1.5">
            <Skeleton className="h-20 rounded-lg" />
            <Skeleton className="h-20 rounded-lg opacity-60" />
          </div>
        )}
        <SortableContext items={ids} strategy={verticalListSortingStrategy}>
          {ids.map((id) => {
            const item = byId.get(id);
            return item ? (
              <SortableCard
                key={id}
                item={item}
                props={props}
                focused={
                  props.focusedId === id ||
                  (!props.focusedId && id === ids[0] && group === props.groups[0])
                }
              />
            ) : null;
          })}
        </SortableContext>
      </div>
    </section>
  );
}

/** "4", or "4 / 3" once the lane has a limit; over it, the count turns red. */
function LaneCount({
  viewKey,
  lane,
  count,
  loading,
}: {
  viewKey: string;
  lane: ItemGroup;
  count: number;
  loading?: boolean;
}) {
  const limit = useLaneLimits((s) => s.limits[viewKey]?.[lane.key]);
  const over = limit != null && count > limit;
  return (
    <span
      className={cn(
        "shrink-0 text-caption font-normal tabular-nums",
        over ? "text-destructive" : "text-muted-foreground",
      )}
    >
      {loading && !count ? "…" : count}
      {limit != null && ` / ${limit}`}
      {over && <span className="sr-only">, over the limit</span>}
    </span>
  );
}

function LaneMenu({
  group,
  props,
  className,
}: {
  group: ItemGroup;
  props: BoardViewProps;
  className?: string;
}) {
  const view = props.state.prefKey;
  const limit = useLaneLimits((s) => s.limits[view]?.[group.key]);
  const setLimit = useLaneLimits((s) => s.setLimit);
  const [editing, setEditing] = useState(false);
  return (
    <span
      className={cn(
        "flex items-center opacity-0 transition-opacity duration-120 group-hover/lane:opacity-100 focus-within:opacity-100 has-[[data-state=open]]:opacity-100 [@media(hover:none)]:opacity-100",
        className,
      )}
    >
      {props.canEdit && group.value && (
        <TipButton
          icon={Plus}
          label={`New item in ${group.label}`}
          onClick={() => props.onAddInGroup(group)}
        />
      )}
      <DropdownMenu>
        <Tooltip>
          <TooltipTrigger asChild>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-xs" aria-label={`${group.label} lane actions`}>
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
          </TooltipTrigger>
          <TooltipContent>Lane actions</TooltipContent>
        </Tooltip>
        <DropdownMenuContent align="end" className="w-44">
          <DropdownMenuItem onSelect={() => setEditing(true)}>
            <Gauge />
            {limit == null ? "Set item limit" : "Change item limit"}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          {!props.phone && (
            <DropdownMenuItem onSelect={() => props.onCollapse([group.key], true)}>
              <ChevronsLeftRight />
              Collapse lane
            </DropdownMenuItem>
          )}
          <DropdownMenuItem onSelect={() => props.onHide([group.key], true)}>
            <EyeOff />
            Hide lane
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Dialog open={editing} onOpenChange={setEditing}>
        <DialogContent className="max-w-96">
          <form
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              const raw = new FormData(e.currentTarget).get("limit");
              setLimit(view, group.key, raw ? Number(raw) : null);
              setEditing(false);
            }}
          >
            <DialogHeader>
              <DialogTitle>Item limit for {group.label}</DialogTitle>
              <DialogDescription>
                The count turns red above this number. Nothing is blocked. The limit stays on this
                device, because GitHub's API can't store it.
              </DialogDescription>
            </DialogHeader>
            <Input
              name="limit"
              type="number"
              min={1}
              step={1}
              inputMode="numeric"
              autoFocus
              defaultValue={limit}
              placeholder="No limit"
              aria-label="Item limit"
            />
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setEditing(false)}>
                Cancel
              </Button>
              <Button type="submit">Save</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </span>
  );
}

/** Phone lane header: the lane's name opens a menu of lanes; ‹ › step through them. */
function LanePicker({
  lanes,
  index,
  onPick,
}: {
  lanes: ItemGroup[];
  index: number;
  onPick: (index: number) => void;
}) {
  const lane = lanes[index]!;
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="sm"
            aria-label={`Lane: ${lane.label}, ${index + 1} of ${lanes.length}`}
            className="min-w-0 gap-2 px-1.5"
          >
            <GroupLead group={lane} />
            <span className="truncate text-ui font-medium">{lane.label}</span>
            <span className="text-caption tabular-nums text-muted-foreground">
              {lane.items.length}
            </span>
            <ChevronDown data-icon="inline-end" className="text-muted-foreground" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-56">
          <DropdownMenuRadioGroup
            value={lane.key}
            onValueChange={(key) => onPick(lanes.findIndex((l) => l.key === key))}
          >
            {lanes.map((l) => (
              <DropdownMenuRadioItem key={l.key} value={l.key}>
                <GroupLead group={l} />
                <span className="truncate">{l.label}</span>
                <span className="ml-auto text-caption tabular-nums text-muted-foreground">
                  {l.items.length}
                </span>
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      <span className="ml-auto flex shrink-0 items-center">
        <TipButton
          icon={ChevronLeft}
          label="Previous lane"
          disabled={index === 0}
          onClick={() => onPick(index - 1)}
        />
        <span className="px-0.5 text-caption tabular-nums text-muted-foreground">
          {index + 1} of {lanes.length}
        </span>
        <TipButton
          icon={ChevronRight}
          label="Next lane"
          disabled={index === lanes.length - 1}
          onClick={() => onPick(index + 1)}
        />
      </span>
    </>
  );
}

const SortableCard = memo(function SortableCard({
  item,
  props,
  focused,
}: {
  item: Item;
  props: BoardViewProps;
  focused: boolean;
}) {
  const disabled = !props.canEdit || item.content.type === "Redacted";
  const { listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: item.id,
    disabled,
    transition: props.reduced ? null : { duration: DURATION.base, easing: EASE_CSS },
  });
  const bulk = useBulkRow(item.content.type === "Redacted" ? -1 : item.key);
  const restricted = item.content.type === "Redacted";
  return (
    <div
      ref={setNodeRef}
      data-card
      data-item-row={item.id}
      style={{
        transform: CSS.Translate.toString(transform),
        transition,
        // Big boards: the browser skips layout and paint for cards out of view.
        contentVisibility: isDragging ? undefined : "auto",
        containIntrinsicSize: "auto 96px",
      }}
      {...listeners}
      tabIndex={-1}
      {...(restricted ? {} : bulk?.rowProps)}
      className={cn(
        "group/bulk group relative rounded-lg outline-none",
        isDragging && "[&>*]:invisible rounded-lg bg-foreground/[0.04] ring-0",
      )}
    >
      {!restricted && bulk && (
        <div className="[&>div]:top-3 [&>div]:left-3">
          <BulkRowCheckbox
            number={item.key}
            label={`Select ${`${itemIdentifier(item.content, props.config.projectOwner)} ${item.content.title}`.trim()}`}
          />
        </div>
      )}
      {(() => {
        const body = (
          <CardBody
            item={item}
            config={props.config}
            focused={focused}
            selected={!!bulk?.selected}
            selecting={!restricted && !!bulk?.active}
            current={props.panelItemId === item.id}
            departing={props.departing.get(item.id)}
          />
        );
        return props.config.menu ? props.config.menu(item, body) : body;
      })()}
    </div>
  );
});

const CardBody = memo(function CardBody({
  item,
  config,
  focused,
  selected,
  selecting,
  current,
  departing,
  overlay,
}: {
  item: Item;
  config: RowConfig;
  focused?: boolean;
  selected?: boolean;
  /** Some card is selected, so every card shows its checkbox. */
  selecting?: boolean;
  current?: boolean;
  departing?: string;
  overlay?: boolean;
}) {
  const c = item.content;
  const { schema } = config;
  const restricted = c.type === "Redacted";
  const priority = schema.priority;
  const pv = priority ? item.values[priority.id] : undefined;
  return (
    <div
      className={cn(
        "relative flex flex-col gap-1.5 rounded-lg bg-background p-3 ring-1 ring-(--color-island-edge) transition-[box-shadow,background-color] duration-120",
        !overlay && "hover:ring-(--color-island-edge-focus) active:bg-accent",
        (selected || current) && "bg-accent ring-transparent",
        overlay && "bg-popover shadow-lg ring-foreground/10",
      )}
    >
      <div
        className={cn(
          "flex min-w-0 items-center gap-2",
          // The checkbox takes the start of this line while it shows.
          selecting
            ? "pl-6"
            : "group-hover/bulk:pl-6 group-focus-within/bulk:pl-6 [@media(hover:none)]:group-data-bulk-row/bulk:pl-6",
        )}
      >
        {restricted ? (
          <span className="flex items-center gap-1 text-caption text-muted-foreground">
            <Lock className="size-3" aria-hidden />
            Restricted item
          </span>
        ) : (
          <ItemId content={c} projectOwner={config.projectOwner} className="min-w-0" />
        )}
        {config.showAssignees && c.assignees.length > 0 && (
          <span className="ml-auto flex shrink-0 -space-x-1.5">
            {c.assignees.slice(0, 3).map((a) => (
              <Avatar
                key={a.login}
                login={a.login}
                avatarUrl={a.avatarUrl}
                size="sm"
                className="ring-2 ring-background"
              />
            ))}
          </span>
        )}
      </div>
      {!restricted && (
        <Link
          to="."
          search={config.itemSearch(item.id) as never}
          tabIndex={focused ? 0 : -1}
          data-item-link={item.id}
          aria-label={itemAccessibleName(item, config)}
          onFocus={() => config.onFocusItem(item.id)}
          onClick={(e) => {
            if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
            e.preventDefault();
            config.onOpen(item, e);
          }}
          className={cn(
            "line-clamp-2 text-ui font-medium outline-none",
            departing ? "text-muted-foreground" : "text-foreground",
            "after:absolute after:inset-0 after:rounded-lg after:content-['']",
            "focus-visible:after:ring-1 focus-visible:after:ring-ring",
          )}
        >
          {c.title}
        </Link>
      )}
      {departing ? (
        <span className="text-caption text-foreground">{departing}</span>
      ) : (
        <CardChips
          item={item}
          config={config}
          priority={
            priority && pv?.kind === "option" ? (
              <PriorityIcon field={priority} optionId={pv.optionId} />
            ) : null
          }
        />
      )}
    </div>
  );
});

function CardChips({
  item,
  config,
  priority,
}: {
  item: Item;
  config: RowConfig;
  priority: ReactNode;
}) {
  const chips = config.chipFields
    .map((f) => ({ f, chip: chipContent(config.schema, f, item) }))
    .filter((x) => x.chip);
  const c = item.content;
  const labels = config.showLabels ? c.labels.slice(0, 3) : [];
  const moreLabels = c.labels.length + c.moreLabels - labels.length;
  if (!priority && !chips.length && !labels.length && !(config.showSubIssues && c.subIssues))
    return null;
  return (
    <div className="relative z-20 flex flex-wrap items-center gap-1">
      {priority && <span className="inline-flex h-5 items-center">{priority}</span>}
      {chips.map(({ f, chip }) => (
        <button
          key={f.id}
          type="button"
          tabIndex={-1}
          disabled={!config.canEdit || !hasEditor(f)}
          aria-label={`${f.name}: ${chip!.text}`}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            config.onEdit(item, { kind: "field", fieldId: f.id }, e.currentTarget);
          }}
          className={cn(
            "inline-flex h-5 max-w-36 items-center gap-1 rounded-md px-1 first:-ml-1 text-caption tabular-nums text-muted-foreground outline-none transition-colors duration-120 hover:bg-muted hover:text-foreground disabled:pointer-events-none",
            chip!.tone,
          )}
        >
          {chip!.icon}
          <span className="truncate">{chip!.text}</span>
        </button>
      ))}
      {config.showSubIssues && c.subIssues && (
        <span className="inline-flex h-5 items-center gap-1 px-1 text-caption tabular-nums text-muted-foreground first:pl-0">
          <ProgressRing value={c.subIssues.completed / c.subIssues.total} />
          {c.subIssues.completed}/{c.subIssues.total}
          <span className="sr-only">sub-issues done</span>
        </span>
      )}
      {labels.map((l) => (
        <LabelPill key={l.id} label={l} size="xs" className="max-w-32 truncate" />
      ))}
      {labels.length > 0 && moreLabels > 0 && (
        <span
          className="px-0.5 text-caption tabular-nums text-muted-foreground"
          title={c.labels
            .slice(3)
            .map((l) => l.name)
            .join(", ")}
        >
          +{moreLabels}
        </span>
      )}
    </div>
  );
}

const CSS_escape = (s: string) =>
  typeof CSS !== "undefined" && "escape" in globalThis.CSS ? globalThis.CSS.escape(s) : s;

/** Polite live region for moves. */
function useAnnouncer() {
  const [msg, setMsg] = useState("");
  const fn = useCallback((m: string) => setMsg(m), []) as ((m: string) => void) & {
    node: ReactNode;
  };
  fn.node = (
    <div aria-live="polite" className="sr-only">
      {msg}
    </div>
  );
  return fn;
}

/**
 * Keyboard moves FLIP the real card (no overlay). `capture(ids)` records the
 * moved card's and its source and destination lanes' positions in canvas
 * coordinates (viewport rect + scroll offset, so a scrollIntoView between
 * capture and render can't fake a move). The layout effect after the
 * optimistic render animates each of them from where it was (interruptible).
 * The landed positions stay armed until the write settles: a rejection
 * animates back, success disarms.
 */
type FlipArm = {
  ids: ReadonlySet<string>;
  rects: Map<string, { x: number; y: number }>;
  settled: boolean;
};

function readCardRects(ids: ReadonlySet<string>, scroller: HTMLElement | null) {
  const sx = scroller?.scrollLeft ?? 0;
  const sy = scroller?.scrollTop ?? 0;
  const rects = new Map<string, { x: number; y: number }>();
  for (const el of document.querySelectorAll<HTMLElement>("[data-card][data-item-row]")) {
    const id = el.dataset.itemRow!;
    if (!ids.has(id)) continue;
    const r = el.getBoundingClientRect();
    rects.set(id, { x: r.left + sx, y: r.top + sy });
  }
  return rects;
}

function useBoardFlip(
  reduced: boolean,
  trigger: unknown,
  scrollRef: RefObject<HTMLDivElement | null>,
) {
  const pending = useRef<FlipArm | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the lanes change.
  useLayoutEffect(() => {
    const p = pending.current;
    if (!p) return;
    if (!reduced) {
      const now = readCardRects(p.ids, scrollRef.current);
      for (const [id, after] of now) {
        const before = p.rects.get(id);
        if (!before) continue;
        const dx = before.x - after.x;
        const dy = before.y - after.y;
        if (Math.abs(dx) < 1 && Math.abs(dy) < 1) continue;
        const el = document.querySelector<HTMLElement>(
          `[data-card][data-item-row="${CSS_escape(id)}"]`,
        );
        if (!el) continue;
        for (const a of el.getAnimations()) a.cancel();
        el.animate([{ translate: `${dx}px ${dy}px` }, { translate: "0 0" }], {
          duration: Math.abs(dx) > 8 ? DURATION.move : DURATION.base,
          easing: EASE_CSS,
        });
      }
    }
    // Settled (a revert just rendered): done. Otherwise keep the landed
    // positions armed for a possible revert.
    pending.current = p.settled ? null : { ...p, rects: readCardRects(p.ids, scrollRef.current) };
  }, [trigger]);
  return useCallback(
    (ids: Iterable<string>) => {
      const arm: FlipArm = {
        ids: new Set(ids),
        rects: new Map(),
        settled: false,
      };
      arm.rects = readCardRects(arm.ids, scrollRef.current);
      pending.current = arm;
      return (ok: boolean) => {
        if (pending.current !== arm) return;
        // Success: nothing more to animate. Failure: the revert render animates, then clears.
        if (ok) pending.current = null;
        else arm.settled = true;
      };
    },
    [scrollRef],
  );
}

export { NONE_LANE };
