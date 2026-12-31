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
  X,
} from "lucide-react";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { copyText } from "@/app/components/repo/downloads";
import { Badge } from "@/app/components/ui/badge";
import { Button } from "@/app/components/ui/button";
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
import { useMe } from "@/app/hooks/useMe";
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
import { HealthPill, ProjectMenu } from "./components/ProjectHeader";
import { ProjectStates, useConfirm } from "./components/ProjectStates";
import { ProjectDisplayMenu, ProjectToolbar, ViewChanges } from "./components/ProjectToolbar";
import { ViewTabs } from "./components/ViewTabs";
import * as api from "./data/api";
import {
  type CreateDestination,
  createItem,
  editAssignees,
  editLabels,
  errorText,
  failedIds,
  lastOther,
  PartialCreate,
  patchContent,
  undoOf,
  useArchiveItems,
  useConvertDraft,
  useEditSet,
  useMoveItem,
  useRemoveItems,
  useSetField,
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
  Layout,
  OwnerKind,
  ProjectSummary,
  View,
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
/** From this page width a peek sits beside the view; below it, over it. */
const PEEK_DOCK_AT = 960;

type Undo = (() => Promise<unknown>) | undefined;

/** Writes that belong together: if one is refused, the others are put back. */
async function together(writes: Promise<Undo | unknown>[]) {
  const settled = await Promise.allSettled(writes);
  const failed = settled.find((r) => r.status === "rejected");
  if (!failed) return;
  await Promise.allSettled(
    settled.map((r) =>
      r.status === "fulfilled" && typeof r.value === "function" ? r.value() : undefined,
    ),
  );
  throw (failed as PromiseRejectedResult).reason;
}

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
  const viewer = useMe().data?.login ?? null;
  const { canMutate, reason: offlineReason } = useCanMutate();
  const metaQuery = useProjectMeta(kind, login, number);
  const meta = metaQuery.data;
  const archived = !!search.archived;
  const itemsQuery = useProjectItems(meta?.id, false);
  const archivedQuery = useProjectItems(archived ? meta?.id : undefined, true);
  const listQuery = archived ? archivedQuery : itemsQuery;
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
  // Peek fills a phone, overlays a narrow pane, and docks beside the view when
  // there's room, so it never covers the rows it was opened from.
  const peekFull = width <= 640;
  const peekDocks = width >= PEEK_DOCK_AT;
  const peekWidth = Math.round(
    peekDocks ? Math.min(560, Math.max(400, width * 0.38)) : Math.min(560, width * 0.8),
  );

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
  /**
   * Fade rows out (120ms) before they leave, so the close-up reads as one
   * motion. Call the result afterwards: rows that stayed become visible again.
   */
  const fadeOut = useCallback(
    async (ids: string[]) => {
      if (reduced) return () => {};
      const fades = ids.flatMap((id) => {
        const node = document.querySelector<HTMLElement>(
          `[data-entry="${CSS.escape(id)}"], [data-card][data-item-row="${CSS.escape(id)}"]`,
        );
        return node
          ? [
              node.animate([{ opacity: 1 }, { opacity: 0 }], {
                duration: DURATION.quick,
                easing: EASE_CSS,
                fill: "forwards",
              }),
            ]
          : [];
      });
      await Promise.all(fades.map((f) => f.finished.catch(() => {})));
      return () => {
        for (const f of fades) f.cancel();
      };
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
  // The bar belongs to the view, which an open item page covers.
  const pageShown = useRef(false);
  pageShown.current = !!search.item;
  const notify = useCallback((n: Omit<BarNotice, "id">) => {
    if (!pageShown.current) return setNotice({ ...n, id: Date.now() });
    const { action } = n;
    toast[n.tone](n.message, {
      description: n.detail,
      action: action && { label: action.label, onClick: () => action.run() },
    });
  }, []);
  const fail = useCallback(
    (e: unknown, what: string) => {
      // Part of a batch may have gone through.
      const undo = undoOf(e);
      notify({
        tone: "error",
        message: errorText(e, what),
        detail: undo && "The other items were changed.",
        action: undo && {
          label: "Undo",
          needsWrite: true,
          run: () =>
            void undo().catch((x) =>
              notify({ tone: "error", message: errorText(x, "Couldn't undo") }),
            ),
        },
      });
    },
    [notify],
  );
  /** Runs a write and reports a failure; false lets an editor stay open. */
  const attempt = useCallback(
    async (what: string, work: () => Promise<unknown>) => {
      try {
        await work();
        return true;
      } catch (e) {
        fail(e, what);
        return false;
      }
    },
    [fail],
  );
  const undoAction = useCallback(
    (undo: Undo): BarNotice["action"] =>
      undo && {
        label: "Undo",
        needsWrite: true,
        run: () => void attempt("Couldn't undo", undo),
      },
    [attempt],
  );
  const setField = useSetField(meta?.id);
  const moveItem = useMoveItem(meta?.id);
  const archiveItems = useArchiveItems(meta?.id);
  const removeItems = useRemoveItems(meta?.id);
  const convertDraft = useConvertDraft(meta?.id);
  const updateContent = useUpdateContent();
  const changeAssignees = useEditSet(editAssignees);
  const changeLabels = useEditSet(editLabels);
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
      if (!state || !targets.length) return false;
      const terms = parseFilter(state.filter);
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
            action: undoAction(undo),
          });
        return true;
      } catch (e) {
        setDeparting((m) => {
          const n = new Map(m);
          for (const id of leaving) n.delete(id);
          return n;
        });
        stable.unpin(leaving);
        const failed = failedIds(e);
        const again = failed ? targets.filter((t) => failed.includes(t.id)) : targets;
        notify({
          tone: "error",
          message: errorText(e, `Couldn't update ${field.name}`),
          action: {
            label: "Retry",
            run: () => void applyField(again, field, value, opts),
            needsWrite: true,
          },
        });
        return false;
      }
    },
    [state, setField, notify, undoAction, stable, arm, viewer],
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
      void fadeOut(gone).then((show) => {
        requestAnimationFrame(show);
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
                    void attempt("Couldn't undo", () => Promise.all(undos.map((u) => u())));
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
    [departing, notify, attempt, fadeOut, arm],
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
  const isEmpty =
    !!itemsQuery.data?.complete &&
    !!state &&
    state.items.length === 0 &&
    !state.membershipPending &&
    !state.membershipError;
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
      fail(e, "Couldn't move the item");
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
    () => (viewSchema ? buildProjectFilterFields(viewSchema, itemsQuery.data?.items ?? []) : null),
    [viewSchema, itemsQuery.data?.items],
  );
  const pills = useMemo(
    () => termsToPills(parseFilter(state?.filter), (key) => !!filterFields?.known.has(key)),
    [state?.filter, filterFields],
  );
  // Fields only a saved filter can use are drawn, but not offered for new pills.
  const pillFields = useMemo(() => {
    if (!filterFields) return [];
    const used = new Set(pills.map((p) => p.fieldId));
    const offered = new Set(filterFields.menu);
    return filterFields.all.filter((f) => offered.has(f) || used.has(f.id));
  }, [filterFields, pills]);
  const setPills = (next: typeof pills) =>
    change({ f: formatFilter(pillsToTerms(next)), item: undefined });

  // ─── View changes: explicit save, always discardable ─────────────────────
  const viewDirty = !!state && (state.filterDirty || state.fieldsDirty);
  const [savingView, setSavingView] = useState(false);
  const saveView = async () => {
    const view = state?.view;
    if (!view) return;
    setSavingView(true);
    const saved = await attempt(`Couldn't save “${view.name}”`, () =>
      viewWrites.update(view.id, {
        ...(state.filterDirty ? { filter: state.filter } : {}),
        ...(state.fieldsDirty ? { visibleFieldIds: state.visibleFieldIds } : {}),
      }),
    );
    setSavingView(false);
    if (!saved) return;
    change({ f: undefined, fields: undefined });
    notify({ tone: "success", message: `Saved “${view.name}”` });
  };
  /**
   * A new view with a filter and properties. GitHub creates it bare, so if the
   * second step fails the settings stay on as unsaved changes to try again.
   */
  const createViewWith = async (
    name: string,
    layout: Layout,
    settings: { filter: string; visibleFieldIds: string[] },
  ) => {
    setSavingView(true);
    let made: View | null = null;
    try {
      made = await viewWrites.create(name, layout);
      await viewWrites.update(made.id, settings);
      change({ view: String(made.number), f: undefined, fields: undefined }, false);
    } catch (e) {
      if (!made) fail(e, "Couldn't create the view");
      else {
        change(
          {
            view: String(made.number),
            f: settings.filter,
            fields: settings.visibleFieldIds.join(","),
          },
          false,
        );
        fail(e, `“${name}” was created, but its filter and properties weren't saved`);
      }
    } finally {
      setSavingView(false);
    }
  };

  // ─── Rendering ───────────────────────────────────────────────────────────
  const loadingCaption =
    listQuery.data && !listQuery.data.complete
      ? `Loading ${listQuery.data.items.length.toLocaleString()} of ${listQuery.data.totalCount.toLocaleString()}`
      : state?.membershipPending
        ? "Applying filter…"
        : null;
  const visibleKeys = useMemo(
    () => allVisible.filter((i) => i.content.type !== "Redacted").map((i) => i.key),
    [allVisible],
  );
  // The ID column fits the project's longest id. It's measured over every item,
  // not the visible ones, so filtering never moves the titles.
  const { idWidth, shortIds } = useMemo(() => {
    const repos = new Map<string, number>();
    let digits = 0;
    for (const { content: c } of items ?? []) {
      if (!c.repository || c.number == null) continue;
      const own = c.repository.owner.toLowerCase() === login.toLowerCase();
      repos.set(
        c.repository.nameWithOwner,
        (own ? c.repository.name : c.repository.nameWithOwner).length,
      );
      digits = Math.max(digits, String(c.number).length);
    }
    // Only drafts: no ids to show, so the column drops out.
    if (!repos.size) return { idWidth: 0, shortIds: true };
    const short = repos.size === 1;
    const chars = Math.max(3, digits) + 1 + (short ? 0 : Math.max(...repos.values()));
    return { idWidth: Math.round(Math.min(168, Math.max(40, chars * 7.4 + 2))), shortIds: short };
  }, [items, login]);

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
      shortIds,
      showMilestone: shows("MILESTONE"),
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
  }, [state, meta, canEdit, search, openItem, onEdit, idWidth, shortIds]);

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
      setField: (targets, field, value) => applyField(targets, field, value, { silent: true }),
      updateContent: (content, patch) =>
        attempt("Couldn't save the change", () => updateContent(content, patch)),
      editAssignees: (content, add, remove) =>
        attempt("Couldn't change the assignees", () => changeAssignees([content], add, remove)),
      editLabels: (content, add, remove) =>
        attempt("Couldn't change the labels", () => changeLabels([content], add, remove)),
      setMilestone: (content, next) =>
        attempt("Couldn't change the milestone", () => setMilestone(content, next)),
      convertDraft: async (item, repoId) => {
        const done = await attempt("Couldn't convert the draft", () =>
          convertDraft(item.id, repoId),
        );
        if (done) notify({ tone: "success", message: "Converted to an issue" });
        return done;
      },
      archive: (item) => void archiveSelected([item]),
      restore: canRestore ? (item) => void restoreSelected([item]) : undefined,
      remove: (item) => confirmRemove([item]),
      move:
        state && !state.sort
          ? (item, where) => {
              const last = lastOther(state.items, item.id);
              if (where === "bottom" && !last) return;
              void attempt("Couldn't move the item", () =>
                moveItem(item.id, where === "top" ? null : last),
              );
            }
          : undefined,
      addSubIssue: async (parent, child) => {
        const link = async (childId: string) => {
          await api.addSubIssue(parent.id!, childId);
          patchContent(qc, parent.id!, (c) => ({
            ...c,
            subIssues: {
              total: (c.subIssues?.total ?? 0) + 1,
              completed: c.subIssues?.completed ?? 0,
            },
          }));
          await qc.invalidateQueries({ queryKey: projectKeys.detail(parent.id!) });
        };
        if ("id" in child) return attempt("Couldn't add the sub-issue", () => link(child.id));
        let created = "";
        const done = await attempt("Couldn't create the sub-issue", async () => {
          created = await api.createIssue(parent.repository!.nameWithOwner, child.title);
        });
        if (!done) return false;
        // The issue exists from here on: a retry only links it.
        const linkCreated = () =>
          link(created).catch(() =>
            notify({
              tone: "error",
              message: "Created the issue but couldn't add it as a sub-issue",
              detail: child.title,
              action: { label: "Retry", needsWrite: true, run: () => void linkCreated() },
            }),
          );
        await linkCreated();
        return true;
      },
      removeSubIssue: (parent, child) =>
        attempt("Couldn't remove the sub-issue", async () => {
          await api.removeSubIssue(parent.id!, child.id);
          patchContent(qc, parent.id!, (c) =>
            c.subIssues
              ? {
                  ...c,
                  subIssues: {
                    total: Math.max(0, c.subIssues.total - 1),
                    completed: Math.max(
                      0,
                      c.subIssues.completed - (child.state === "CLOSED" ? 1 : 0),
                    ),
                  },
                }
              : c,
          );
          await qc.invalidateQueries({ queryKey: projectKeys.detail(parent.id!) });
        }),
      addBlockedBy: (issue, blocker) =>
        attempt("Couldn't add the dependency", async () => {
          await api.addBlockedBy(issue.id!, blocker);
          await qc.invalidateQueries({ queryKey: projectKeys.detail(issue.id!) });
        }),
      removeBlockedBy: (issue, blocker) =>
        attempt("Couldn't remove the dependency", async () => {
          await api.removeBlockedBy(issue.id!, blocker);
          await qc.invalidateQueries({ queryKey: projectKeys.detail(issue.id!) });
        }),
      copyLink: (item) =>
        void copyText(`${location.origin}${location.pathname}?item=${item.id}`, "Link"),
      openFullPage: (item) => openItem(item),
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      applyField,
      attempt,
      updateContent,
      changeAssignees,
      changeLabels,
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
    move: (item, where) => panelActions.move?.(item, where),
    archive: (item) => void archiveSelected([item]),
    restore: canRestore ? (item) => void restoreSelected([item]) : undefined,
    openInNewTab: (item) => {
      const c = item.content;
      if (!c.repository || c.number == null) return;
      openInNewTab(
        `/${c.repository.nameWithOwner}/${c.type === "PullRequest" ? "pull" : "issues"}/${c.number}`,
      );
    },
    convert: (item, repositoryId) => void panelActions.convertDraft(item, repositoryId),
    convertRepos: meta?.linkedRepositories ?? [],
    remove: (item) => confirmRemove([item]),
  };

  /** What removing does to these items, in words, before it happens. */
  function confirmRemove(targets: Item[]) {
    if (!targets.length) return;
    const drafts = targets.filter((t) => t.content.type === "DraftIssue").length;
    const rest = targets.length - drafts;
    const one = targets.length === 1;
    ask({
      title: one
        ? drafts
          ? "Delete this draft?"
          : "Remove from this project?"
        : `Remove ${targets.length} items from this project?`,
      body: [
        rest &&
          `${one ? "It stays" : "Issues and pull requests stay"} in ${one ? "its repository" : "their repositories"}. You can undo this, and the field values come back.`,
        drafts &&
          (one
            ? "Drafts only exist in this project, so this deletes it for good. Archive it to keep it out of the way instead."
            : `${drafts === 1 ? "1 draft" : `${drafts} drafts`} will be deleted for good, and undo can't bring ${drafts === 1 ? "it" : "them"} back. Archive instead to keep ${drafts === 1 ? "it" : "them"}.`),
      ]
        .filter(Boolean)
        .join(" "),
      action: one ? (drafts ? "Delete draft" : "Remove") : `Remove ${targets.length} items`,
      destructive: true,
      run: removal(targets),
    });
  }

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
      await together(writes);
    } catch (e) {
      fail(e, "Couldn't move the item");
      throw e;
    }
  }

  async function restoreSelected(targets: Item[]) {
    const show = await fadeOut(targets.map((t) => t.id));
    stable.commit(targets.map((t) => t.id));
    const done = await attempt("Couldn't restore", () =>
      archiveItems(
        targets.map((t) => t.id),
        false,
      ),
    );
    show();
    if (!done) return;
    notify({
      tone: "success",
      message: targets.length > 1 ? `Restored ${targets.length} items` : "Restored",
    });
    if (panelItemId && targets.some((t) => t.id === panelItemId)) closePanel();
  }

  async function archiveSelected(targets: Item[]) {
    const show = await fadeOut(targets.map((t) => t.id));
    stable.commit(targets.map((t) => t.id));
    arm();
    try {
      const undo = await archiveItems(targets.map((t) => t.id));
      if (panelItemId && targets.some((t) => t.id === panelItemId)) closePanel();
      notify({
        tone: "success",
        message: targets.length > 1 ? `Archived ${targets.length} items` : "Archived",
        action: undoAction(undo),
      });
    } catch (e) {
      fail(e, "Couldn't archive");
    } finally {
      show();
    }
  }
  /**
   * The confirmation's action. Rejects on failure: the dialog shows why, and
   * trying again sends only the items GitHub still has.
   */
  function removal(targets: Item[]) {
    let left = targets;
    const undos: NonNullable<Undo>[] = [];
    const undoAll = async () => {
      const results: PromiseSettledResult<unknown>[] = [];
      for (const undo of undos.splice(0)) results.push(...(await Promise.allSettled([undo()])));
      const failed = results.find((r) => r.status === "rejected");
      if (failed) throw failed.reason;
    };
    const removed = (undo: Undo) => {
      if (undo) undos.push(undo);
      if (panelItemId && targets.some((t) => t.id === panelItemId && !left.includes(t)))
        closePanel();
      const count = targets.length - left.length;
      notify({
        tone: "success",
        message: left.length
          ? `Removed ${count} of ${targets.length} items`
          : count > 1
            ? `Removed ${count} items`
            : "Removed from project",
        action: undoAction(undos.length ? undoAll : undefined),
      });
    };
    return async () => {
      const show = await fadeOut(left.map((t) => t.id));
      stable.commit(left.map((t) => t.id));
      arm();
      try {
        const undo = await removeItems(left.map((t) => t.id));
        left = [];
        removed(undo);
      } catch (e) {
        const failed = failedIds(e);
        if (failed && failed.length < left.length) {
          left = left.filter((t) => failed.includes(t.id));
          removed(undoOf(e));
        }
        throw e;
      } finally {
        show();
      }
    };
  }

  /** A roadmap drag writes both ends of the bar as one change. */
  async function schedule(item: Item, start: string | null, target: string | null) {
    if (!state) return;
    const write = (fieldId: string | null, date: string | null) => {
      const field = fieldId ? state.schema.byId.get(fieldId) : null;
      const current = field && item.values[field.id];
      if (!field || (current?.kind === "date" ? current.date : null) === date) return [];
      return [setField([item.id], field, date ? { kind: "date", date } : null)];
    };
    stable.commit([item.id]);
    await attempt("Couldn't change the dates", () =>
      together([...write(state.startFieldId, start), ...write(state.targetFieldId, target)]),
    );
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
          itemsFailed={itemsQuery.isError}
          canEdit={canEdit}
          onUpdateProject={updateProject}
          onSettings={() => setSettingsOpen(true)}
        />
      </Suspense>
    );
  else if (!items || (state.membershipPending && !state.membershipError))
    canvas =
      listQuery.isError && !items ? (
        <ProjectStates.Error
          title="Couldn't load the items"
          error={listQuery.error}
          onRetry={() => listQuery.refetch()}
        />
      ) : (
        <ProjectStates.Loading layout={state.layout} />
      );
  else if (state.membershipError)
    canvas = (
      <ProjectStates.Error
        title="Couldn't apply this filter"
        error={state.membershipError}
        onRetry={state.retryMembership}
      />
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
          loading={!!listQuery.data && !listQuery.data.complete}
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
          onSchedule={schedule}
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

  const projectMenu = meta && (
    <div className="flex shrink-0 items-center gap-1">
      {meta.closed && <Badge variant="secondary">Closed</Badge>}
      {meta.latestUpdate && !state?.isOverview && (
        <HealthPill
          update={meta.latestUpdate}
          onClick={() => change({ view: "overview", item: undefined }, false)}
          className="@max-[640px]/page:hidden"
        />
      )}
      <ProjectMenu
        meta={meta}
        archived={archived}
        archivedCount={meta.archivedCount ?? undefined}
        onArchived={(on) =>
          change({
            archived: on || undefined,
            item: undefined,
            ...(state?.isOverview ? { view: undefined } : {}),
          })
        }
        onSettings={() => setSettingsOpen(true)}
        onCopyLink={() => void copyText(location.href, "Link")}
        onToggleClosed={() =>
          void attempt(`Couldn't ${meta.closed ? "reopen" : "close"} the project`, () =>
            updateProject({ closed: !meta.closed }),
          )
        }
      />
    </div>
  );
  const toolbar = state && (
    <ProjectToolbar
      archived={archived}
      searchText={search.q ?? ""}
      onSearch={(q) => change({ q: q || undefined })}
      filterFields={filterFields?.menu ?? []}
      pills={pills}
      onPills={setPills}
      loadingCaption={loadingCaption}
      onNewItem={() => startComposer()}
      readOnlyReason={readOnlyReason ?? (!canMutate ? (offlineReason ?? null) : null)}
      menu={projectMenu}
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
          onSum={(id) => prefs.set(state.prefKey, "sumFieldId", id)}
          onZoom={(z) => prefs.set(state.prefKey, "zoom", z)}
          onDates={(which, id) =>
            prefs.set(state.prefKey, which === "start" ? "startFieldId" : "targetFieldId", id)
          }
          onShowEmpty={(on) => prefs.set(state.prefKey, "showEmpty", on)}
          onToggleField={(f, on) =>
            change({
              fields: [
                ...state.visibleFieldIds.filter((id) => id !== f.id),
                ...(on ? [f.id] : []),
              ].join(","),
            })
          }
          onLayout={(layout: Layout) =>
            state.view &&
            void attempt("Couldn't change the layout", () =>
              viewWrites.update(state.view!.id, { layout }),
            )
          }
          onResetDevice={(keys) => prefs.reset(state.prefKey, keys)}
          canEdit={canEdit && canMutate}
        />
      }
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
        <h1 className="sr-only">{meta?.title ?? summary?.title ?? "Project"}</h1>
        <Chrome className="pb-1">
          <div
            className={cn(
              "flex items-center gap-x-4 gap-y-2 py-2.5",
              // Overview's only control is the menu, so it stays beside the tabs.
              !state?.isOverview && "@max-[860px]/page:flex-col @max-[860px]/page:items-stretch",
            )}
          >
            {meta ? (
              <ViewTabs
                className="flex-1"
                views={meta.views}
                activeKey={viewKey}
                dirtyViewId={viewDirty ? (state?.view?.id ?? null) : null}
                canEdit={canEdit && canMutate}
                search={viewSearch}
                onCreate={async (layout) => {
                  try {
                    const v = await viewWrites.create(
                      layout === "BOARD_LAYOUT"
                        ? "Board"
                        : layout === "ROADMAP_LAYOUT"
                          ? "Roadmap"
                          : "List",
                      layout,
                    );
                    change({ view: String(v.number), f: undefined, fields: undefined }, false);
                    return v;
                  } catch (e) {
                    fail(e, "Couldn't create the view");
                  }
                }}
                onRename={(v, name) =>
                  void attempt("Couldn't rename the view", () => viewWrites.update(v.id, { name }))
                }
                onDuplicate={(v) =>
                  void createViewWith(`${v.name} copy`, v.layout, {
                    filter: v.filter ?? "",
                    visibleFieldIds: v.visibleFieldIds,
                  })
                }
                onLayout={(v, layout) =>
                  void attempt("Couldn't change the layout", () =>
                    viewWrites.update(v.id, { layout }),
                  )
                }
                onDelete={(v) =>
                  ask({
                    title: `Delete “${v.name}”?`,
                    body: "This deletes the view for everyone with access to the project. Its items aren't affected.",
                    action: "Delete view",
                    destructive: true,
                    run: async () => {
                      await viewWrites.remove(v.id);
                      if (state?.view?.id === v.id)
                        change({ view: undefined, f: undefined, fields: undefined }, false);
                    },
                  })
                }
                onCopyLink={(v) =>
                  void copyText(
                    `${location.origin}${location.pathname}?view=${v.number}`,
                    "Link to the view",
                  )
                }
              />
            ) : (
              <SkeletonGroup className="flex h-7 flex-1 items-center gap-2" label="Loading">
                <Skeleton className="h-6 w-20" />
                <Skeleton className="h-6 w-24" />
              </SkeletonGroup>
            )}
            {meta && state && (state.isOverview ? projectMenu : toolbar)}
          </div>
          {state && !state.isOverview && (pills.length > 0 || viewDirty || archived) && (
            <div className="flex min-h-7 items-center gap-2 pb-1 @max-[640px]/page:flex-wrap">
              {archived && (
                <Button
                  variant="secondary"
                  size="xs"
                  onClick={() => change({ archived: undefined, item: undefined })}
                  aria-label="Showing archived items. Show active items"
                >
                  <Archive data-icon="inline-start" />
                  Archived items
                  <X data-icon="inline-end" />
                </Button>
              )}
              <FilterBar
                fields={pillFields}
                active={pills}
                onChange={setPills}
                className="min-w-0"
              />
              {viewDirty && (
                <ViewChanges
                  viewName={state.view?.name}
                  canEdit={canEdit && canMutate}
                  saving={savingView}
                  onDiscard={() => change({ f: undefined, fields: undefined })}
                  onSave={() => void saveView()}
                  onSaveAsNew={() =>
                    void createViewWith(`${state.view?.name ?? "View"} copy`, state.layout, {
                      filter: state.filter,
                      visibleFieldIds: state.visibleFieldIds,
                    })
                  }
                  onCopyFilter={() => void copyText(state.filter, "Filter")}
                />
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
                    })().catch((e) => fail(e, "Couldn't move the items"));
                  }
                : undefined
            }
            onRemove={() => confirmRemove(targetsFor(null))}
          />
        }
      >
        <div
          className="relative flex min-h-0 flex-1"
          style={
            itemMode === "peek" && panelItem && peekDocks ? { paddingRight: peekWidth } : undefined
          }
        >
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
              itemMode === "peek" && !peekFull && "border-l border-border",
              itemMode === "peek" && !peekFull && !peekDocks && "shadow-lg",
            )}
            style={
              itemMode === "page"
                ? { top: 0, left: 0 }
                : { top: peekFull ? 0 : chromeHeight, width: peekFull ? "100%" : peekWidth }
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
          onEditAssignees={(targets, add, remove) =>
            void attempt("Couldn't change the assignees", () =>
              changeAssignees(
                targets.map((t) => t.content),
                add,
                remove,
              ),
            )
          }
          onEditLabels={(targets, add, remove) =>
            void attempt("Couldn't change the labels", () =>
              changeLabels(
                targets.map((t) => t.content),
                add,
                remove,
              ),
            )
          }
          onSetMilestone={(targets, next) =>
            void attempt("Couldn't change the milestone", () =>
              together(targets.map((t) => setMilestone(t.content, next))),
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
          />
        </Suspense>
      )}
    </div>
  );
}

function FullWidth({ className, children }: { className?: string; children: React.ReactNode }) {
  return <div className={cn("w-full px-4 @3xl/pane:px-6", className)}>{children}</div>;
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
