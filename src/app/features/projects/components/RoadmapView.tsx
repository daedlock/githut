/**
 * The Roadmap layout (docs/design/projects.md §5.3, §11). Frozen title column,
 * sticky two-row header, today line, bars that snap live to days (Week/Month)
 * or follow 1:1 and settle (Quarter), a hover ghost to schedule, keyboard
 * nudging, and zoom anchored on a date that never moves.
 */
import { CalendarPlus, Flag, ZoomIn, ZoomOut } from "lucide-react";
import {
  memo,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Button } from "@/app/components/ui/button";
import {
  Popover,
  PopoverAnchor,
  PopoverContent,
  PopoverTrigger,
} from "@/app/components/ui/popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/app/components/ui/tooltip";
import { TipButton } from "@/app/features/pulls/components/TipButton";
import { GroupHeader } from "@/app/features/repo/components/GroupedList";
import { useKeybindings } from "@/app/hooks/useKeybindings";
import { cn } from "@/app/lib/cn";
import { DURATION, EASE_CSS } from "@/app/lib/motion";
import type { Item } from "../data/types";
import { localDay } from "../model/filter";
import type { ItemGroup } from "../model/grouping";
import { iterationRange, optionColorVar } from "../model/schema";
import type { ProjectViewState, Zoom } from "../useProjectView";
import { DateRangePicker } from "./DateRangePicker";
import { fmtDate } from "./fields";
import { GroupLead } from "./GroupLead";
import { itemIdentifier, ProjectStatusIcon } from "./glyphs";
import type { RowConfig } from "./ItemRow";

const DAY = 86_400_000;
const PX: Record<Zoom, number> = { week: 40, month: 16, quarter: 5 };
const ZOOMS: Zoom[] = ["week", "month", "quarter"];
const LEFT = 256;
const ROW = 40;

const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const dayMs = (iso: string) => Date.parse(`${iso.slice(0, 10)}T00:00:00Z`);
/** Today where the reader is, not in UTC. */
const todayMs = () => dayMs(localDay());
const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

function monthStarts(range: { start: number; days: number }, px: number) {
  const months: { x: number; label: string; ms: number }[] = [];
  for (let d = 0; d < range.days; d++) {
    const ms = range.start + d * DAY;
    const date = new Date(ms);
    if (date.getUTCDate() === 1 || d === 0)
      months.push({
        x: d * px,
        ms,
        label: date.toLocaleDateString("en-US", {
          month: "short",
          year: date.getUTCMonth() === 0 || d === 0 ? "numeric" : undefined,
          timeZone: "UTC",
        }),
      });
  }
  return months;
}

interface Span {
  start: number;
  end: number; // inclusive day
  /** The date the item doesn't have; the bar is one day long without it. */
  missing?: "start" | "end";
}

export interface RoadmapViewProps {
  state: ProjectViewState;
  groups: ItemGroup[];
  config: RowConfig;
  canEdit: boolean;
  scrollRef: RefObject<HTMLDivElement | null>;
  focusedId: string | null;
  onFocusItem: (id: string) => void;
  panelItemId: string | null;
  collapsed: ReadonlySet<string>;
  onCollapse: (keys: string[], collapsed: boolean) => void;
  onSchedule: (
    item: Item,
    start: string | null,
    target: string | null,
  ) => Promise<unknown> | undefined;
  onOpen: (item: Item) => void;
  onZoom: (zoom: Zoom) => void;
}

export function RoadmapView(props: RoadmapViewProps) {
  const { state, groups, config, scrollRef, collapsed } = props;
  const { schema } = state;
  const zoom = state.zoom;
  const px = PX[zoom];
  const startField = state.startFieldId ? schema.byId.get(state.startFieldId) : null;
  const targetField = state.targetFieldId ? schema.byId.get(state.targetFieldId) : null;
  const iterField = schema.iteration;

  const spanOf = useCallback(
    (item: Item): Span | null => {
      const s = startField ? item.values[startField.id] : undefined;
      const t = targetField ? item.values[targetField.id] : undefined;
      const sd = s?.kind === "date" ? dayMs(s.date) : null;
      const td = t?.kind === "date" ? dayMs(t.date) : null;
      if (sd != null || td != null)
        return {
          start: sd ?? td!,
          end: Math.max(td ?? sd!, sd ?? td!),
          missing: sd == null ? "start" : td == null ? "end" : undefined,
        };
      if (!startField && !targetField && iterField) {
        const v = item.values[iterField.id];
        const it =
          v?.kind === "iteration" ? schema.iterationById.get(v.iterationId)?.iteration : null;
        if (it) {
          const r = iterationRange(it);
          return { start: r.start, end: r.end - DAY };
        }
      }
      return null;
    },
    [startField, targetField, iterField, schema],
  );

  // Visible range: generous around today and every bar.
  const range = useMemo(() => {
    let min = todayMs() - 45 * DAY;
    let max = todayMs() + 150 * DAY;
    for (const g of groups)
      for (const i of g.items) {
        const s = spanOf(i);
        if (s) {
          min = Math.min(min, s.start - 21 * DAY);
          max = Math.max(max, s.end + 45 * DAY);
        }
      }
    const d = new Date(min);
    const monday = min - ((d.getUTCDay() + 6) % 7) * DAY;
    return { start: monday, days: Math.ceil((max - monday) / DAY) };
  }, [groups, spanOf]);
  const xOf = useCallback((ms: number) => ((ms - range.start) / DAY) * px, [range.start, px]);
  const width = range.days * px;

  // ─── Zoom: keep the anchor date fixed (layout effect, before paint) ───────
  const anchor = useRef<{ ms: number; screenX: number } | null>(null);
  const drawnFrom = useRef(range.start);
  const setZoom = useCallback(
    (next: Zoom, screenX?: number) => {
      const el = scrollRef.current;
      if (!el || next === zoom) return;
      const x = screenX ?? el.clientWidth / 2 + LEFT / 2;
      const ms = range.start + ((el.scrollLeft + x - LEFT) / px) * DAY;
      anchor.current = { ms, screenX: x };
      props.onZoom(next);
    },
    [scrollRef, zoom, range.start, px, props],
  );
  // biome-ignore lint/correctness/useExhaustiveDependencies: a zoom change is the trigger; the anchor ref carries the data.
  useLayoutEffect(() => {
    const el = scrollRef.current;
    const a = anchor.current;
    if (!el || !a) return;
    el.scrollLeft = Math.round(LEFT + xOf(a.ms) - a.screenX);
    anchor.current = null;
    drawnFrom.current = range.start;
  }, [zoom, xOf, scrollRef]);
  // An earlier bar can move the start of the range: the dates on screen stay put.
  useLayoutEffect(() => {
    const el = scrollRef.current;
    const moved = drawnFrom.current - range.start;
    drawnFrom.current = range.start;
    if (el && moved) el.scrollLeft += Math.round((moved / DAY) * px);
  }, [range.start, px, scrollRef]);

  const scrollToToday = useCallback(() => {
    const el = scrollRef.current;
    if (el) el.scrollLeft = Math.round(Math.max(0, xOf(todayMs()) - (el.clientWidth - LEFT) / 3));
  }, [scrollRef, xOf]);
  // First paint: today a third of the way in.
  const scrolled = useRef(false);
  useLayoutEffect(() => {
    if (scrolled.current) return;
    scrolled.current = true;
    scrollToToday();
  }, [scrollToToday]);

  // Wheel / pinch: accumulate, one level per ±50px, 150ms cooldown (§5.3).
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    let acc = 0;
    let cool = 0;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      acc += e.deltaY;
      const now = performance.now();
      if (now < cool || Math.abs(acc) < 50) return;
      const i = ZOOMS.indexOf(zoom) + (acc > 0 ? 1 : -1);
      acc = 0;
      cool = now + 150;
      const next = ZOOMS[Math.max(0, Math.min(2, i))]!;
      const rect = el.getBoundingClientRect();
      setZoom(next, e.clientX - rect.left);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [scrollRef, zoom, setZoom]);

  useKeybindings(
    useMemo(
      () => ({
        "shift+t": scrollToToday,
        "-": () => setZoom(ZOOMS[Math.min(2, ZOOMS.indexOf(zoom) + 1)]!),
        "=": () => setZoom(ZOOMS[Math.max(0, ZOOMS.indexOf(zoom) - 1)]!),
      }),
      [scrollToToday, setZoom, zoom],
    ),
  );

  const iterations = useMemo(
    () =>
      iterField?.configuration
        ? [...iterField.configuration.iterations, ...iterField.configuration.completedIterations]
        : [],
    [iterField],
  );
  // Month boundaries, plus iteration boundaries when the header shows bands.
  const gridLines = useMemo(() => {
    const months = monthStarts(range, px).map((m) => m.x);
    const bands = iterations.map((it) => xOf(iterationRange(it).start));
    return {
      months: months.filter((x) => x > 0),
      bands: bands.filter((x) => x > 0 && !months.includes(x)),
    };
  }, [range, px, iterations, xOf]);

  const grouped = state.groupBy.kind !== "none";
  const milestones = useMemo(() => {
    const m = new Map<string, { title: string; due: number }>();
    for (const g of groups)
      for (const i of g.items)
        if (i.content.milestone?.dueOn)
          m.set(i.content.milestone.id, {
            title: i.content.milestone.title,
            due: dayMs(i.content.milestone.dueOn),
          });
    return [...m.values()];
  }, [groups]);

  return (
    <div className="relative" style={{ width: LEFT + width }}>
      <Header
        range={range}
        px={px}
        zoom={zoom}
        xOf={xOf}
        iterations={iterations}
        milestones={milestones}
        onToday={scrollToToday}
        onZoom={setZoom}
      />
      {!startField && !targetField && !iterField && (
        <p className="sticky left-0 w-[min(100cqw,40rem)] px-4 py-3 text-ui text-muted-foreground">
          The roadmap needs a date or iteration field. Add one in Project settings, under Fields.
        </p>
      )}
      <TodayLine x={LEFT + xOf(todayMs())} />
      <div className="relative">
        {/* Hairlines under the bars and the frozen column (z-20), above row fills. */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-y-0 z-0"
          style={{ left: LEFT, width }}
        >
          {gridLines.months.map((x) => (
            <span
              key={`m${x}`}
              className="absolute inset-y-0 w-px bg-(--color-island-edge)"
              style={{ left: x }}
            />
          ))}
          {gridLines.bands.map((x) => (
            <span
              key={`b${x}`}
              className="absolute inset-y-0 w-px bg-(--color-island-edge) opacity-60"
              style={{ left: x }}
            />
          ))}
        </div>
        {groups.map((g, gi) => {
          if (grouped && !g.items.length && !state.showEmpty) return null;
          const isCollapsed = grouped && collapsed.has(g.key);
          return (
            <div key={g.key}>
              {grouped && (
                <div
                  className={cn(
                    "sticky left-0 z-20 w-[min(100cqw,var(--w))] pr-2 pl-2",
                    gi > 0 && "pt-3",
                  )}
                  style={{ "--w": `${LEFT + width}px` } as React.CSSProperties}
                >
                  <div className="w-64">
                    <GroupHeader
                      id={`rm-${g.key}`}
                      contentId={`rm-${g.key}-rows`}
                      label={g.label}
                      count={g.items.length}
                      expanded={!isCollapsed}
                      lead={<GroupLead group={g} />}
                      onToggle={(all) =>
                        props.onCollapse(all ? groups.map((x) => x.key) : [g.key], !isCollapsed)
                      }
                      onSet={(c) => props.onCollapse([g.key], c)}
                    />
                  </div>
                </div>
              )}
              {!isCollapsed &&
                g.items.map((item) => (
                  <RoadmapRow
                    key={item.id}
                    item={item}
                    span={spanOf(item)}
                    xOf={xOf}
                    px={px}
                    zoom={zoom}
                    rangeStart={range.start}
                    config={config}
                    canEdit={props.canEdit && !!(startField || targetField)}
                    focused={props.focusedId === item.id}
                    current={props.panelItemId === item.id}
                    onFocus={() => props.onFocusItem(item.id)}
                    onOpen={() => props.onOpen(item)}
                    onSchedule={(s, t) => props.onSchedule(item, s, t)}
                    defaultLength={zoom === "week" ? 5 : zoom === "month" ? 14 : 30}
                    scrollRef={scrollRef}
                  />
                ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function TodayLine({ x }: { x: number }) {
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute top-14 bottom-0 z-10 w-px bg-primary"
      style={{ left: x }}
    />
  );
}

const Header = memo(function Header({
  range,
  px,
  zoom,
  xOf,
  iterations,
  milestones,
  onToday,
  onZoom,
}: {
  range: { start: number; days: number };
  px: number;
  zoom: Zoom;
  xOf: (ms: number) => number;
  iterations: { id: string; title: string; startDate: string; duration: number }[];
  milestones: { title: string; due: number }[];
  onToday: () => void;
  onZoom: (zoom: Zoom) => void;
}) {
  const months = monthStarts(range, px);
  const ticks: { x: number; label: string; ms: number; weekStart: boolean }[] = [];
  for (let d = 0; d < range.days; d++) {
    const ms = range.start + d * DAY;
    const date = new Date(ms);
    const monday = date.getUTCDay() === 1;
    if (
      zoom === "week" ||
      (zoom === "month" && monday) ||
      (zoom === "quarter" && monday && date.getUTCDate() <= 7)
    )
      ticks.push({
        x: d * px,
        ms,
        label: zoom === "week" ? String(date.getUTCDate()) : fmtDate(isoDay(ms)),
        weekStart: monday,
      });
  }
  const today = todayMs();
  const bands = iterations.map((it) => {
    const r = iterationRange(it);
    return { id: it.id, title: it.title, x: xOf(r.start), w: ((r.end - r.start) / DAY) * px };
  });
  const useBands = bands.length > 0;
  return (
    <div className="sticky top-0 z-30 flex h-14 bg-background">
      <div className="sticky left-0 z-40 flex w-64 shrink-0 items-end gap-0.5 bg-background pr-3 pl-2 pb-1.5 text-muted-foreground">
        <Button
          variant="ghost"
          size="xs"
          onClick={onToday}
          aria-keyshortcuts="Shift+T"
          className="text-muted-foreground"
        >
          Today
        </Button>
        <TipButton
          icon={ZoomOut}
          label="Zoom out"
          className="ml-auto"
          aria-keyshortcuts="-"
          disabled={zoom === "quarter"}
          onClick={() => onZoom(ZOOMS[ZOOMS.indexOf(zoom) + 1]!)}
        />
        <TipButton
          icon={ZoomIn}
          label="Zoom in"
          aria-keyshortcuts="="
          disabled={zoom === "week"}
          onClick={() => onZoom(ZOOMS[ZOOMS.indexOf(zoom) - 1]!)}
        />
      </div>
      <div className="relative flex-1 border-b border-(--color-island-edge)">
        <div className="relative h-7">
          {useBands
            ? bands.map((b) => (
                <span
                  key={b.id}
                  className="absolute top-1 flex h-5 items-center truncate rounded-md bg-muted/60 px-1.5 text-caption font-medium"
                  style={{ left: b.x + 1, width: Math.max(0, b.w - 2) }}
                >
                  {b.title}
                </span>
              ))
            : months.map((m) => (
                <span
                  key={m.ms}
                  className="absolute top-1.5 text-caption font-medium"
                  style={{ left: m.x + 6 }}
                >
                  {m.label}
                </span>
              ))}
        </div>
        <div className="relative h-7">
          {/* With iteration bands on top, month names sit on their first-day line here. */}
          {useBands &&
            months.map((m) =>
              m.x > 0 && Math.abs(m.x - xOf(today)) >= 36 ? (
                <span
                  key={`m${m.ms}`}
                  className="absolute top-1 text-caption font-medium text-foreground"
                  style={{ left: m.x + 4 }}
                >
                  {new Date(m.ms).toLocaleDateString("en-US", { month: "short", timeZone: "UTC" })}
                </span>
              ) : null,
            )}
          {ticks.map((t) => {
            const at = t.x + (zoom === "week" ? px / 2 - 6 : 4);
            // The Today chip owns its spot on the axis, and a month label its own.
            if (Math.abs(t.x - xOf(today)) < 36) return null;
            if (
              useBands &&
              months.some((m) => m.x > 0 && at - (m.x + 4) > -36 && at - (m.x + 4) < 40)
            )
              return null;
            return (
              <span
                key={t.ms}
                className={cn(
                  "absolute top-1 text-caption tabular-nums text-muted-foreground",
                  t.ms === today && "font-medium text-foreground",
                )}
                style={{ left: at }}
              >
                {t.label}
              </span>
            );
          })}
          {milestones.map((m) => (
            <Tooltip key={`${m.title}-${m.due}`}>
              <TooltipTrigger asChild>
                <span
                  role="img"
                  aria-label={`Milestone ${m.title}, due ${fmtDate(isoDay(m.due))}`}
                  className="absolute bottom-0 size-2 rotate-45 bg-(--color-fg-faint)"
                  style={{ left: xOf(m.due) + px / 2 - 4 }}
                />
              </TooltipTrigger>
              <TooltipContent>
                <Flag className="size-3" /> {m.title} · {fmtDate(isoDay(m.due), true)}
              </TooltipContent>
            </Tooltip>
          ))}
          <span
            className="absolute -top-px rounded-sm bg-primary px-1 text-micro leading-4 text-primary-foreground"
            style={{ left: xOf(today) - 16 }}
          >
            Today
          </span>
        </div>
      </div>
    </div>
  );
});

type Drag = {
  mode: "move" | "start" | "end";
  originX: number;
  /** Scroll position at grab: edge auto-scroll adds its delta to the pointer's. */
  originScroll: number;
  scroller: HTMLElement | null;
  clientX: number;
  span: Span;
  moved: boolean;
};

/** Edge auto-scroll while dragging a bar: ramps to 12px a frame inside 48px of either edge. */
const EDGE = 48;
const EDGE_SPEED = 12;

const RoadmapRow = memo(function RoadmapRow({
  item,
  span,
  xOf,
  px,
  zoom,
  rangeStart,
  config,
  canEdit,
  focused,
  current,
  onFocus,
  onOpen,
  onSchedule,
  defaultLength,
  scrollRef,
}: {
  item: Item;
  span: Span | null;
  xOf: (ms: number) => number;
  px: number;
  zoom: Zoom;
  rangeStart: number;
  config: RowConfig;
  canEdit: boolean;
  focused: boolean;
  current: boolean;
  onFocus: () => void;
  onOpen: () => void;
  onSchedule: (start: string | null, target: string | null) => Promise<unknown> | undefined;
  defaultLength: number;
  scrollRef: RefObject<HTMLDivElement | null>;
}) {
  const c = item.content;
  const status = config.schema.status;
  const sv = status ? item.values[status.id] : undefined;
  const optColor =
    sv?.kind === "option" ? config.schema.optionById.get(sv.optionId)?.option.color : null;
  const opt = optionColorVar(optColor ?? "GRAY");
  const [draft, setDraftState] = useState<Span | null>(null);
  const draftRef = useRef<Span | null>(null);
  const setDraft = (next: Span | null) => {
    draftRef.current = next;
    setDraftState(next);
  };
  const [freeX, setFreeX] = useState<number | null>(null); // quarter: 1:1 offset in px
  const drag = useRef<Drag | null>(null);
  const [ghost, setGhost] = useState<number | null>(null);
  const intent = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Bumped by every grab, so a slow save never clears a newer drag. */
  const grab = useRef(0);
  const autoScroll = useRef(0);
  const cancelFrom = useRef<number | null>(null);
  const [rangeOpen, setRangeOpen] = useState(false);
  const barRef = useRef<HTMLButtonElement>(null);
  const shown = draft ?? span;
  const snapLive = zoom !== "quarter";

  /** Events in the "Add dates" popover bubble here through its portal. */
  const onTrack = (e: { currentTarget: HTMLElement; target: EventTarget }) =>
    e.currentTarget.contains(e.target as Node);
  const dayAt = (clientX: number, el: HTMLElement) => {
    const rect = el.getBoundingClientRect();
    return rangeStart + Math.floor((clientX - rect.left) / px) * DAY;
  };
  const update = (d: Drag) => {
    const dx = d.clientX - d.originX + ((d.scroller?.scrollLeft ?? 0) - d.originScroll);
    if (Math.abs(dx) > 3) d.moved = true;
    // Nearest day boundary, crossing at 50% of a column.
    const days = Math.round(dx / px);
    let next: Span;
    if (d.mode === "move")
      next = { start: d.span.start + days * DAY, end: d.span.end + days * DAY };
    else if (d.mode === "start")
      next = { start: Math.min(d.span.start + days * DAY, d.span.end), end: d.span.end };
    else next = { start: d.span.start, end: Math.max(d.span.end + days * DAY, d.span.start) };
    const prev = draftRef.current;
    if (!prev || prev.start !== next.start || prev.end !== next.end) setDraft(next);
    if (!snapLive) setFreeX(dx - days * px);
  };
  const stopAutoScroll = () => {
    cancelAnimationFrame(autoScroll.current);
    autoScroll.current = 0;
  };
  const tick = () => {
    const d = drag.current;
    const el = d?.scroller;
    if (!d || !el) return stopAutoScroll();
    const rect = el.getBoundingClientRect();
    const left = rect.left + LEFT; // the frozen column covers the first 256px
    const ramp = (dist: number) => Math.min(1, Math.max(0, (EDGE - dist) / EDGE)) * EDGE_SPEED;
    const v = ramp(d.clientX - left) > 0 ? -ramp(d.clientX - left) : ramp(rect.right - d.clientX);
    if (!v) return stopAutoScroll();
    el.scrollLeft = Math.round(el.scrollLeft + v);
    update(d);
    autoScroll.current = requestAnimationFrame(tick);
  };
  const begin = (e: ReactPointerEvent, mode: Drag["mode"]) => {
    if (!canEdit || !span || e.button !== 0) return;
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    grab.current++;
    const scroller = scrollRef.current;
    drag.current = {
      mode,
      originX: e.clientX,
      originScroll: scroller?.scrollLeft ?? 0,
      scroller,
      clientX: e.clientX,
      span,
      moved: false,
    };
  };
  const onMove = (e: ReactPointerEvent) => {
    const d = drag.current;
    if (!d) return;
    d.clientX = e.clientX;
    update(d);
    if (d.moved && !autoScroll.current) autoScroll.current = requestAnimationFrame(tick);
  };
  const end = (e: ReactPointerEvent) => {
    const d = drag.current;
    drag.current = null;
    stopAutoScroll();
    if (!d) return;
    if (!d.moved) {
      setDraft(null);
      setFreeX(null);
      if (d.mode === "move") onOpen();
      return;
    }
    const final = draftRef.current;
    if (!snapLive && freeX && barRef.current) {
      // Quarter: settle to the day in 120ms.
      barRef.current.animate([{ translate: `${freeX}px 0` }, { translate: "0 0" }], {
        duration: DURATION.quick,
        easing: EASE_CSS,
      });
    }
    setFreeX(null);
    if (final && (final.start !== d.span.start || final.end !== d.span.end)) {
      // The draft holds until the save settles, so the bar never flashes back.
      const mine = grab.current;
      void Promise.resolve(save(final, d.mode)).finally(() => {
        if (grab.current === mine) setDraft(null);
      });
    } else setDraft(null);
    (e.currentTarget as HTMLElement).releasePointerCapture?.(e.pointerId);
  };
  const cancel = () => {
    const d = drag.current;
    drag.current = null;
    stopAutoScroll();
    const cur = draftRef.current;
    if (d && cur) cancelFrom.current = xOf(cur.start) - xOf(d.span.start) + (freeX ?? 0);
    setDraft(null);
    setFreeX(null);
  };
  // Esc / pointercancel: the bar returns from where it was dropped, animated
  // from the same frame it re-renders at the original dates (no flash).
  useLayoutEffect(() => {
    const from = cancelFrom.current;
    if (from == null || draft) return;
    cancelFrom.current = null;
    if (from && !reduced())
      barRef.current?.animate([{ translate: `${from}px 0` }, { translate: "0 0" }], {
        duration: DURATION.base,
        easing: EASE_CSS,
      });
  }, [draft]);
  useEffect(
    () => () => {
      cancelAnimationFrame(autoScroll.current);
    },
    [],
  );
  useEffect(() => {
    if (!draft) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && drag.current && cancel();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  /** Moving a bar keeps a missing date missing; pulling that edge sets it. */
  const save = (next: Span, mode: Drag["mode"]) => {
    const keep = (edge: "start" | "end") => span?.missing === edge && mode !== edge;
    return onSchedule(
      keep("start") ? null : isoDay(next.start),
      keep("end") ? null : isoDay(next.end),
    );
  };
  const nudge = (startDays: number, endDays: number) => {
    if (!span || !canEdit) return;
    const next = {
      start: span.start + startDays * DAY,
      end: Math.max(span.end + endDays * DAY, span.start + startDays * DAY),
    };
    void save(next, startDays ? "move" : "end");
  };

  const label = `${itemIdentifier(c, config.projectOwner)} ${c.title}`.trim();
  const barLeft = shown ? xOf(shown.start) : 0;
  const barWidth = shown ? Math.max(px, xOf(shown.end + DAY) - xOf(shown.start)) : 0;
  const fits = barWidth > Math.min(220, c.title.length * 6.5 + 16);

  return (
    <div
      className={cn("group/row flex h-10 items-center", current && "bg-accent")}
      style={{ contentVisibility: "auto", containIntrinsicSize: `auto ${ROW}px` }}
    >
      <div
        className={cn(
          "sticky left-0 z-20 flex h-full w-64 shrink-0 items-center gap-2 bg-background pr-3 pl-4 group-hover/row:bg-muted",
          current && "bg-accent group-hover/row:bg-accent",
        )}
      >
        {status && (
          <ProjectStatusIcon
            field={status}
            optionId={sv?.kind === "option" ? sv.optionId : undefined}
          />
        )}
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              data-item-link={item.id}
              tabIndex={focused ? 0 : -1}
              onFocus={onFocus}
              onClick={onOpen}
              onKeyDown={(e) => {
                if (e.key === "ArrowRight") {
                  e.preventDefault();
                  if (span) barRef.current?.focus();
                  else if (canEdit) setRangeOpen(true);
                }
              }}
              className="min-w-0 truncate text-left text-ui font-medium outline-none focus-visible:underline"
            >
              {c.title}
            </button>
          </TooltipTrigger>
          <TooltipContent>{label}</TooltipContent>
        </Tooltip>
      </div>
      {/* Pointer affordance for scheduling; the keyboard path is → on the row (date popover). */}
      {/* biome-ignore lint/a11y/noStaticElementInteractions: pointer-only track, keyboard path exists. */}
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: keyboard scheduling is → on the row. */}
      <div
        data-track
        className="relative h-full flex-1"
        onPointerMove={(e) => {
          if (span || !canEdit || drag.current || !onTrack(e)) return;
          const day = dayAt(e.clientX, e.currentTarget);
          if (ghost != null) setGhost(day);
          else {
            if (intent.current) clearTimeout(intent.current);
            intent.current = setTimeout(() => setGhost(day), 150);
          }
        }}
        onPointerLeave={() => {
          if (intent.current) clearTimeout(intent.current);
          setGhost(null);
        }}
        onClick={(e) => {
          if (span || !canEdit || ghost == null || !onTrack(e)) return;
          const day = dayAt(e.clientX, e.currentTarget);
          void onSchedule(isoDay(day), isoDay(day + (defaultLength - 1) * DAY));
          setGhost(null);
        }}
      >
        {ghost != null && !span && (
          <span
            aria-hidden
            className="pointer-events-none absolute top-2 h-6 rounded-md border border-dashed border-foreground/20 motion-safe:animate-in motion-safe:fade-in-0 motion-safe:duration-120"
            style={{ left: xOf(ghost), width: defaultLength * px }}
          />
        )}
        {draft && span && (
          <span
            aria-hidden
            className="pointer-events-none absolute top-2 h-6 rounded-md border border-dashed border-foreground/20"
            style={{
              left: xOf(span.start),
              width: Math.max(px, xOf(span.end + DAY) - xOf(span.start)),
            }}
          />
        )}
        {!shown && canEdit && (
          <Popover open={rangeOpen} onOpenChange={setRangeOpen}>
            <PopoverTrigger asChild>
              <Button
                variant="ghost"
                size="xs"
                tabIndex={focused ? 0 : -1}
                aria-label={`Add dates to ${c.title}`}
                onClick={(e) => e.stopPropagation()}
                className="sticky top-2 mt-2 text-muted-foreground opacity-0 transition-opacity duration-120 group-hover/row:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100 [@media(hover:none)]:opacity-100"
                style={{ left: LEFT + 8 }}
              >
                <CalendarPlus data-icon="inline-start" />
                Add dates
              </Button>
            </PopoverTrigger>
            <PopoverContent align="start" className="w-auto p-0" aria-label="Schedule">
              <DateRangePicker
                start={null}
                end={null}
                onPick={(a, b) => {
                  void onSchedule(a, b);
                  setRangeOpen(false);
                }}
              />
            </PopoverContent>
          </Popover>
        )}
        {shown && (
          <Popover open={rangeOpen} onOpenChange={setRangeOpen}>
            <PopoverAnchor asChild>
              <button
                ref={barRef}
                type="button"
                aria-label={`${c.title}: ${
                  shown.missing === "start"
                    ? `due ${fmtDate(isoDay(shown.end))}`
                    : shown.missing === "end"
                      ? `starts ${fmtDate(isoDay(shown.start))}`
                      : `${fmtDate(isoDay(shown.start))} to ${fmtDate(isoDay(shown.end))}`
                }`}
                tabIndex={-1}
                onPointerDown={(e) => begin(e, "move")}
                onPointerMove={onMove}
                onPointerUp={end}
                onPointerCancel={cancel}
                onKeyDown={(e) => {
                  const step = e.shiftKey ? 7 : 1;
                  if (e.key === "Escape") {
                    e.preventDefault();
                    (
                      document.querySelector(`[data-item-link="${item.id}"]`) as HTMLElement | null
                    )?.focus();
                  } else if (e.key === "Enter") {
                    e.preventDefault();
                    if (canEdit) setRangeOpen(true);
                    else onOpen();
                  } else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
                    e.preventDefault();
                    const dir = e.key === "ArrowLeft" ? -1 : 1;
                    if (e.altKey) nudge(0, dir * step);
                    else nudge(dir * step, dir * step);
                  }
                }}
                className={cn(
                  "group/bar absolute top-2 flex h-6 items-center rounded-md text-left outline-none ring-1 ring-inset transition-[box-shadow] duration-120",
                  canEdit ? "cursor-grab active:cursor-grabbing" : "cursor-pointer",
                  "focus-visible:ring-2 focus-visible:ring-ring",
                )}
                style={{
                  left: barLeft,
                  width: barWidth,
                  translate: freeX ? `${freeX}px 0` : undefined,
                  backgroundColor: `color-mix(in oklab, ${opt} 18%, var(--color-bg))`,
                  ["--tw-ring-color" as string]: `color-mix(in oklab, ${opt} 40%, var(--color-border))`,
                }}
              >
                {canEdit && (
                  <>
                    <span
                      aria-hidden
                      onPointerDown={(e) => begin(e, "start")}
                      className="absolute -left-0.5 h-full w-2.5 cursor-ew-resize after:absolute after:left-0.5 after:top-1 after:h-4 after:w-1.5 after:rounded-sm after:bg-foreground/30 after:opacity-0 after:transition-opacity after:duration-120 group-hover/bar:after:opacity-100"
                    />
                    <span
                      aria-hidden
                      onPointerDown={(e) => begin(e, "end")}
                      className="absolute -right-0.5 h-full w-2.5 cursor-ew-resize after:absolute after:right-0.5 after:top-1 after:h-4 after:w-1.5 after:rounded-sm after:bg-foreground/30 after:opacity-0 after:transition-opacity after:duration-120 group-hover/bar:after:opacity-100"
                    />
                  </>
                )}
                {fits && (
                  <span className="truncate px-2 text-caption text-foreground">{c.title}</span>
                )}
              </button>
            </PopoverAnchor>
            <PopoverContent align="start" className="w-auto p-0" aria-label="Schedule">
              <DateRangePicker
                start={isoDay(shown.start)}
                end={isoDay(shown.end)}
                onPick={(a, b) => {
                  void onSchedule(a, b);
                  setRangeOpen(false);
                }}
                onClear={() => {
                  void onSchedule(null, null);
                  setRangeOpen(false);
                }}
              />
            </PopoverContent>
          </Popover>
        )}
        {!fits && shown && (
          <span
            className="pointer-events-none absolute top-2 flex h-6 items-center truncate pl-2 text-caption text-muted-foreground"
            style={{ left: barLeft + barWidth, maxWidth: 280 }}
          >
            {c.title}
          </span>
        )}
        {draft && (
          <span
            className="pointer-events-none absolute -top-5 z-30 rounded-md bg-foreground px-1.5 py-0.5 text-caption tabular-nums text-background shadow-md"
            style={{ left: barLeft }}
          >
            {fmtDate(isoDay(draft.start))} → {fmtDate(isoDay(draft.end))} ·{" "}
            {Math.round((draft.end - draft.start) / DAY) + 1} days
          </span>
        )}
      </div>
    </div>
  );
});
