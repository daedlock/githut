/**
 * The current view of a project: which items, in which groups and order,
 * with which visible fields. Combines GitHub's saved view, device-only
 * overrides (grouping, sort…) and temporary URL overrides (filter, fields).
 */
import { useCallback, useMemo } from "react";
import { useMe } from "@/app/hooks/useMe";
import { useProjectViewPrefs, useViewPref, type ViewPref } from "@/app/stores/projectViewPrefs";
import { useViewMembers } from "./data/queries";
import type { Field, Item, Layout, ProjectMeta, View } from "./data/types";
import { evaluate, formatFilter, parseFilter, supported } from "./model/filter";
import {
  type GroupBy,
  groupByField,
  groupByKey,
  groupItems,
  type ItemGroup,
  parseGroupBy,
  type SortBy,
  sortItems,
} from "./model/grouping";
import { type ProjectSchema, projectSchema } from "./model/schema";

export interface ProjectSearch {
  view?: string;
  item?: string;
  /** Temporary filter (GitHub syntax), overriding the view's saved one. */
  f?: string;
  /** Temporary visible fields (comma-separated ids). */
  fields?: string;
  /** Local text search. */
  q?: string;
  /** Archived items list. */
  archived?: boolean;
}

export type Zoom = "week" | "month" | "quarter";

export interface ProjectViewState {
  schema: ProjectSchema;
  view: View | null;
  isOverview: boolean;
  layout: Layout;
  prefKey: string;
  pref: ViewPref;
  /** Effective grouping and its source. */
  groupBy: GroupBy;
  subGroupBy: GroupBy;
  groupDiffers: boolean;
  sort: SortBy;
  sortDiffers: boolean;
  sumFieldId: string | null;
  zoom: Zoom;
  startFieldId: string | null;
  targetFieldId: string | null;
  showEmpty: boolean;
  /** The filter in effect (saved or temporary) and whether it differs from the saved one. */
  filter: string;
  filterDirty: boolean;
  visibleFieldIds: string[];
  fieldsDirty: boolean;
  /** Items in the view, ordered, before grouping. */
  items: Item[];
  groups: ItemGroup[];
  /** Waiting on GitHub for a filter we can't evaluate locally: `items` is empty, not final. */
  membershipPending: boolean;
  /** GitHub couldn't evaluate the filter, so there is nothing true to show. */
  membershipError: unknown;
  retryMembership: () => void;
}

/** A field picked on this device ("none" turns it off), else the project's default. */
const chosen = (pref: string | undefined, fallback: Field | null) =>
  pref === "none" ? null : (pref ?? fallback?.id ?? null);

const sameList = (a: string[], b: string[]) =>
  a.length === b.length && a.every((x, i) => x === b[i]);

export function useProjectView(
  meta: ProjectMeta | undefined,
  allItems: Item[] | undefined,
  search: ProjectSearch,
): ProjectViewState | null {
  const me = useMe();
  const viewer = me.data?.login ?? null;
  const lastView = useProjectViewPrefs((s) => (meta ? s.lastView[meta.id] : undefined));
  const views = meta?.views ?? [];
  const isOverview = search.view === "overview" || (!search.view && lastView === "overview");
  const requested =
    search.view && search.view !== "overview" ? search.view : !search.view ? lastView : undefined;
  const view =
    (isOverview ? null : (views.find((v) => String(v.number) === requested) ?? views[0])) ?? null;
  const prefKey = `${meta?.id ?? ""}/${view?.id ?? "overview"}`;
  const pref = useViewPref(prefKey);
  const schema = useMemo(() => projectSchema(meta?.fields ?? []), [meta?.fields]);

  const savedFilter = view?.filter ?? "";
  const filter = search.f ?? savedFilter;
  const terms = useMemo(() => parseFilter(filter), [filter]);
  // Terms we can't evaluate, and labels we haven't fully loaded, need GitHub's own engine.
  const needsServer = useMemo(
    () =>
      terms.some((t) => !supported(schema, t)) ||
      (terms.some((t) => t.key === "label" || t.key === "labels") &&
        !!allItems?.some((i) => i.content.moreLabels > 0)),
    [terms, schema, allItems],
  );
  const members = useViewMembers(meta?.id, filter, needsServer, !!search.archived);
  const { refetch } = members;
  const retryMembership = useCallback(() => void refetch(), [refetch]);
  const waitingForMe = viewer === null && me.isPending && /@me\b/.test(filter);
  const membershipPending = (needsServer && members.isPending) || waitingForMe;
  const membershipError = needsServer && !members.data ? members.error : null;

  return useMemo(() => {
    if (!meta) return null;
    const layout: Layout = view?.layout ?? "TABLE_LAYOUT";

    // Grouping: device pref → GitHub's view → Board defaults to Status.
    const serverGroupId =
      layout === "BOARD_LAYOUT" ? view?.verticalGroupByFieldIds[0] : view?.groupByFieldIds[0];
    const serverGroup: GroupBy = serverGroupId
      ? groupByField(schema, serverGroupId)
      : layout === "BOARD_LAYOUT" && schema.status
        ? { kind: "field", fieldId: schema.status.id }
        : { kind: "none" };
    const groupBy = pref.groupBy ? parseGroupBy(pref.groupBy) : serverGroup;
    const serverSub: GroupBy =
      layout === "BOARD_LAYOUT" ? groupByField(schema, view?.groupByFieldIds[0]) : { kind: "none" };
    const subGroupBy = pref.subGroupBy ? parseGroupBy(pref.subGroupBy) : serverSub;
    const serverSort: SortBy = view?.sortBy[0] ?? null;
    const sort: SortBy = pref.sort
      ? pref.sort === "manual"
        ? null
        : {
            fieldId: pref.sort.split(":")[0]!,
            direction: pref.sort.endsWith(":DESC") ? "DESC" : "ASC",
          }
      : serverSort;

    const visibleFieldIds =
      search.fields != null
        ? search.fields.split(",").filter(Boolean)
        : (view?.visibleFieldIds ?? []);

    // Membership: evaluate locally when we can; otherwise GitHub's own engine.
    const source = waitingForMe ? [] : (allItems ?? []);
    const memberIds = needsServer ? members.data : undefined;
    const matched = source.filter((item) => {
      if (search.q) {
        const q = search.q.toLowerCase();
        const c = item.content;
        if (!c.title.toLowerCase().includes(q) && !(c.number != null && `#${c.number}`.includes(q)))
          return false;
      }
      if (!terms.length) return true;
      if (needsServer) return !!memberIds?.has(item.id);
      return evaluate(schema, item, terms, viewer) === true;
    });
    const ordered = sortItems(schema, matched, pref.sort ? sort : (view?.sortBy ?? []));
    const groups = groupItems(schema, ordered, groupBy);

    return {
      schema,
      view,
      isOverview,
      layout,
      prefKey,
      pref,
      groupBy,
      subGroupBy,
      groupDiffers: !!pref.groupBy && groupByKey(groupBy) !== groupByKey(serverGroup),
      sort,
      sortDiffers: !!pref.sort && JSON.stringify(sort) !== JSON.stringify(serverSort),
      sumFieldId: chosen(pref.sumFieldId, schema.sum),
      zoom: pref.zoom ?? "month",
      startFieldId: chosen(pref.startFieldId, schema.start),
      targetFieldId: chosen(pref.targetFieldId, schema.target),
      showEmpty: pref.showEmpty ?? layout === "BOARD_LAYOUT",
      filter,
      filterDirty:
        search.f != null &&
        formatFilter(parseFilter(search.f)) !== formatFilter(parseFilter(savedFilter)),
      visibleFieldIds,
      fieldsDirty: search.fields != null && !sameList(visibleFieldIds, view?.visibleFieldIds ?? []),
      items: ordered,
      groups,
      membershipPending,
      membershipError,
      retryMembership,
    } satisfies ProjectViewState;
  }, [
    meta,
    view,
    isOverview,
    schema,
    pref,
    prefKey,
    search.fields,
    search.q,
    search.f,
    allItems,
    needsServer,
    members.data,
    membershipPending,
    membershipError,
    retryMembership,
    waitingForMe,
    terms,
    viewer,
    filter,
    savedFilter,
  ]);
}
