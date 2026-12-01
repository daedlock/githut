/**
 * Optimistic writes for GitHub Projects (docs/design/projects.md §0.3, §5.6).
 * Each write patches the cache at once, reverts on failure, and returns what
 * an Undo needs. Field edits are silent; moves/archives/bulk edits notify.
 */
import { type QueryClient, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import * as api from "./api";
import { type ItemsData, projectKeys } from "./queries";
import type { Field, FieldValue, Item, ItemContent, ProjectMeta, View } from "./types";

// ─── Cache helpers ──────────────────────────────────────────────────────────

export function patchItems(qc: QueryClient, projectId: string, fn: (items: Item[]) => Item[]) {
  const key = projectKeys.items(projectId);
  const prev = qc.getQueryData<ItemsData>(key);
  if (prev) qc.setQueryData<ItemsData>(key, { ...prev, items: fn(prev.items) });
  return prev;
}

export function patchItem(
  qc: QueryClient,
  projectId: string,
  itemId: string,
  fn: (item: Item) => Item,
) {
  return patchItems(qc, projectId, (items) => items.map((i) => (i.id === itemId ? fn(i) : i)));
}

/** Patch content shared by every project the issue belongs to (scenario 2). */
export function patchContent(
  qc: QueryClient,
  contentId: string,
  fn: (c: ItemContent) => ItemContent,
) {
  for (const [key, data] of qc.getQueriesData<ItemsData>({ queryKey: ["projects", "items"] })) {
    if (!data?.items.some((i) => i.content.id === contentId)) continue;
    qc.setQueryData<ItemsData>(key, {
      ...data,
      items: data.items.map((i) =>
        i.content.id === contentId ? { ...i, content: fn(i.content) } : i,
      ),
    });
  }
}

export function restoreItems(qc: QueryClient, projectId: string, prev: ItemsData | undefined) {
  if (prev) qc.setQueryData(projectKeys.items(projectId), prev);
}

const findItem = (qc: QueryClient, projectId: string, itemId: string) =>
  qc.getQueryData<ItemsData>(projectKeys.items(projectId))?.items.find((i) => i.id === itemId);

/**
 * Write order per item. Rapid edits overlap (⇧→ three times): a response or
 * re-read from an earlier write must not land over a newer optimistic value,
 * so each write takes a number and only the latest may touch the cache.
 */
const writeSeq = new Map<string, number>();
function beginWrite(itemId: string) {
  const n = (writeSeq.get(itemId) ?? 0) + 1;
  writeSeq.set(itemId, n);
  return n;
}
const isLatest = (itemId: string, n: number) => writeSeq.get(itemId) === n;

/** Re-read one item after a write so server-side effects (workflows) land. */
async function reconcile(qc: QueryClient, projectId: string, itemId: string, seq: number) {
  try {
    const fresh = await api.fetchItem(itemId);
    // A newer write is in flight: its own re-read will reconcile.
    if (fresh && isLatest(itemId, seq)) patchItem(qc, projectId, itemId, () => fresh);
  } catch {
    // The optimistic value stays; the next refresh reconciles.
  }
}

// ─── Fields ─────────────────────────────────────────────────────────────────

export function withValue(item: Item, fieldId: string, value: FieldValue | null): Item {
  const values = { ...item.values };
  if (value) values[fieldId] = value;
  else delete values[fieldId];
  return { ...item, values };
}

/** Set one field on items: optimistic, ordered per item, reverted on failure. Returns Undo. */
export async function setFieldWrite(
  qc: QueryClient,
  projectId: string,
  itemIds: string[],
  field: Field,
  value: FieldValue | null,
) {
  const before = new Map(
    itemIds.map((id) => [id, findItem(qc, projectId, id)?.values[field.id] ?? null]),
  );
  const seq = new Map(itemIds.map((id) => [id, beginWrite(id)]));
  patchItems(qc, projectId, (items) =>
    items.map((i) => (before.has(i.id) ? withValue(i, field.id, value) : i)),
  );
  const results = await Promise.allSettled(
    itemIds.map((id) => api.setItemField(projectId, id, field, value)),
  );
  const failed = itemIds.filter((_, n) => results[n]!.status === "rejected");
  if (failed.length) {
    // Revert only where no newer write has landed on top since.
    const revert = new Set(failed.filter((id) => isLatest(id, seq.get(id)!)));
    patchItems(qc, projectId, (items) =>
      items.map((i) => (revert.has(i.id) ? withValue(i, field.id, before.get(i.id) ?? null) : i)),
    );
    const reason = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
    throw Object.assign(new Error(errorText(reason.reason, `Couldn't update ${field.name}`)), {
      failed,
    });
  }
  if (itemIds.length === 1) void reconcile(qc, projectId, itemIds[0]!, seq.get(itemIds[0]!)!);
  /** Undo: write each item's previous value back. */
  return async () => {
    for (const id of itemIds) beginWrite(id);
    patchItems(qc, projectId, (items) =>
      items.map((i) => (before.has(i.id) ? withValue(i, field.id, before.get(i.id) ?? null) : i)),
    );
    await Promise.all(
      itemIds.map((id) => api.setItemField(projectId, id, field, before.get(id) ?? null)),
    );
  };
}

export function useSetField(projectId: string | undefined) {
  const qc = useQueryClient();
  return useCallback(
    (itemIds: string[], field: Field, value: FieldValue | null) =>
      projectId ? setFieldWrite(qc, projectId, itemIds, field, value) : Promise.resolve(undefined),
    [qc, projectId],
  );
}

// ─── Order ──────────────────────────────────────────────────────────────────

export function reorder(items: Item[], itemId: string, afterId: string | null) {
  const moving = items.find((i) => i.id === itemId);
  if (!moving) return items;
  const rest = items.filter((i) => i.id !== itemId);
  const at = afterId ? rest.findIndex((i) => i.id === afterId) + 1 : 0;
  return [...rest.slice(0, at), moving, ...rest.slice(at)];
}

export function useMoveItem(projectId: string | undefined) {
  const qc = useQueryClient();
  return useCallback(
    async (itemId: string, afterId: string | null) => {
      if (!projectId) return;
      const list = qc.getQueryData<ItemsData>(projectKeys.items(projectId))?.items ?? [];
      const index = list.findIndex((i) => i.id === itemId);
      const previousAfter = index > 0 ? list[index - 1]!.id : null;
      patchItems(qc, projectId, (items) => reorder(items, itemId, afterId));
      try {
        await api.moveItem(projectId, itemId, afterId);
      } catch (e) {
        // Put just this item back (a snapshot restore would undo newer writes too).
        patchItems(qc, projectId, (items) => reorder(items, itemId, previousAfter));
        throw new Error(errorText(e, "Couldn't move the item"));
      }
      return async () => {
        patchItems(qc, projectId, (items) => reorder(items, itemId, previousAfter));
        await api.moveItem(projectId, itemId, previousAfter);
      };
    },
    [qc, projectId],
  );
}

// ─── Membership ─────────────────────────────────────────────────────────────

/** Keep the meta's Archived count in step with archive / restore. */
function bumpArchived(qc: QueryClient, projectId: string, delta: number) {
  qc.setQueriesData<ProjectMeta>({ queryKey: ["projects", "meta"] }, (m) =>
    m && m.id === projectId && m.archivedCount != null
      ? { ...m, archivedCount: Math.max(0, m.archivedCount + delta) }
      : m,
  );
}

export function useArchiveItems(projectId: string | undefined) {
  const qc = useQueryClient();
  return useCallback(
    async (itemIds: string[], archived = true) => {
      if (!projectId) return;
      const ids = new Set(itemIds);
      const prev = patchItems(qc, projectId, (items) => items.filter((i) => !ids.has(i.id)));
      const results = await Promise.allSettled(
        itemIds.map((id) => api.archiveItem(projectId, id, archived)),
      );
      if (results.some((r) => r.status === "rejected")) {
        restoreItems(qc, projectId, prev);
        throw new Error(
          `Couldn't ${archived ? "archive" : "restore"} ${itemIds.length === 1 ? "the item" : "every item"}`,
        );
      }
      void qc.invalidateQueries({ queryKey: projectKeys.items(projectId, true) });
      const delta = (archived ? 1 : -1) * itemIds.length;
      bumpArchived(qc, projectId, delta);
      return async () => {
        restoreItems(qc, projectId, prev);
        bumpArchived(qc, projectId, -delta);
        await Promise.all(itemIds.map((id) => api.archiveItem(projectId, id, !archived)));
      };
    },
    [qc, projectId],
  );
}

export function useRemoveItems(projectId: string | undefined) {
  const qc = useQueryClient();
  return useCallback(
    async (itemIds: string[]) => {
      if (!projectId) return;
      const ids = new Set(itemIds);
      const removed =
        qc
          .getQueryData<ItemsData>(projectKeys.items(projectId))
          ?.items.filter((i) => ids.has(i.id)) ?? [];
      const prev = patchItems(qc, projectId, (items) => items.filter((i) => !ids.has(i.id)));
      try {
        await Promise.all(itemIds.map((id) => api.removeItem(projectId, id)));
      } catch (e) {
        restoreItems(qc, projectId, prev);
        throw new Error(errorText(e, "Couldn't remove the item"));
      }
      // Undo re-adds issues/PRs; drafts can't be re-added (GitHub deletes them).
      const restorable = removed.filter((i) => i.content.id && i.content.type !== "DraftIssue");
      if (!restorable.length) return undefined;
      return async () => {
        for (const i of restorable) await api.addExisting(projectId, i.content.id!);
        await qc.invalidateQueries({ queryKey: projectKeys.items(projectId) });
      };
    },
    [qc, projectId],
  );
}

// ─── Create (composer) ──────────────────────────────────────────────────────

export type CreateDestination =
  | { kind: "draft" }
  | { kind: "issue"; repo: string }
  | { kind: "existing"; contentId: string };

export interface CreateRequest {
  projectId: string;
  title: string;
  destination: CreateDestination;
  /** Field values from the group/lane. */
  values: { field: Field; value: FieldValue }[];
  /** Manual order: the item displayed above (null for the top). Undefined: don't position. */
  afterId?: string | null;
  /** Retry state from a previous partial failure. */
  resume?: CreateProgress;
}

/** What already succeeded, so a retry never duplicates (scenario 6). */
export interface CreateProgress {
  contentId?: string;
  itemId?: string;
  valuesDone?: string[];
  positioned?: boolean;
}

export class PartialCreate extends Error {
  constructor(
    public step: "add" | "values" | "position",
    public progress: CreateProgress,
    cause: unknown,
  ) {
    super(
      step === "add"
        ? "Created the issue but couldn't add it to the project"
        : step === "values"
          ? "Added the item but couldn't set its fields"
          : "Added the item but couldn't place it",
    );
    this.cause = cause;
  }
}

export async function createItem(qc: QueryClient, req: CreateRequest): Promise<string> {
  const p: CreateProgress = { ...req.resume };
  // 1. Create or locate content, then add to the project.
  if (!p.itemId) {
    if (req.destination.kind === "draft") {
      const item = await api.addDraft(req.projectId, req.title);
      p.itemId = item.id;
      patchItems(qc, req.projectId, (items) => [...items, item]);
    } else {
      if (!p.contentId)
        p.contentId =
          req.destination.kind === "issue"
            ? await api.createIssue(req.destination.repo, req.title)
            : req.destination.contentId;
      try {
        p.itemId = await api.addExisting(req.projectId, p.contentId);
      } catch (e) {
        throw new PartialCreate("add", p, e);
      }
    }
  }
  // 2. Field values for the group/lane.
  const done = new Set(p.valuesDone);
  try {
    await Promise.all(
      req.values
        .filter((v) => !done.has(v.field.id))
        .map(async (v) => {
          await api.setItemField(req.projectId, p.itemId!, v.field, v.value);
          done.add(v.field.id);
        }),
    );
  } catch (e) {
    p.valuesDone = [...done];
    throw new PartialCreate("values", p, e);
  }
  p.valuesDone = [...done];
  // 3. Manual order: place it where it was made.
  if (req.afterId !== undefined && !p.positioned) {
    try {
      await api.moveItem(req.projectId, p.itemId, req.afterId);
      p.positioned = true;
    } catch (e) {
      throw new PartialCreate("position", p, e);
    }
  }
  // Bring the confirmed item into the cache at its place.
  const fresh = await api.fetchItem(p.itemId);
  if (fresh)
    patchItems(qc, req.projectId, (items) => {
      const without = items.filter((i) => i.id !== fresh.id);
      if (req.afterId === undefined) return [...without, fresh];
      return reorder([...without, fresh], fresh.id, req.afterId);
    });
  return p.itemId;
}

export function useConvertDraft(projectId: string | undefined) {
  const qc = useQueryClient();
  return useCallback(
    async (itemId: string, repositoryId: string) => {
      if (!projectId) return;
      await api.convertDraft(itemId, repositoryId);
      await reconcile(qc, projectId, itemId, beginWrite(itemId));
    },
    [qc, projectId],
  );
}

// ─── Content (shared by every project the issue is in) ──────────────────────

export function useUpdateContent() {
  const qc = useQueryClient();
  return useCallback(
    async (
      content: ItemContent,
      patch: { title?: string; body?: string; state?: "open" | "closed"; stateReason?: string },
    ) => {
      if (!content.id) return;
      const before = { title: content.title, state: content.state };
      patchContent(qc, content.id, (c) => ({
        ...c,
        ...(patch.title != null ? { title: patch.title } : {}),
        ...(patch.state ? { state: patch.state === "open" ? "OPEN" : "CLOSED" } : {}),
      }));
      try {
        if (content.type === "DraftIssue")
          await api.updateDraft(content.id, { title: patch.title, body: patch.body });
        else
          await api.updateIssue(content, {
            ...(patch.title != null ? { title: patch.title } : {}),
            ...(patch.body != null ? { body: patch.body } : {}),
            ...(patch.state ? { state: patch.state } : {}),
            ...(patch.stateReason ? { state_reason: patch.stateReason } : {}),
          });
        if (patch.body != null)
          qc.setQueryData(projectKeys.detail(content.id), (d: { body: string } | undefined) =>
            d ? { ...d, body: patch.body! } : d,
          );
      } catch (e) {
        patchContent(qc, content.id, (c) => ({ ...c, ...before }));
        throw new Error(errorText(e, "Couldn't save"));
      }
    },
    [qc],
  );
}

export function useSetAssignees() {
  const qc = useQueryClient();
  return useCallback(
    async (content: ItemContent, next: { login: string; avatarUrl: string }[]) => {
      if (!content.id) return;
      const before = content.assignees;
      const add = next.filter((n) => !before.some((b) => b.login === n.login)).map((n) => n.login);
      const remove = before
        .filter((b) => !next.some((n) => n.login === b.login))
        .map((b) => b.login);
      patchContent(qc, content.id, (c) => ({ ...c, assignees: next }));
      try {
        await api.setAssignees(content, add, remove);
      } catch (e) {
        patchContent(qc, content.id, (c) => ({ ...c, assignees: before }));
        throw new Error(errorText(e, "Couldn't update assignees"));
      }
    },
    [qc],
  );
}

export function useSetLabels() {
  const qc = useQueryClient();
  return useCallback(
    async (content: ItemContent, next: ItemContent["labels"]) => {
      if (!content.id) return;
      const before = content.labels;
      patchContent(qc, content.id, (c) => ({ ...c, labels: next }));
      try {
        await api.setLabels(
          content,
          next.map((l) => l.name),
        );
      } catch (e) {
        patchContent(qc, content.id, (c) => ({ ...c, labels: before }));
        throw new Error(errorText(e, "Couldn't update labels"));
      }
    },
    [qc],
  );
}

export function useSetMilestone() {
  const qc = useQueryClient();
  return useCallback(
    async (
      content: ItemContent,
      next: { id: string; title: string; dueOn: string | null; number: number } | null,
    ) => {
      if (!content.id) return;
      const before = content.milestone;
      patchContent(qc, content.id, (c) => ({
        ...c,
        milestone: next ? { id: next.id, title: next.title, dueOn: next.dueOn } : null,
      }));
      try {
        await api.setMilestone(content, next?.number ?? null);
      } catch (e) {
        patchContent(qc, content.id, (c) => ({ ...c, milestone: before }));
        throw new Error(errorText(e, "Couldn't update milestone"));
      }
    },
    [qc],
  );
}

// ─── Views & project ────────────────────────────────────────────────────────

export function patchMeta(
  qc: QueryClient,
  metaKey: readonly unknown[],
  fn: (m: ProjectMeta) => ProjectMeta,
) {
  const prev = qc.getQueryData<ProjectMeta>(metaKey);
  if (prev) qc.setQueryData<ProjectMeta>(metaKey, fn(prev));
  return prev;
}

export function useViewWrites(metaKey: readonly unknown[], projectId: string | undefined) {
  const qc = useQueryClient();
  return {
    create: useCallback(
      async (name: string, layout: View["layout"]) => {
        if (!projectId) throw new Error("Project not loaded");
        const view = await api.createView(projectId, name, layout);
        patchMeta(qc, metaKey, (m) => ({ ...m, views: [...m.views, view] }));
        return view;
      },
      [qc, metaKey, projectId],
    ),
    update: useCallback(
      async (viewId: string, patch: Parameters<typeof api.updateView>[1]) => {
        const prev = patchMeta(qc, metaKey, (m) => ({
          ...m,
          views: m.views.map((v) =>
            v.id === viewId
              ? {
                  ...v,
                  ...(patch.name != null ? { name: patch.name } : {}),
                  ...(patch.layout ? { layout: patch.layout } : {}),
                  ...(patch.filter != null ? { filter: patch.filter || null } : {}),
                  ...(patch.visibleFieldIds ? { visibleFieldIds: patch.visibleFieldIds } : {}),
                }
              : v,
          ),
        }));
        try {
          await api.updateView(viewId, patch);
        } catch (e) {
          if (prev) qc.setQueryData(metaKey, prev);
          throw new Error(errorText(e, "Couldn't save the view"));
        }
      },
      [qc, metaKey],
    ),
    remove: useCallback(
      async (viewId: string) => {
        const prev = patchMeta(qc, metaKey, (m) => ({
          ...m,
          views: m.views.filter((v) => v.id !== viewId),
        }));
        try {
          await api.deleteView(viewId);
        } catch (e) {
          if (prev) qc.setQueryData(metaKey, prev);
          throw new Error(errorText(e, "Couldn't delete the view"));
        }
      },
      [qc, metaKey],
    ),
  };
}

export function useUpdateProject(metaKey: readonly unknown[], projectId: string | undefined) {
  const qc = useQueryClient();
  return useCallback(
    async (patch: Parameters<typeof api.updateProject>[1]) => {
      if (!projectId) return;
      const prev = patchMeta(qc, metaKey, (m) => ({ ...m, ...patch }));
      try {
        await api.updateProject(projectId, patch);
        void qc.invalidateQueries({ queryKey: ["projects", "owner"] });
      } catch (e) {
        if (prev) qc.setQueryData(metaKey, prev);
        throw new Error(errorText(e, "Couldn't update the project"));
      }
    },
    [qc, metaKey, projectId],
  );
}

export function errorText(e: unknown, fallback: string) {
  const status = (e as { status?: number })?.status;
  if (status === 403) return `${fallback}: you don't have permission`;
  if (status === 404) return `${fallback}: not found`;
  const msg = e instanceof Error ? e.message : "";
  if (/permission|not authorized|must have/i.test(msg))
    return `${fallback}: you don't have permission`;
  return fallback;
}
