/**
 * The project page container (docs/design/projects.md §3). Routes call this;
 * it owns data hooks and wires them into presentational pieces: header, view
 * tabs, toolbar, the List/Board/Roadmap/Overview canvas and the item panel.
 */
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate, useRouter } from "@tanstack/react-router";
import { AnimatePresence, motion as fx, useReducedMotion } from "framer-motion";
import {
  Archive,
  ArchiveRestore,
  ArrowUpToLine,
  CircleDot,
  Repeat2,
  SignalHigh,
  Tag,
  Trash2,
  UserRound,
} from "lucide-react";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Container } from "@/app/components/ui/Container";
import { FilterBar } from "@/app/components/ui/filter-bar";
import { Skeleton, SkeletonGroup } from "@/app/components/ui/skeleton";
import {
  BarAction,
  type BarNotice,
  FloatingActionBar,
} from "@/app/features/repo/components/BulkActionBar";
import { SelectionRoot, useSelection } from "@/app/features/repo/components/BulkSelection";
import { useKeybindings } from "@/app/hooks/useKeybindings";
import { useListNavigation } from "@/app/hooks/useListNavigation";
import { groupedHold, useStableList } from "@/app/hooks/useStableList";
import { cn } from "@/app/lib/cn";
import { useCanMutate } from "@/app/lib/connectivity";
import { DURATION, EASE, EASE_CSS } from "@/app/lib/motion";
import { openInNewTab } from "@/app/lib/tabActions";
import { useProjectViewPrefs } from "@/app/stores/projectViewPrefs";
import { Composer } from "./components/Composer";
import { EditorHost, type EditorRequest } from "./components/EditorHost";
import { buildProjectFilterFields } from "./components/filterFields";
import { GroupLead } from "./components/GroupLead";
import { ItemContextMenu, type ItemMenuActions } from "./components/ItemContextMenu";
import { ItemPanel, type ItemPanelActions } from "./components/ItemPanel";
import type { EditTarget, RowConfig } from "./components/ItemRow";
import {
  armMotion,
  flattenGroups,
  type ListApi,
  type ListMotion,
  ListView,
  newListMotion,
} from "./components/ListView";
import { ProjectHeader as Header } from "./components/ProjectHeader";
import { ProjectStates, useConfirm } from "./components/ProjectStates";
import { ProjectDisplayMenu, ProjectToolbar } from "./components/ProjectToolbar";
import { ViewTabs } from "./components/ViewTabs";
import * as api from "./data/api";
import {
  type CreateDestination,
  createItem,
  errorText,
  PartialCreate,
  patchContent,
  useArchiveItems,
  useConvertDraft,
  useMoveItem,
  useRemoveItems,
  useSetAssignees,
  useSetField,
  useSetLabels,
  useSetMilestone,
  useUpdateContent,
  useUpdateProject,
  useViewWrites,
  withValue,
} from "./data/mutations";
import { projectKeys, useProjectItems, useProjectMeta } from "./data/queries";
import type {
  Field,
  FieldValue,
  Item,
  ItemContent,
  Layout,
  OwnerKind,
  ProjectSummary,
} from "./data/types";
import { evaluate, formatFilter, parseFilter, pillsToTerms, termsToPills } from "./model/filter";
import { groupByKey, groupItems, type ItemGroup } from "./model/grouping";
import { type ProjectSearch, useProjectView } from "./useProjectView";

const BoardView = lazy(() =>
  import("./components/BoardView").then((m) => ({ default: m.BoardView })),
);
const RoadmapView = lazy(() =>
  import("./components/RoadmapView").then((m) => ({ default: m.RoadmapView })),
);
const Overview = lazy(() => import("./components/Overview").then((m) => ({ default: m.Overview })));
const ProjectSettingsDialog = lazy(() =>
  import("./components/ProjectSettings").then((m) => ({ default: m.ProjectSettingsDialog })),
);

/** The item page gets a properties sidebar from this page width. */
const ITEM_SIDEBAR_AT = 1000;

export function ProjectPage({
  kind,
  login,
  number,
  search,
}: {
  kind: OwnerKind;
  login: string;
  number: number;
  search: ProjectSearch;
}) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const router = useRouter();
  const reduced = !!useReducedMotion();
  const { canMutate, reason: offlineReason } = useCanMutate();
  const metaQuery = useProjectMeta(kind, login, number);
  const meta = metaQuery.data;
  const archived = !!search.archived;
  const itemsQuery = useProjectItems(meta?.id, false);
  const archivedQuery = useProjectItems(archived ? meta?.id : undefined, true);
  const items = archived ? archivedQuery.data?.items : itemsQuery.data?.items;
  const state = useProjectView(meta, items, search);
  const prefs = useProjectViewPrefs();
  const summary = qc.getQueryData<ProjectSummary>([
    "projects",
    "summary",
    projectKeys.meta(kind, login, number),
  ]);

  const change = useCallback(
    (patch: Partial<ProjectSearch>, replace = true) =>
      void navigate({
        to: ".",
        search: (prev: ProjectSearch) => ({ ...prev, ...patch }) as never,
        replace,
      }),
    [navigate],
  );

  // Remember the last view per project (§1).
  useEffect(() => {
    if (meta && search.view) prefs.setLastView(meta.id, search.view);
  }, [meta, search.view, prefs.setLastView]);

  const canEdit = !!meta?.viewerCanUpdate && !archived;
  // The Archived list can't be edited, but its items can be restored (#84).
  const canRestore = !!meta?.viewerCanUpdate && archived;
  const readOnlyReason =
    meta && !meta.viewerCanUpdate
      ? `You can view this project. Ask an admin of ${meta.owner.login} for write access to edit it.`
      : null;

  // ─── Layout: dock the panel beside the canvas when there's room ──────────
  const pageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = pageRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => {
      const w = e!.contentRect.width;
      setWidth(w);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const overlayWidth = Math.round(Math.min(720, width * 0.88));
  const chromeRef = useRef<HTMLDivElement>(null);
  const [chromeHeight, setChromeHeight] = useState(0);
  useEffect(() => {
    const el = chromeRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) =>
      setChromeHeight(Math.round(e!.borderBoxSize[0]?.blockSize ?? e!.contentRect.height)),
    );
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // Peek fills a phone; elsewhere it overlays the canvas from the right.
  const peekFull = width <= 640;

  // ─── Stable order: hold background moves while pointing (§11) ────────────
  const holdStrategy = useMemo(() => groupedHold<Item, ItemGroup>((i) => i.id), []);
  const stable = useStableList(state?.groups ?? [], {
    key: (g) => g.key,
    strategy: holdStrategy,
    resetKey: `${state?.prefKey}|${state ? groupByKey(state.groupBy) : ""}|${state?.filter}|${search.q}|${JSON.stringify(state?.sort)}|${archived}`,
  });
  const groups = stable.items;
  // Own actions arm the list's motion; background updates apply without it (§11).
  const motion = useRef<ListMotion>(newListMotion());
  const arm = useCallback(
    (ids: Iterable<string> = [], ms?: number) => armMotion(motion.current, ids, ms),
    [],
  );
  const listApi = useRef<ListApi | null>(null);
  /** Fade rows out (120ms) before they leave, so the close-up reads as one motion. */
  const fadeOut = useCallback(
    async (ids: string[]) => {
      if (reduced) return;
      const nodes = ids
        .map((id) =>
          document.querySelector<HTMLElement>(
            `[data-entry="${CSS.escape(id)}"], [data-card][data-item-row="${CSS.escape(id)}"]`,
          ),
        )
        .filter((n): n is HTMLElement => !!n);
      await Promise.all(
        nodes.map((n) =>
          n
            .animate([{ opacity: 1 }, { opacity: 0 }], {
              duration: DURATION.quick,
              easing: EASE_CSS,
              fill: "forwards",
            })
            .finished.catch(() => {}),
        ),
      );
    },
    [reduced],
  );

  // ─── Focus, panel, departures ────────────────────────────────────────────
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const [departing, setDeparting] = useState<Map<string, string>>(new Map());
  const departUndo = useRef(new Map<string, () => Promise<void>>());
  const [selectedKeys, setSelectedKeys] = useState<ReadonlySet<number>>(new Set());
  // ?item= is the item's own page (in history: Back returns to the view);
  // Space peeks without touching history.
  const [peekId, setPeekId] = useState<string | null>(null);
  const itemMode: "page" | "peek" = search.item ? "page" : "peek";
  const panelItemId = search.item ?? peekId;
  const pushedPage = useRef(false);
  const allVisible = useMemo(() => groups.flatMap((g) => g.items), [groups]);
  const panelItem = panelItemId
    ? (allVisible.find((i) => i.id === panelItemId) ??
      items?.find((i) => i.id === panelItemId) ??
      null)
    : null;
  const titleRef = useRef<HTMLHeadingElement>(null);
  const originRef = useRef<string | null>(null);

  const openItem = useCallback(
    (item: Item) => {
      originRef.current = item.id;
      setFocusedId(item.id);
      setPeekId(null);
      pushedPage.current = true;
      change({ item: item.id }, false);
      requestAnimationFrame(() => titleRef.current?.focus({ preventScroll: true }));
    },
    [change],
  );
  const togglePeek = useCallback((item: Item) => {
    originRef.current = item.id;
    setFocusedId(item.id);
    setPeekId((p) => (p === item.id ? null : item.id));
  }, []);
  const closePanel = useCallback(() => {
    const origin = originRef.current ?? panelItemId;
    if (peekId) setPeekId(null);
    else if (pushedPage.current) {
      // Opened from the view: Back restores it (scroll, focus) exactly.
      pushedPage.current = false;
      router.history.back();
    } else change({ item: undefined });
    // Focus returns to the origin when the close starts (§11).
    requestAnimationFrame(() => {
      const el = document.querySelector<HTMLElement>(
        `[data-item-link="${CSS.escape(origin ?? "")}"]`,
      );
      el?.focus({ preventScroll: true });
    });
  }, [change, panelItemId, peekId, router]);

  // ─── Writes ──────────────────────────────────────────────────────────────
  const [notice, setNotice] = useState<BarNotice | null>(null);
  const notify = useCallback((n: Omit<BarNotice, "id">) => setNotice({ ...n, id: Date.now() }), []);
  const setField = useSetField(meta?.id);
  const moveItem = useMoveItem(meta?.id);
  const archiveItems = useArchiveItems(meta?.id);
  const removeItems = useRemoveItems(meta?.id);
  const convertDraft = useConvertDraft(meta?.id);
  const updateContent = useUpdateContent();
  const setAssignees = useSetAssignees();
  const setLabels = useSetLabels();
  const setMilestone = useSetMilestone();
  const metaKey = useMemo(() => projectKeys.meta(kind, login, number), [kind, login, number]);
  const viewWrites = useViewWrites(metaKey, meta?.id);
  const updateProject = useUpdateProject(metaKey, meta?.id);

  /** Field edit with the departure hold / FLIP choreography (§11). */
  const applyField = useCallback(
    async (
      targets: Item[],
      field: Field,
      value: FieldValue | null,
      opts: { silent?: boolean } = {},
    ) => {
      if (!state || !targets.length) return;
      const terms = parseFilter(state.filter);
      const viewer = null;
      const leaving: string[] = [];
      const moving: string[] = [];
      for (const item of targets) {
        const next = withValue(item, field.id, value);
        const stays = !terms.length || evaluate(state.schema, next, terms, viewer) !== false;
        const before = groupItems(state.schema, [item], state.groupBy).find(
          (g) => g.items.length,
        )?.key;
        const after = groupItems(state.schema, [next], state.groupBy).find(
          (g) => g.items.length,
        )?.key;
        if (!stays) leaving.push(item.id);
        else if (before !== after) {
          const destMounted = !!document.querySelector(
            `[data-entry="h:${CSS.escape(after ?? "")}"]`,
          );
          if (destMounted && after && !state.pref.collapsed.includes(after)) moving.push(item.id);
          else leaving.push(item.id);
        }
      }
      if (leaving.length) {
        const destName = (it: Item) => {
          const next = withValue(it, field.id, value);
          const g = groupItems(state.schema, [next], state.groupBy).find((x) => x.items.length);
          return g ? `Moved to ${g.label}` : "Not in view";
        };
        setDeparting((m) => {
          const n = new Map(m);
          for (const t of targets)
            if (leaving.includes(t.id)) {
              const stays =
                !terms.length ||
                evaluate(state.schema, withValue(t, field.id, value), terms, viewer) !== false;
              n.set(t.id, stays ? destName(t) : "Not in view");
            }
          return n;
        });
        stable.pin(leaving);
      }
      if (moving.length) {
        arm(moving);
        stable.commit(moving);
      }
      try {
        const undo = await setField(
          targets.map((t) => t.id),
          field,
          value,
        );
        if (undo) for (const id of leaving) departUndo.current.set(id, undo);
        if (targets.length > 1 && !opts.silent)
          notify({
            tone: "success",
            message: `${field.name} set on ${targets.length} items`,
            action: undo ? { label: "Undo", run: () => void undo(), needsWrite: true } : undefined,
          });
      } catch (e) {
        setDeparting((m) => {
          const n = new Map(m);
          for (const id of leaving) n.delete(id);
          return n;
        });
        stable.unpin(leaving);
        notify({
          tone: "error",
          message: e instanceof Error ? e.message : `Couldn't update ${field.name}`,
          action: {
            label: "Retry",
            run: () => void applyField(targets, field, value, opts),
            needsWrite: true,
          },
        });
      }
    },
    [state, setField, notify, stable, arm],
  );

  // Departure release: once focus, selection and the panel leave a held row (§11).
  // Rows already fading out: a re-run of the release effect mustn't restart them.
  const releasing = useRef(new Set<string>());
  // The release finishes after the fade, so it reads the hold's latest state.
  const stableRef = useRef(stable);
  stableRef.current = stable;
  const releaseDepartures = useCallback(
    (keepIds: Set<string>) => {
      if (!departing.size) return;
      const gone = [...departing.keys()].filter(
        (id) => !keepIds.has(id) && !releasing.current.has(id),
      );
      if (!gone.length) return;
      for (const id of gone) releasing.current.add(id);
      const tags = gone.map((id) => departing.get(id)!);
      const undos = [
        ...new Set(
          gone.map((id) => departUndo.current.get(id)).filter((u): u is () => Promise<void> => !!u),
        ),
      ];
      for (const id of gone) departUndo.current.delete(id);
      // Fade (120ms), then close up (160ms FLIP of the rows below), then the notice.
      void fadeOut(gone).then(() => {
        arm();
        setDeparting((m) => {
          const n = new Map(m);
          for (const id of gone) n.delete(id);
          return n;
        });
        stableRef.current.unpin(gone);
        for (const id of gone) releasing.current.delete(id);
        const out = tags.filter((t) => t === "Not in view").length;
        const allOut = out === gone.length;
        notify({
          tone: "success",
          message:
            gone.length > 1
              ? allOut
                ? `${gone.length} moved out of this view`
                : `${gone.length} moved`
              : allOut
                ? "Moved out of this view"
                : tags[0]!,
          action: allOut
            ? undos.length
              ? {
                  label: "Undo",
                  needsWrite: true,
                  run: () => {
                    arm([], 4000);
                    for (const u of undos) void u();
                  },
                }
              : undefined
            : {
                label: "Show",
                run: () => {
                  setFocusedId(gone[0]!);
                  listApi.current?.scrollToKey(gone[0]!);
                },
              },
        });
      });
    },
    [departing, notify, fadeOut, arm],
  );
  useEffect(() => {
    const keep = new Set<string>();
    if (focusedId) keep.add(focusedId);
    if (panelItemId) keep.add(panelItemId);
    // A bulk edit holds every selected row; they leave together when the selection clears.
    if (selectedKeys.size) for (const i of allVisible) if (selectedKeys.has(i.key)) keep.add(i.id);
    releaseDepartures(keep);
  }, [focusedId, panelItemId, selectedKeys, allVisible, releaseDepartures]);

  // ─── Composer (§5.6) ─────────────────────────────────────────────────────
  const [composer, setComposer] = useState<{ group: string } | null>(null);
  const [destination, setDestination] = useState<CreateDestination>({ kind: "draft" });
  useEffect(() => {
    if (meta?.linkedRepositories.length === 1)
      setDestination({ kind: "issue", repo: meta.linkedRepositories[0]!.nameWithOwner });
  }, [meta?.linkedRepositories]);
  const [pending, setPending] = useState<Set<string>>(new Set());
  const create = useCallback(
    async (
      group: ItemGroup | null,
      title: string,
      dest: CreateDestination,
      open: boolean,
      resume?: PartialCreate["progress"],
    ) => {
      if (!meta || !state) return;
      const values: { field: Field; value: FieldValue }[] = [];
      if (group?.value && group.value.kind !== "clear") {
        const f = state.schema.byId.get(group.value.fieldId);
        if (f)
          values.push({
            field: f,
            value:
              group.value.kind === "option"
                ? { kind: "option", optionId: group.value.optionId }
                : { kind: "iteration", iterationId: group.value.iterationId },
          });
      }
      const manual = !state.sort;
      // The item displayed just above the composer: the one before the group's first.
      const flat = state.items;
      const firstInGroup = group?.items[0];
      const idx = firstInGroup ? flat.findIndex((i) => i.id === firstInGroup.id) : -1;
      const afterId = manual ? (idx > 0 ? flat[idx - 1]!.id : null) : undefined;
      const tempId = `pending:${Date.now()}`;
      setPending((p) => new Set(p).add(tempId));
      // The new row enters (opacity + 4px) and rows below make room (§11).
      arm([], 6000);
      try {
        const id = await createItem(qc, {
          projectId: meta.id,
          title,
          destination: dest,
          values,
          afterId,
          resume,
        });
        if (id) {
          if (open) {
            const created = qc
              .getQueryData<{ items: Item[] }>(projectKeys.items(meta.id))
              ?.items.find((i) => i.id === id);
            if (created) openItem(created);
          }
        }
      } catch (e) {
        if (e instanceof PartialCreate)
          notify({
            tone: "error",
            message: e.message,
            detail: title,
            action: {
              label: "Retry",
              run: () => void create(group, title, dest, open, e.progress),
              needsWrite: true,
            },
          });
        else
          notify({
            tone: "error",
            message: errorText(e, "Couldn't create the item"),
            detail: title,
            action: {
              label: "Retry",
              run: () => void create(group, title, dest, open),
              needsWrite: true,
            },
          });
      } finally {
        setPending((p) => {
          const n = new Set(p);
          n.delete(tempId);
          return n;
        });
      }
    },
    [meta, state, qc, notify, openItem, arm],
  );
  const firstGroupKey = groups.find((g) => g.value)?.key ?? groups[0]?.key ?? null;
  // An empty view (e.g. a new project) opens straight into the composer (§2, §9).
  const isEmpty = !!itemsQuery.data?.complete && !!state && state.items.length === 0;
  // Once per view: closing it leaves the empty state, it doesn't reopen.
  const autoComposed = useRef<string | null>(null);
  const composerViewKey = state?.prefKey ?? null;
  useEffect(() => {
    if (
      isEmpty &&
      canEdit &&
      !archived &&
      !state?.filter &&
      !search.q &&
      !composer &&
      firstGroupKey &&
      autoComposed.current !== composerViewKey
    ) {
      autoComposed.current = composerViewKey;
      setComposer({ group: firstGroupKey });
    }
  }, [
    isEmpty,
    canEdit,
    archived,
    state?.filter,
    search.q,
    composer,
    firstGroupKey,
    composerViewKey,
  ]);
  const startComposer = useCallback(
    (group?: ItemGroup) => {
      if (!canEdit) return;
      const key =
        group?.key ??
        groups.find(
          (g) => g.key === groups.find((x) => x.items.some((i) => i.id === focusedId))?.key,
        )?.key ??
        firstGroupKey;
      if (key) {
        if (state) prefs.toggle(state.prefKey, "collapsed", [key], false);
        setComposer({ group: key });
      }
    },
    [canEdit, groups, focusedId, firstGroupKey, state, prefs],
  );

  // Context-menu verbs; a ref so memoized rows don't re-render when they change.
  const menuActionsRef = useRef<ItemMenuActions>(null as unknown as ItemMenuActions);

  // ─── Editor host ─────────────────────────────────────────────────────────
  const [editor, setEditor] = useState<EditorRequest | null>(null);
  const selection = useRef<ReadonlySet<number>>(new Set());
  const targetsFor = useCallback(
    (item: Item | null) => {
      const sel = selection.current;
      if (sel.size && (!item || sel.has(item.key))) return allVisible.filter((i) => sel.has(i.key));
      return item ? [item] : [];
    },
    [allVisible],
  );
  const onEdit = useCallback(
    (item: Item, target: EditTarget, anchor: HTMLElement) => {
      setEditor({ items: targetsFor(item), target, rect: anchor.getBoundingClientRect() });
    },
    [targetsFor],
  );
  const editFocused = useCallback(
    (target: EditTarget) => {
      if (!canEdit || !state) return;
      const item = allVisible.find((i) => i.id === focusedId) ?? null;
      const targets = targetsFor(item);
      if (!targets.length) return;
      const row = document.querySelector<HTMLElement>(
        `[data-item-row="${CSS.escape(targets[0]!.id)}"]`,
      );
      const rect =
        row?.getBoundingClientRect() ??
        new DOMRect(window.innerWidth / 2, window.innerHeight / 3, 1, 1);
      setEditor({
        items: targets,
        target,
        rect: new DOMRect(rect.left + 40, rect.top, 120, rect.height),
      });
    },
    [canEdit, state, allVisible, focusedId, targetsFor],
  );

  // ─── Keyboard (§12) ──────────────────────────────────────────────────────
  const entries = useMemo(
    () =>
      state
        ? flattenGroups(
            groups,
            state.groupBy.kind !== "none",
            new Set(state.pref.collapsed),
            state.showEmpty,
            composer?.group ?? null,
          )
        : [],
    [state, groups, composer],
  );
  const itemOrder = useMemo(
    () => entries.flatMap((e) => (e.type === "item" ? [e.item] : [])),
    [entries],
  );
  const moveFocus = useCallback(
    (dir: 1 | -1) => {
      if (!itemOrder.length) return;
      const at = itemOrder.findIndex((i) => i.id === (panelItemId ?? focusedId));
      const next =
        itemOrder[
          at < 0
            ? dir === 1
              ? 0
              : itemOrder.length - 1
            : Math.min(itemOrder.length - 1, Math.max(0, at + dir))
        ]!;
      setFocusedId(next.id);
      if (search.item) change({ item: next.id });
      else if (peekId) setPeekId(next.id);
      // Focus stays where it was: in the panel (on the new title) or on the row.
      const inPanel =
        !!document.activeElement?.closest("[data-item-panel]") ||
        document.activeElement === document.body;
      requestAnimationFrame(() => {
        const el = document.querySelector<HTMLElement>(`[data-item-link="${CSS.escape(next.id)}"]`);
        if (el) el.closest("[data-entry]")?.scrollIntoView({ block: "nearest" });
        else listApi.current?.scrollToKey(next.id); // not mounted (virtualized)
        requestAnimationFrame(() => {
          if (panelItemId && inPanel) titleRef.current?.focus({ preventScroll: true });
          else if (!panelItemId)
            document
              .querySelector<HTMLElement>(`[data-item-link="${CSS.escape(next.id)}"]`)
              ?.focus({ preventScroll: true });
        });
      });
    },
    [itemOrder, panelItemId, focusedId, change, search.item, peekId],
  );
  const listController = useMemo(() => ({ move: moveFocus }), [moveFocus]);
  useListNavigation(
    !!state && !state.isOverview && state.layout !== "BOARD_LAYOUT",
    listController,
  );

  const focusedItem = allVisible.find((i) => i.id === focusedId) ?? null;
  // biome-ignore lint/correctness/useExhaustiveDependencies: reorder reads current state through these deps.
  const shortcuts = useMemo(() => {
    if (!state) return {};
    const m: Record<string, () => void> = {
      c: () => startComposer(),
      "/": () => document.querySelector<HTMLInputElement>("[data-project-search]")?.focus(),
      space: () => {
        if (!focusedItem) return;
        togglePeek(focusedItem);
      },
      "⌘,": () => setSettingsOpen(true),
      f: () => document.querySelector<HTMLElement>("[data-filter-trigger]")?.click(),
      "g 0": () => change({ view: "overview", item: undefined }, false),
    };
    state.view &&
      meta?.views.slice(0, 9).forEach((v, i) => {
        m[`g ${i + 1}`] = () =>
          change(
            { view: String(v.number), item: undefined, f: undefined, fields: undefined },
            false,
          );
      });
    if (state.schema.status)
      m.s = () => editFocused({ kind: "field", fieldId: state.schema.status!.id });
    if (state.schema.priority)
      m.p = () => editFocused({ kind: "field", fieldId: state.schema.priority!.id });
    if (state.schema.iteration)
      m.i = () => editFocused({ kind: "field", fieldId: state.schema.iteration!.id });
    m.a = () => editFocused({ kind: "assignees" });
    // Move to…: the grouping field's picker (its group or lane).
    if (state.groupBy.kind === "field") {
      const groupField = state.groupBy.fieldId;
      m.m = () => editFocused({ kind: "field", fieldId: groupField });
    }
    m.l = () => editFocused({ kind: "labels" });
    if (state.targetFieldId)
      m.d = () => editFocused({ kind: "field", fieldId: state.targetFieldId! });
    if (state.sumFieldId) m.e = () => editFocused({ kind: "field", fieldId: state.sumFieldId! });
    if (!state.sort && canEdit && state.layout === "TABLE_LAYOUT") {
      m["alt+arrowup"] = () => focusedItem && void reorder(focusedItem, -1);
      m["alt+arrowdown"] = () => focusedItem && void reorder(focusedItem, 1);
    }
    // On an item's page, view-level keys (compose, search, filter) wait for the view.
    if (search.item) for (const k of ["c", "/", "f", "m"]) delete m[k];
    return m;
  }, [
    search.item,
    state,
    meta?.views,
    focusedItem,
    panelItemId,
    change,
    openItem,
    startComposer,
    editFocused,
    canEdit,
  ]);
  useKeybindings(shortcuts);

  // Escape closes the panel (innermost layer first: inputs/pickers handle it themselves).
  useEffect(() => {
    if (!panelItemId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      const t = e.target as HTMLElement;
      if (
        t.closest(
          "input, textarea, [role=dialog], [role=menu], [role=listbox], [data-radix-popper-content-wrapper]",
        )
      )
        return;
      if (document.querySelector("[data-bulk-bar]") && selection.current.size) return;
      closePanel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [panelItemId, closePanel]);

  async function reorder(item: Item, dir: 1 | -1) {
    if (!state) return;
    const group = groups.find((g) => g.items.some((i) => i.id === item.id));
    if (!group) return;
    const idx = group.items.findIndex((i) => i.id === item.id);
    const target = group.items[idx + dir];
    if (!target) return;
    // Place after the item that will be above it.
    const afterId =
      dir === -1 ? (group.items[idx - 2]?.id ?? prevOutside(group, idx - 1)) : target.id;
    arm([item.id, target.id]);
    try {
      await moveItem(item.id, afterId);
      stable.commit([item.id]);
    } catch (e) {
      notify({ tone: "error", message: e instanceof Error ? e.message : "Couldn't move the item" });
    }
  }
  function prevOutside(group: ItemGroup, idx: number) {
    const flat = state!.items;
    const at = flat.findIndex((i) => i.id === group.items[idx]?.id);
    return at > 0 ? flat[at - 1]!.id : null;
  }

  // ─── Settings, confirmations ─────────────────────────────────────────────
  const [settingsOpen, setSettingsOpen] = useState(false);
  const { confirm: ask, dialog: confirmDialog } = useConfirm();

  // ─── Filters: pills ⇄ the GitHub filter string ───────────────────────────
  const viewSchema = state?.schema;
  const filterFields = useMemo(
    () => (viewSchema ? buildProjectFilterFields(viewSchema, itemsQuery.data?.items ?? []) : []),
    [viewSchema, itemsQuery.data?.items],
  );
  const { pills, rest } = useMemo(() => termsToPills(parseFilter(state?.filter)), [state?.filter]);
  const setPills = (next: typeof pills) => {
    const f = formatFilter([...pillsToTerms(next), ...rest]);
    change({ f, item: undefined });
  };

  // ─── Rendering ───────────────────────────────────────────────────────────
  const loadingCaption =
    !archived && itemsQuery.data && !itemsQuery.data.complete
      ? `Loading ${itemsQuery.data.items.length.toLocaleString()} of ${itemsQuery.data.totalCount.toLocaleString()}`
      : state?.membershipPending
        ? "Applying filter…"
        : null;
  const visibleKeys = useMemo(
    () => allVisible.filter((i) => i.content.type !== "Redacted").map((i) => i.key),
    [allVisible],
  );
  // Only drafts in view (no repo#n to show): the ID column drops out entirely.
  const idWidth = useMemo(() => {
    if (!allVisible.some((i) => i.content.number != null)) return 0;
    let max = 4;
    for (const i of allVisible.slice(0, 400)) {
      const c = i.content;
      const len =
        c.type === "DraftIssue"
          ? 6
          : c.repository && c.number != null
            ? (c.repository.owner.toLowerCase() === login.toLowerCase()
                ? c.repository.name.length
                : c.repository.nameWithOwner.length) +
              String(c.number).length +
              1
            : 0;
      max = Math.max(max, len);
    }
    return Math.round(Math.min(160, 16 + max * 7.2));
  }, [allVisible, login]);

  const rowConfig: RowConfig | null = useMemo(() => {
    if (!state || !meta) return null;
    const visible = new Set(state.visibleFieldIds);
    const shows = (type: string) =>
      state.schema.fields.some((f) => f.dataType === type && visible.has(f.id));
    const chipFields = state.schema.custom.filter(
      (f) =>
        visible.has(f.id) && f.id !== state.schema.status?.id && f.id !== state.schema.priority?.id,
    );
    return {
      schema: state.schema,
      projectOwner: meta.owner.login,
      showPriority: !!state.schema.priority && visible.has(state.schema.priority.id),
      showIds: idWidth > 0,
      chipFields,
      showLabels: shows("LABELS"),
      showAssignees: shows("ASSIGNEES") || !state.visibleFieldIds.length,
      showLinkedPrs: shows("LINKED_PULL_REQUESTS"),
      showSubIssues: shows("SUB_ISSUES_PROGRESS"),
      canEdit,
      itemSearch: (id) => ({ ...search, item: id }),
      onOpen: (item) => openItem(item),
      onFocusItem: setFocusedId,
      onEdit,
      menu: (item, node) => (
        <ItemContextMenu
          item={item}
          schema={state.schema}
          canEdit={canEdit}
          manualOrder={!state.sort}
          actions={menuActionsRef.current}
        >
          {node}
        </ItemContextMenu>
      ),
    };
  }, [state, meta, canEdit, search, openItem, onEdit, idWidth]);

  // A timeline isn't usable at phone width: the Roadmap renders as the List
  // with a Start → Target chip per row (§3).
  const phoneRoadmap = state?.layout === "ROADMAP_LAYOUT" && width <= 640;
  const phoneRoadmapConfig = useMemo(
    () =>
      phoneRoadmap && rowConfig && state
        ? {
            ...rowConfig,
            dateRange: {
              start: (state.startFieldId && state.schema.byId.get(state.startFieldId)) || null,
              target: (state.targetFieldId && state.schema.byId.get(state.targetFieldId)) || null,
            },
          }
        : null,
    [phoneRoadmap, rowConfig, state],
  );

  const sumLabel = useCallback(
    (g: ItemGroup) => {
      if (!state?.sumFieldId) return null;
      const f = state.schema.byId.get(state.sumFieldId);
      if (!f) return null;
      let total = 0;
      let any = false;
      for (const i of g.items) {
        const v = i.values[f.id];
        if (v?.kind === "number") {
          total += v.number;
          any = true;
        }
      }
      return any
        ? `${Number.isInteger(total) ? total : total.toFixed(1)} ${f.name.toLowerCase() === "estimate" ? "pts" : f.name.toLowerCase()}`
        : null;
    },
    [state],
  );

  // biome-ignore lint/correctness/useExhaustiveDependencies: archive/remove helpers read current state through these deps.
  const panelActions: ItemPanelActions = useMemo(
    () => ({
      setField: (targets, field, value) => void applyField(targets, field, value, { silent: true }),
      updateContent: (content, patch) =>
        void updateContent(content, patch).catch((e) =>
          notify({ tone: "error", message: e.message }),
        ),
      setAssignees: (content, next) =>
        void setAssignees(content, next).catch((e) =>
          notify({ tone: "error", message: e.message }),
        ),
      setLabels: (content, next) =>
        void setLabels(content, next).catch((e) => notify({ tone: "error", message: e.message })),
      setMilestone: (content, next) =>
        void setMilestone(content, next).catch((e) =>
          notify({ tone: "error", message: e.message }),
        ),
      convertDraft: (item, repoId) =>
        void convertDraft(item.id, repoId).then(
          () => notify({ tone: "success", message: "Converted to an issue" }),
          (e) => notify({ tone: "error", message: errorText(e, "Couldn't convert the draft") }),
        ),
      archive: (item) => void archiveSelected([item]),
      restore: canRestore ? (item) => void restoreSelected([item]) : undefined,
      remove: (item) => void removeSelected([item]),
      move: (item, where) =>
        void moveItem(item.id, where === "top" ? null : (state?.items.at(-1)?.id ?? null)).catch(
          (e) => notify({ tone: "error", message: e.message }),
        ),
      addSubIssue: (parent, child) =>
        void (async () => {
          try {
            const childId =
              "id" in child
                ? child.id
                : await api.createIssue(parent.repository!.nameWithOwner, child.title);
            await api.addSubIssue(parent.id!, childId);
            await qc.invalidateQueries({ queryKey: projectKeys.detail(parent.id!) });
            patchContent(qc, parent.id!, (c) => ({
              ...c,
              subIssues: {
                total: (c.subIssues?.total ?? 0) + 1,
                completed: c.subIssues?.completed ?? 0,
              },
            }));
          } catch (e) {
            notify({ tone: "error", message: errorText(e, "Couldn't add the sub-issue") });
          }
        })(),
      removeSubIssue: (parent, childId) =>
        void api.removeSubIssue(parent.id!, childId).then(
          () => qc.invalidateQueries({ queryKey: projectKeys.detail(parent.id!) }),
          (e) => notify({ tone: "error", message: errorText(e, "Couldn't remove the sub-issue") }),
        ),
      addBlockedBy: (issue, blocker) =>
        void api.addBlockedBy(issue.id!, blocker).then(
          () => qc.invalidateQueries({ queryKey: projectKeys.detail(issue.id!) }),
          (e) => notify({ tone: "error", message: errorText(e, "Couldn't add the dependency") }),
        ),
      removeBlockedBy: (issue, blocker) =>
        void api.removeBlockedBy(issue.id!, blocker).then(
          () => qc.invalidateQueries({ queryKey: projectKeys.detail(issue.id!) }),
          (e) => notify({ tone: "error", message: errorText(e, "Couldn't remove the dependency") }),
        ),
      copyLink: (item) =>
        void navigator.clipboard.writeText(
          `${location.origin}${location.pathname}?item=${item.id}`,
        ),
      openFullPage: (item) => openItem(item),
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      applyField,
      updateContent,
      setAssignees,
      setLabels,
      setMilestone,
      convertDraft,
      moveItem,
      notify,
      qc,
      state,
    ],
  );

  menuActionsRef.current = {
    open: (item) => openItem(item),
    setField: (item, field, value) => void applyField([item], field, value),
    edit: onEdit,
    copyLink: panelActions.copyLink,
    move: panelActions.move,
    archive: (item) => void archiveSelected([item]),
    restore: canRestore ? (item) => void restoreSelected([item]) : undefined,
    openInNewTab: (item) => {
      const c = item.content;
      if (!c.repository || c.number == null) return;
      openInNewTab(
        `/${c.repository.nameWithOwner}/${c.type === "PullRequest" ? "pull" : "issues"}/${c.number}`,
      );
    },
    convert: (item, repositoryId) => panelActions.convertDraft(item, repositoryId),
    convertRepos: meta?.linkedRepositories ?? [],
    remove: async (item) => {
      if (item.content.type === "DraftIssue") {
        const ok = await ask({
          title: "Remove this draft?",
          body: "Drafts only exist in this project, so removing it deletes it.",
          action: "Remove draft",
          destructive: true,
        });
        if (!ok) return;
      }
      void removeSelected([item]);
    },
  };

  /** Move an item into a group (and swimlane band), optionally after another (§5.1, §5.2). */
  async function moveTo(
    item: Item,
    toGroup: ItemGroup,
    afterId: string | null | undefined,
    band?: ItemGroup | null,
  ) {
    if (!state) return;
    const groupValue = (g: ItemGroup): [Field, FieldValue | null] | null => {
      if (!g.value) return null;
      const f = state.schema.byId.get(g.value.fieldId);
      if (!f) return null;
      return [
        f,
        g.value.kind === "clear"
          ? null
          : g.value.kind === "option"
            ? { kind: "option", optionId: g.value.optionId }
            : { kind: "iteration", iterationId: g.value.iterationId },
      ];
    };
    // An own move: place it now even while the pointer holds the list.
    stable.commit([item.id]);
    try {
      // Start every write before awaiting any: each patches the cache synchronously,
      // so the item lands in one step (field and position together).
      const writes: Promise<unknown>[] = [];
      for (const g of [toGroup, band]) {
        const fv = g ? groupValue(g) : null;
        if (fv && JSON.stringify(item.values[fv[0].id] ?? null) !== JSON.stringify(fv[1]))
          writes.push(setField([item.id], fv[0], fv[1]));
      }
      if (afterId !== undefined && !state.sort) writes.push(moveItem(item.id, afterId));
      await Promise.all(writes);
    } catch (e) {
      notify({
        tone: "error",
        message: e instanceof Error ? e.message : "Couldn't move the card",
      });
      throw e;
    }
  }

  async function restoreSelected(targets: Item[]) {
    if (!meta) return;
    await fadeOut(targets.map((t) => t.id));
    try {
      await Promise.all(targets.map((t) => api.archiveItem(meta.id, t.id, false)));
      qc.setQueryData<{ items: Item[]; totalCount: number; complete: boolean }>(
        projectKeys.items(meta.id, true),
        (d) =>
          d
            ? {
                ...d,
                items: d.items.filter((i) => !targets.some((t) => t.id === i.id)),
                totalCount: d.totalCount - targets.length,
              }
            : d,
      );
      void qc.invalidateQueries({ queryKey: projectKeys.items(meta.id) });
      notify({
        tone: "success",
        message: targets.length > 1 ? `Restored ${targets.length} items` : "Restored",
      });
    } catch (e) {
      notify({ tone: "error", message: errorText(e, "Couldn't restore") });
    }
  }

  async function archiveSelected(targets: Item[]) {
    await fadeOut(targets.map((t) => t.id));
    arm();
    try {
      const undo = await archiveItems(targets.map((t) => t.id));
      notify({
        tone: "success",
        message: targets.length > 1 ? `Archived ${targets.length} items` : "Archived",
        action: undo ? { label: "Undo", run: () => void undo(), needsWrite: true } : undefined,
      });
      if (panelItemId && targets.some((t) => t.id === panelItemId)) closePanel();
    } catch (e) {
      notify({ tone: "error", message: e instanceof Error ? e.message : "Couldn't archive" });
    }
  }
  async function removeSelected(targets: Item[]) {
    await fadeOut(targets.map((t) => t.id));
    arm();
    try {
      const undo = await removeItems(targets.map((t) => t.id));
      notify({
        tone: "success",
        message: targets.length > 1 ? `Removed ${targets.length} items` : "Removed from project",
        action: undo ? { label: "Undo", run: () => void undo(), needsWrite: true } : undefined,
      });
      if (panelItemId && targets.some((t) => t.id === panelItemId)) closePanel();
    } catch (e) {
      notify({ tone: "error", message: e instanceof Error ? e.message : "Couldn't remove" });
    }
  }

  const position = panelItem
    ? { index: itemOrder.findIndex((i) => i.id === panelItem.id), total: itemOrder.length }
    : null;
  const viewKey = state?.isOverview ? "overview" : String(state?.view?.number ?? "");
  const viewSearch = (key: string) => ({ view: key });
  // A held row that left the view ("Not in view") isn't in the filtered groups,
  // so the hold can't refresh it: take its latest data from the full list.
  const freshById = useMemo(() => new Map((items ?? []).map((i) => [i.id, i] as const)), [items]);
  const groupsForList = useMemo(
    () =>
      departing.size
        ? groups.map((g) => ({
            ...g,
            items: g.items.map((i) => (departing.has(i.id) ? (freshById.get(i.id) ?? i) : i)),
          }))
        : groups,
    [groups, departing, freshById],
  );

  const pageOpen = itemMode === "page" && !!panelItem;
  const panel =
    panelItem && meta && state ? (
      <ItemPanel
        key="panel"
        item={panelItem}
        meta={meta}
        schema={state.schema}
        allItems={itemsQuery.data?.items ?? []}
        position={position && position.index >= 0 ? position : null}
        mode={itemMode}
        wide={width >= ITEM_SIDEBAR_AT}
        canEdit={canEdit && canMutate}
        actions={panelActions}
        onPrev={() => moveFocus(-1)}
        onNext={() => moveFocus(1)}
        onClose={closePanel}
        titleRef={titleRef}
      />
    ) : null;

  const listEmpty = (
    <ProjectStates.Empty
      filtered={!!(state?.filter || search.q)}
      archived={archived}
      onClear={() => change({ f: "", q: undefined })}
    />
  );

  let canvas: React.ReactNode = null;
  if (!meta || !state)
    canvas = metaQuery.isError ? (
      <ProjectStates.Error error={metaQuery.error} onRetry={() => metaQuery.refetch()} />
    ) : (
      <ProjectStates.Loading layout="TABLE_LAYOUT" />
    );
  else if (state.isOverview)
    canvas = (
      <Suspense fallback={<ProjectStates.Loading layout="TABLE_LAYOUT" />}>
        <Overview
          meta={meta}
          schema={state.schema}
          items={itemsQuery.data?.items ?? []}
          activeCount={itemsQuery.data?.complete ? itemsQuery.data.totalCount : undefined}
          canEdit={canEdit}
          onUpdateProject={updateProject}
          onSettings={() => setSettingsOpen(true)}
        />
      </Suspense>
    );
  else if (!items)
    canvas = itemsQuery.isError ? (
      <ProjectStates.Error error={itemsQuery.error} onRetry={() => itemsQuery.refetch()} />
    ) : (
      <ProjectStates.Loading layout={state.layout} />
    );
  else if (state.layout === "BOARD_LAYOUT" && rowConfig)
    canvas = (
      <Suspense fallback={<ProjectStates.Loading layout="BOARD_LAYOUT" />}>
        <BoardView
          state={state}
          groups={groupsForList}
          config={rowConfig}
          canEdit={canEdit}
          scrollRef={scrollRef}
          focusedId={focusedId}
          onFocusItem={setFocusedId}
          panelItemId={panelItemId}
          departing={departing}
          collapsed={new Set(state.pref.collapsed)}
          hidden={new Set(state.pref.hiddenLanes)}
          onCollapse={(keys, on) => prefs.toggle(state.prefKey, "collapsed", keys, on)}
          onHide={(keys, on) => prefs.toggle(state.prefKey, "hiddenLanes", keys, on)}
          sumLabel={sumLabel}
          reduced={reduced}
          composerGroup={composer?.group ?? null}
          onAddInGroup={(g) => startComposer(g)}
          renderComposer={(g) => (
            <Composer
              variant="card"
              lead={<GroupLead group={g} />}
              linkedRepos={meta.linkedRepositories.map((r) => r.nameWithOwner)}
              destination={destination}
              onDestination={setDestination}
              onClose={() => setComposer(null)}
              onSubmit={(s) => void create(g, s.title, s.destination, s.open)}
            />
          )}
          onMove={moveTo}
          onEdit={onEdit}
          onArchive={(item) => void archiveSelected([item])}
          onNotify={notify}
          phone={width > 0 && width <= 480}
        />
      </Suspense>
    );
  else if (state.layout === "ROADMAP_LAYOUT" && rowConfig && width > 640)
    canvas = (
      <Suspense fallback={<ProjectStates.Loading layout="ROADMAP_LAYOUT" />}>
        <RoadmapView
          state={state}
          groups={groupsForList}
          config={rowConfig}
          canEdit={canEdit}
          scrollRef={scrollRef}
          focusedId={focusedId}
          onFocusItem={setFocusedId}
          panelItemId={panelItemId}
          collapsed={new Set(state.pref.collapsed)}
          onCollapse={(keys, on) => prefs.toggle(state.prefKey, "collapsed", keys, on)}
          onSchedule={(item, start, target) => {
            const sf = state.startFieldId ? state.schema.byId.get(state.startFieldId) : null;
            const tf = state.targetFieldId ? state.schema.byId.get(state.targetFieldId) : null;
            if (sf)
              void applyField([item], sf, start ? { kind: "date", date: start } : null, {
                silent: true,
              });
            if (tf)
              void applyField([item], tf, target ? { kind: "date", date: target } : null, {
                silent: true,
              });
          }}
          onOpen={(item) => openItem(item)}
          onZoom={(z) => prefs.set(state.prefKey, "zoom", z)}
        />
      </Suspense>
    );
  else if (rowConfig)
    canvas = (
      <ListView
        groups={groupsForList}
        grouped={state.groupBy.kind !== "none"}
        collapsed={new Set(state.pref.collapsed)}
        onCollapse={(keys, on) => prefs.toggle(state.prefKey, "collapsed", keys, on)}
        showEmpty={state.showEmpty}
        config={phoneRoadmapConfig ?? rowConfig}
        scrollRef={scrollRef}
        focusedId={focusedId}
        onFocusItem={setFocusedId}
        panelItemId={panelItemId}
        departing={departing}
        pendingIds={pending}
        composerGroup={composer?.group ?? null}
        onAddInGroup={canEdit ? (g) => startComposer(g) : undefined}
        renderComposer={(g) => (
          <Composer
            lead={<GroupLead group={g} />}
            prioritySlot={rowConfig.showPriority}
            idColumn={rowConfig.showIds}
            linkedRepos={meta.linkedRepositories.map((r) => r.nameWithOwner)}
            destination={destination}
            onDestination={setDestination}
            onClose={() => setComposer(null)}
            caption={
              state.sort
                ? `Sorted by ${state.schema.byId.get(state.sort.fieldId)?.name ?? state.sort.fieldId}: new items move to their place`
                : undefined
            }
            onSubmit={(s) => void create(g, s.title, s.destination, s.open)}
          />
        )}
        sumLabel={sumLabel}
        onDropItem={
          canEdit && !state.sort
            ? (item, group, afterId) => {
                arm([item.id]);
                stable.commit([item.id]);
                void moveTo(item, group, afterId);
              }
            : undefined
        }
        motionRef={motion}
        apiRef={listApi}
        reduced={reduced}
        empty={listEmpty}
      />
    );

  const wide = state && !state.isOverview && state.layout !== "TABLE_LAYOUT";
  const Chrome = wide ? FullWidth : Container;

  return (
    <div
      ref={pageRef}
      className="@container/page relative flex h-(--pane-height,100dvh) min-h-0 flex-col"
      style={{ "--id-w": `${idWidth}px` } as React.CSSProperties}
    >
      <div ref={chromeRef} className="shrink-0" inert={pageOpen || undefined}>
        <Chrome className="flex flex-col gap-1 pt-5">
          <Header
            meta={meta}
            title={summary?.title}
            onOpenUpdates={() => change({ view: "overview", item: undefined }, false)}
            onSettings={() => setSettingsOpen(true)}
            onCopyLink={() => void navigator.clipboard.writeText(location.href)}
            onToggleClosed={() => meta && void updateProject({ closed: !meta.closed })}
          />
          {meta ? (
            <ViewTabs
              views={meta.views}
              activeKey={viewKey}
              dirtyViewId={
                state && (state.filterDirty || state.fieldsDirty) ? (state.view?.id ?? null) : null
              }
              canEdit={canEdit}
              search={viewSearch}
              onCreate={async (layout) => {
                try {
                  const v = await viewWrites.create(
                    `${layout === "BOARD_LAYOUT" ? "Board" : layout === "ROADMAP_LAYOUT" ? "Roadmap" : "List"}`,
                    layout,
                  );
                  change({ view: String(v.number) }, false);
                  return v;
                } catch (e) {
                  notify({ tone: "error", message: errorText(e, "Couldn't create the view") });
                }
              }}
              onRename={(v, name) =>
                void viewWrites
                  .update(v.id, { name })
                  .catch((e) => notify({ tone: "error", message: e.message }))
              }
              onDuplicate={async (v) => {
                try {
                  const copy = await viewWrites.create(`${v.name} copy`, v.layout);
                  await viewWrites.update(copy.id, {
                    filter: v.filter ?? "",
                    visibleFieldIds: v.visibleFieldIds,
                  });
                  change({ view: String(copy.number) }, false);
                } catch (e) {
                  notify({ tone: "error", message: errorText(e, "Couldn't duplicate the view") });
                }
              }}
              onLayout={(v, layout) =>
                void viewWrites
                  .update(v.id, { layout })
                  .catch((e) => notify({ tone: "error", message: e.message }))
              }
              onDelete={async (v) => {
                const ok = await ask({
                  title: `Delete “${v.name}”?`,
                  body: "This removes the view for everyone with access to the project. Items aren't affected.",
                  action: "Delete view",
                  destructive: true,
                });
                if (!ok) return;
                void viewWrites.remove(v.id).then(
                  () => {
                    if (state?.view?.id === v.id) change({ view: undefined }, false);
                  },
                  (e) => notify({ tone: "error", message: e.message }),
                );
              }}
              onCopyLink={(v) =>
                void navigator.clipboard.writeText(
                  `${location.origin}${location.pathname}?view=${v.number}`,
                )
              }
            />
          ) : (
            <SkeletonGroup className="flex h-14 items-center gap-2" label="Loading">
              <Skeleton className="h-6 w-20" />
              <Skeleton className="h-6 w-24" />
              <Skeleton className="h-6 w-28" />
            </SkeletonGroup>
          )}
          {state && !state.isOverview && (
            <ProjectToolbar
              state={state}
              archived={archived}
              onArchived={(a) => change({ archived: a || undefined, item: undefined })}
              activeCount={itemsQuery.data?.complete ? itemsQuery.data.totalCount : undefined}
              archivedCount={
                archivedQuery.data?.complete
                  ? archivedQuery.data.totalCount
                  : (meta?.archivedCount ?? undefined)
              }
              searchText={search.q ?? ""}
              onSearch={(q) => change({ q: q || undefined })}
              filterFields={filterFields}
              pills={pills}
              onPills={setPills}
              dirty={state.filterDirty || state.fieldsDirty}
              onReset={() => change({ f: undefined, fields: undefined })}
              onSaveView={() =>
                state.view &&
                void viewWrites
                  .update(state.view.id, {
                    filter: state.filter,
                    visibleFieldIds: state.visibleFieldIds,
                  })
                  .then(
                    () => {
                      change({ f: undefined, fields: undefined });
                      notify({ tone: "success", message: `Saved “${state.view!.name}”` });
                    },
                    (e) => notify({ tone: "error", message: e.message }),
                  )
              }
              onSaveAsNew={async () => {
                const name = `${state.view?.name ?? "View"} (filtered)`;
                try {
                  const v = await viewWrites.create(name, state.layout);
                  await viewWrites.update(v.id, {
                    filter: state.filter,
                    visibleFieldIds: state.visibleFieldIds,
                  });
                  change({ view: String(v.number), f: undefined, fields: undefined }, false);
                } catch (e) {
                  notify({ tone: "error", message: errorText(e, "Couldn't save the view") });
                }
              }}
              onCopyFilter={() => void navigator.clipboard.writeText(state.filter)}
              loadingCaption={loadingCaption}
              canEdit={canEdit && canMutate}
              onNewItem={() => startComposer()}
              readOnlyReason={readOnlyReason ?? (!canMutate ? (offlineReason ?? null) : null)}
              display={
                <ProjectDisplayMenu
                  state={state}
                  schema={state.schema}
                  groupKeys={groups.map((g) => g.key)}
                  collapsed={new Set(state.pref.collapsed)}
                  onCollapse={(keys, on) => prefs.toggle(state.prefKey, "collapsed", keys, on)}
                  onGroup={(k) => prefs.set(state.prefKey, "groupBy", k)}
                  onSubGroup={(k) => prefs.set(state.prefKey, "subGroupBy", k)}
                  onSort={(k) => prefs.set(state.prefKey, "sort", k)}
                  onSum={(id) =>
                    prefs.set(state.prefKey, "sumFieldId", id === "none" ? undefined : id)
                  }
                  onZoom={(z) => prefs.set(state.prefKey, "zoom", z)}
                  onDates={(which, id) =>
                    prefs.set(
                      state.prefKey,
                      which === "start" ? "startFieldId" : "targetFieldId",
                      id === "none" ? undefined : id,
                    )
                  }
                  onShowEmpty={(on) => prefs.set(state.prefKey, "showEmpty", on)}
                  onToggleField={(f, on) => {
                    const ids = new Set(state.visibleFieldIds);
                    if (on) ids.add(f.id);
                    else ids.delete(f.id);
                    const ordered = state.schema.fields
                      .map((x) => x.id)
                      .filter((id) => ids.has(id));
                    change({ fields: ordered.join(",") });
                  }}
                  onLayout={(layout: Layout) =>
                    state.view &&
                    void viewWrites
                      .update(state.view.id, { layout })
                      .catch((e) => notify({ tone: "error", message: e.message }))
                  }
                  onResetDevice={(keys) => prefs.reset(state.prefKey, keys)}
                  canEdit={canEdit}
                />
              }
            />
          )}
          {state && !state.isOverview && (
            <div className="pt-1">
              <FilterBar
                fields={filterFields}
                active={pills}
                onChange={setPills}
                className="px-2"
              />
              {state.unsupportedTerms.length > 0 && (
                <p className="px-2 pt-1 text-caption text-muted-foreground">
                  Also filtered by GitHub:{" "}
                  <span className="font-mono">{state.unsupportedTerms.join(" ")}</span>
                </p>
              )}
            </div>
          )}
        </Chrome>
      </div>

      <SelectionRoot
        className={cn("flex min-h-0 flex-1 flex-col", pageOpen && "invisible")}
        visible={visibleKeys}
        bar={
          <ProjectBulkBar
            compact={width > 0 && width <= 480}
            anchorRef={canvasRef}
            notice={notice}
            onDismiss={() => setNotice(null)}
            selectionRef={selection}
            schema={state?.schema}
            canEdit={canEdit}
            onEdit={(target, anchor) =>
              setEditor({ items: targetsFor(null), target, rect: anchor.getBoundingClientRect() })
            }
            onArchive={() => void archiveSelected(targetsFor(null))}
            onSelection={setSelectedKeys}
            onRestore={canRestore ? () => void restoreSelected(targetsFor(null)) : undefined}
            onMoveTop={
              state && !state.sort
                ? () => {
                    const t = targetsFor(null);
                    arm(t.map((x) => x.id));
                    // Keep their relative order: place each after the previous one.
                    void (async () => {
                      let after: string | null = null;
                      for (const x of t) {
                        await moveItem(x.id, after);
                        after = x.id;
                      }
                    })().catch((e) =>
                      notify({ tone: "error", message: errorText(e, "Couldn't move") }),
                    );
                  }
                : undefined
            }
            onRemove={async () => {
              const t = targetsFor(null);
              const ok = await ask({
                title: `Remove ${t.length} item${t.length === 1 ? "" : "s"}?`,
                body: "Issues and pull requests stay in their repositories. Drafts are deleted.",
                action: "Remove",
                destructive: true,
              });
              if (ok) void removeSelected(t);
            }}
          />
        }
      >
        <div className="relative flex min-h-0 flex-1">
          <div ref={canvasRef} className="isolate flex min-w-0 flex-1 flex-col">
            <div
              ref={scrollRef}
              className="min-h-0 flex-1 overflow-auto [overflow-anchor:none]"
              data-project-canvas
              // The background hold (§11): while pointing, other people's changes don't
              // move rows; on leave, visible rows that changed group FLIP into place.
              onPointerEnter={stable.listProps.onPointerEnter}
              onPointerLeave={(e) => {
                const release = () => {
                  arm();
                  stable.listProps.onPointerLeave();
                };
                // A drag that wanders out keeps the hold; it releases when the
                // drag ends outside (a drop back inside keeps holding).
                if (e.buttons === 0) return release();
                const canvasEl = e.currentTarget;
                window.addEventListener(
                  "pointerup",
                  (up) => {
                    if (!canvasEl.contains(up.target as Node)) release();
                  },
                  { once: true },
                );
              }}
              onPointerCancel={stable.listProps.onPointerCancel}
            >
              {canvas}
            </div>
          </div>
        </div>
      </SelectionRoot>

      {/* The item: its own page over the whole project page (the view stays
          mounted underneath, so Back finds its scroll and focus), or a peek. */}
      <AnimatePresence>
        {panel && (
          <fx.aside
            key={itemMode}
            className={cn(
              "absolute right-0 bottom-0 z-30 flex flex-col bg-background",
              itemMode === "peek" && !peekFull && "border-l border-(--color-island-edge) shadow-lg",
            )}
            style={
              itemMode === "page"
                ? { top: 0, left: 0 }
                : { top: peekFull ? 0 : chromeHeight, width: peekFull ? "100%" : overlayWidth }
            }
            initial={
              reduced ? false : itemMode === "page" ? { opacity: 0, y: 4 } : { opacity: 0, x: 8 }
            }
            animate={{
              opacity: 1,
              x: 0,
              y: 0,
              transition: { duration: DURATION.base / 1000, ease: EASE },
            }}
            exit={{
              opacity: 0,
              x: reduced || itemMode === "page" ? 0 : 8,
              transition: { duration: DURATION.quick / 1000, ease: EASE },
            }}
            // The exiting panel never takes input.
            onAnimationStart={(def) => {
              const exiting =
                typeof def === "object" &&
                def &&
                "opacity" in def &&
                (def as { opacity: number }).opacity === 0;
              if (exiting)
                document
                  .querySelector("[data-item-panel]")
                  ?.closest("aside")
                  ?.setAttribute("inert", "");
            }}
          >
            {panel}
          </fx.aside>
        )}
      </AnimatePresence>
      {state && (
        <EditorHost
          request={editor}
          schema={state.schema}
          onClose={() => {
            // Focus returns to the row it was opened from, not the hidden anchor.
            const origin = editor?.items[0]?.id;
            setEditor(null);
            if (origin && !panelItemId)
              requestAnimationFrame(() =>
                document
                  .querySelector<HTMLElement>(`[data-item-link="${CSS.escape(origin)}"]`)
                  ?.focus({ preventScroll: true }),
              );
          }}
          onSetField={(targets, field, value) => {
            const origin = targets[0]?.id;
            setEditor(null);
            void applyField(targets, field, value);
            if (origin && !panelItemId)
              requestAnimationFrame(() =>
                document
                  .querySelector<HTMLElement>(`[data-item-link="${CSS.escape(origin)}"]`)
                  ?.focus({ preventScroll: true }),
              );
          }}
          onSetAssignees={(content: ItemContent, next) =>
            void setAssignees(content, next).catch((e) =>
              notify({ tone: "error", message: e.message }),
            )
          }
          onSetLabels={(content, next) =>
            void setLabels(content, next).catch((e) =>
              notify({ tone: "error", message: e.message }),
            )
          }
          onSetMilestone={(content, next) =>
            void setMilestone(content, next).catch((e) =>
              notify({ tone: "error", message: e.message }),
            )
          }
        />
      )}
      {confirmDialog}
      {settingsOpen && meta && state && (
        <Suspense fallback={null}>
          <ProjectSettingsDialog
            open={settingsOpen}
            onOpenChange={setSettingsOpen}
            meta={meta}
            metaKey={metaKey}
            schema={state.schema}
            canEdit={!!meta.viewerCanUpdate}
            onNotify={notify}
          />
        </Suspense>
      )}
    </div>
  );
}

function FullWidth({ className, children }: { className?: string; children: React.ReactNode }) {
  return <div className={cn("w-full px-4 @xl/pane:px-6", className)}>{children}</div>;
}

/** The project's floating bar: bulk actions over the selection, and notices. */
function ProjectBulkBar({
  anchorRef,
  notice,
  onDismiss,
  selectionRef,
  schema,
  canEdit,
  onEdit,
  onArchive,
  onRemove,
  onRestore,
  onMoveTop,
  onSelection,
  compact,
}: {
  /** Phone: the essentials only, so the bar fits without scrolling. */
  compact: boolean;
  onRestore?: () => void;
  onMoveTop?: () => void;
  onSelection: (selected: ReadonlySet<number>) => void;
  anchorRef: React.RefObject<HTMLElement | null>;
  notice: BarNotice | null;
  onDismiss: () => void;
  selectionRef: React.RefObject<ReadonlySet<number>>;
  schema: ReturnType<typeof useProjectView> extends infer S
    ? (S extends { schema: infer X } ? X : never) | undefined
    : never;
  canEdit: boolean;
  onEdit: (target: EditTarget, anchor: HTMLElement) => void;
  onArchive: () => void;
  onRemove: () => void;
}) {
  const { selected } = useSelection();
  selectionRef.current = selected;
  useEffect(() => onSelection(selected), [selected, onSelection]);
  const anchor = () => (document.activeElement as HTMLElement) ?? document.body;
  return (
    <FloatingActionBar
      label="items"
      pending={false}
      notice={notice}
      onDismiss={onDismiss}
      anchorRef={anchorRef}
    >
      {canEdit && schema?.status && (
        <BarAction
          icon={CircleDot}
          label="Status"
          shortcut="S"
          onClick={() => onEdit({ kind: "field", fieldId: schema.status!.id }, anchor())}
        />
      )}
      {canEdit && schema?.priority && (
        <BarAction
          icon={SignalHigh}
          label="Priority"
          shortcut="P"
          onClick={() => onEdit({ kind: "field", fieldId: schema.priority!.id }, anchor())}
        />
      )}
      {canEdit && schema?.iteration && !compact && (
        <BarAction
          icon={Repeat2}
          label={schema.iteration.name}
          shortcut="I"
          onClick={() => onEdit({ kind: "field", fieldId: schema.iteration!.id }, anchor())}
        />
      )}
      {canEdit && (
        <BarAction
          icon={UserRound}
          label="Assign"
          shortcut="A"
          onClick={() => onEdit({ kind: "assignees" }, anchor())}
        />
      )}
      {canEdit && (
        <BarAction
          icon={Tag}
          label="Labels"
          shortcut="L"
          onClick={() => onEdit({ kind: "labels" }, anchor())}
        />
      )}
      {canEdit && onMoveTop && !compact && (
        <BarAction icon={ArrowUpToLine} label="Move to top" onClick={onMoveTop} />
      )}
      {canEdit && <BarAction icon={Archive} label="Archive" onClick={onArchive} />}
      {onRestore && <BarAction icon={ArchiveRestore} label="Restore" onClick={onRestore} />}
      {canEdit && <BarAction icon={Trash2} label="Remove" onClick={onRemove} />}
    </FloatingActionBar>
  );
}
