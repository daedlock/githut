/**
 * Optimistic writes for GitHub Projects (docs/design/projects.md §0.3, §5.6).
 * Each write patches the cache at once, reverts on failure, and returns what
 * an Undo needs. Field edits are silent; moves/archives/bulk edits notify.
 */
import { type QueryClient, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect } from "react";
import { issueKeys } from "@/app/features/issues/keys";
import * as api from "./api";
import { errorText } from "./errors";
import { type ItemsData, projectKeys } from "./queries";
import type {
  Field,
  FieldValue,
  Item,
  ItemContent,
  Label,
  Person,
  ProjectMeta,
  View,
} from "./types";

export { errorText } from "./errors";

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

/**
 * Put items back where they were in `before`, each after its nearest earlier
 * neighbour that is still listed. A snapshot restore would also undo newer writes.
 */
export function putBack(items: Item[], before: Item[], ids: ReadonlySet<string>) {
  const out = [...items];
  const present = new Set(items.map((i) => i.id));
  before.forEach((item, n) => {
    if (!ids.has(item.id) || present.has(item.id)) return;
    let at = 0;
    for (let i = n - 1; i >= 0; i--) {
      if (!present.has(before[i]!.id)) continue;
      at = out.findIndex((x) => x.id === before[i]!.id) + 1;
      break;
    }
    out.splice(at, 0, item);
    present.add(item.id);
  });
  return out;
}

/** The first failure of a batch, rethrown as is (so it can be explained) with the ids that failed. */
function throwFailed(ids: string[], results: PromiseSettledResult<unknown>[]) {
  const failed = ids.filter((_, n) => results[n]!.status === "rejected");
  if (!failed.length) return;
  const { reason } = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
  throw Object.assign(reason instanceof Error ? reason : new Error(String(reason)), { failed });
}
/** Which items a failed batch left unchanged. */
export const failedIds = (e: unknown) => (e as { failed?: string[] } | null)?.failed ?? null;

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
  // The edit may have moved the item in or out of a filter GitHub evaluates.
  void qc.invalidateQueries({ queryKey: projectKeys.members(projectId) });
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
    throwFailed(itemIds, results);
  }
  if (itemIds.length === 1) void reconcile(qc, projectId, itemIds[0]!, seq.get(itemIds[0]!)!);
  /** Undo: write each item's previous value back. */
  return async () => {
    const undoSeq = new Map(itemIds.map((id) => [id, beginWrite(id)]));
    patchItems(qc, projectId, (items) =>
      items.map((i) => (before.has(i.id) ? withValue(i, field.id, before.get(i.id) ?? null) : i)),
    );
    const undone = await Promise.allSettled(
      itemIds.map((id) => api.setItemField(projectId, id, field, before.get(id) ?? null)),
    );
    // What couldn't be undone still has the new value.
    const kept = new Set(
      itemIds.filter((id, n) => undone[n]!.status === "rejected" && isLatest(id, undoSeq.get(id)!)),
    );
    if (kept.size)
      patchItems(qc, projectId, (items) =>
        items.map((i) => (kept.has(i.id) ? withValue(i, field.id, value) : i)),
      );
    throwFailed(itemIds, undone);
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
        throw e;
      }
      return async () => {
        patchItems(qc, projectId, (items) => reorder(items, itemId, previousAfter));
        try {
          await api.moveItem(projectId, itemId, previousAfter);
        } catch (e) {
          patchItems(qc, projectId, (items) => reorder(items, itemId, afterId));
          throw e;
        }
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

/** Archive (or restore) items. Ones GitHub refuses go back to their place; the rest stay done. */
export async function archiveWrite(
  qc: QueryClient,
  projectId: string,
  itemIds: string[],
  archived = true,
) {
  const from = projectKeys.items(projectId, !archived);
  const to = projectKeys.items(projectId, archived);
  const before = qc.getQueryData<ItemsData>(from)?.items ?? [];
  const patch = (fn: (items: Item[]) => Item[]) =>
    qc.setQueryData<ItemsData>(from, (d) => (d ? { ...d, items: fn(d.items) } : d));
  const run = async (ids: string[], on: boolean) => {
    const set = new Set(ids);
    const take = (items: Item[]) => items.filter((i) => !set.has(i.id));
    const back = (which: ReadonlySet<string>) => (items: Item[]) => putBack(items, before, which);
    patch(on ? take : back(set));
    const results = await Promise.allSettled(
      ids.map((id) => api.archiveItem(projectId, id, on ? archived : !archived)),
    );
    const failed = new Set(ids.filter((_, n) => results[n]!.status === "rejected"));
    if (failed.size) patch(on ? back(failed) : (items) => items.filter((i) => !failed.has(i.id)));
    const done = ids.length - failed.size;
    bumpArchived(qc, projectId, (on === archived ? 1 : -1) * done);
    if (done) void qc.invalidateQueries({ queryKey: to });
    throwFailed(ids, results);
  };
  await run(itemIds, true);
  return () => run(itemIds, false);
}

export function useArchiveItems(projectId: string | undefined) {
  const qc = useQueryClient();
  return useCallback(
    (itemIds: string[], archived = true) =>
      projectId ? archiveWrite(qc, projectId, itemIds, archived) : Promise.resolve(undefined),
    [qc, projectId],
  );
}

const projectFields = (qc: QueryClient, projectId: string) =>
  qc
    .getQueriesData<ProjectMeta>({ queryKey: ["projects", "meta"] })
    .find(([, m]) => m?.id === projectId)?.[1]?.fields ?? [];

/**
 * Remove items from the project. Undo adds the issue or pull request again,
 * which GitHub treats as a new item, so its field values and place are written
 * back one by one. Drafts are deleted by GitHub and can't come back.
 */
export async function removeWrite(qc: QueryClient, projectId: string, itemIds: string[]) {
  const ids = new Set(itemIds);
  const before = qc.getQueryData<ItemsData>(projectKeys.items(projectId))?.items ?? [];
  patchItems(qc, projectId, (items) => items.filter((i) => !ids.has(i.id)));
  const results = await Promise.allSettled(itemIds.map((id) => api.removeItem(projectId, id)));
  const failed = new Set(itemIds.filter((_, n) => results[n]!.status === "rejected"));
  if (failed.size) patchItems(qc, projectId, (items) => putBack(items, before, failed));
  throwFailed(itemIds, results);
  const restorable = before.filter(
    (i) => ids.has(i.id) && i.content.id && i.content.type !== "DraftIssue",
  );
  if (!restorable.length) return undefined;
  return async () => {
    const fields = new Map(projectFields(qc, projectId).map((f) => [f.id, f]));
    /** Restored items have new ids; later ones may sit after them. */
    const renamed = new Map<string, string>();
    const incomplete = new Set<string>();
    let cause: unknown;
    try {
      for (const item of restorable) {
        const itemId = await api.addExisting(projectId, item.content.id!);
        renamed.set(item.id, itemId);
        const listed = qc.getQueryData<ItemsData>(projectKeys.items(projectId))?.items ?? [];
        const above = before
          .slice(0, before.indexOf(item))
          .reverse()
          .map((i) => renamed.get(i.id) ?? i.id)
          .find((id) => listed.some((i) => i.id === id) || [...renamed.values()].includes(id));
        const writes = Object.entries(item.values).flatMap(([fieldId, value]) => {
          const field = fields.get(fieldId);
          // The title belongs to the issue, not to the project.
          if (!field || field.dataType === "TITLE") return [];
          return [
            api.setItemField(projectId, itemId, field, value).catch((e) => {
              incomplete.add(field.name);
              cause ??= e;
            }),
          ];
        });
        await Promise.all([
          ...writes,
          api.moveItem(projectId, itemId, above ?? null).catch((e) => {
            incomplete.add("its position");
            cause ??= e;
          }),
        ]);
      }
    } finally {
      await qc.invalidateQueries({ queryKey: projectKeys.items(projectId) });
    }
    if (incomplete.size)
      throw new Error(
        errorText(cause, `The item is back, but without ${[...incomplete].join(", ")}`),
      );
  };
}

export function useRemoveItems(projectId: string | undefined) {
  const qc = useQueryClient();
  return useCallback(
    (itemIds: string[]) =>
      projectId ? removeWrite(qc, projectId, itemIds) : Promise.resolve(undefined),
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

export type ContentPatch = {
  title?: string;
  body?: string;
  state?: "open" | "closed";
  stateReason?: "completed" | "not_planned" | "reopened";
};

export async function updateContentWrite(
  qc: QueryClient,
  content: ItemContent,
  patch: ContentPatch,
) {
  if (!content.id) return;
  const { id } = content;
  const detailKey = projectKeys.detail(id);
  const before = {
    ...(patch.title != null ? { title: content.title } : {}),
    ...(patch.state ? { state: content.state, stateReason: content.stateReason } : {}),
  };
  const bodyBefore = qc.getQueryData<{ body: string }>(detailKey)?.body;
  const setBody = (body: string) =>
    qc.setQueryData(detailKey, (d: { body: string } | undefined) => (d ? { ...d, body } : d));
  patchContent(qc, id, (c) => ({
    ...c,
    ...(patch.title != null ? { title: patch.title } : {}),
    ...(patch.state === "open" ? { state: "OPEN", stateReason: null } : {}),
    ...(patch.state === "closed"
      ? {
          state: "CLOSED",
          stateReason: patch.stateReason === "not_planned" ? "NOT_PLANNED" : "COMPLETED",
        }
      : {}),
  }));
  if (patch.body != null) setBody(patch.body);
  try {
    if (content.type === "DraftIssue")
      await api.updateDraft(id, {
        ...(patch.title != null ? { title: patch.title } : {}),
        ...(patch.body != null ? { body: patch.body } : {}),
      });
    else
      await api.updateIssue(content, {
        ...(patch.title != null ? { title: patch.title } : {}),
        ...(patch.body != null ? { body: patch.body } : {}),
        ...(patch.state ? { state: patch.state } : {}),
        ...(patch.stateReason ? { state_reason: patch.stateReason } : {}),
      });
  } catch (e) {
    patchContent(qc, id, (c) => ({ ...c, ...before }));
    if (patch.body != null && bodyBefore != null) setBody(bodyBefore);
    throw e;
  }
  // The issue's own page and lists show the same title, text and state.
  if (content.repository && content.number != null) {
    const { owner, name } = content.repository;
    for (const queryKey of [
      issueKeys.detail(owner, name, content.number),
      issueKeys.timeline(owner, name, content.number),
      issueKeys.all(owner, name),
    ])
      void qc.invalidateQueries({ queryKey });
  }
}

export function useUpdateContent() {
  const qc = useQueryClient();
  return useCallback(
    (content: ItemContent, patch: ContentPatch) => updateContentWrite(qc, content, patch),
    [qc],
  );
}

/** Set edits go out one at a time per issue, so adding then removing the same label ends removed. */
const queues = new Map<string, Promise<unknown>>();
function inOrder<T>(contentId: string, run: () => Promise<T>): Promise<T> {
  const next = (queues.get(contentId) ?? Promise.resolve()).catch(() => {}).then(run);
  queues.set(contentId, next);
  void next
    .finally(() => {
      if (queues.get(contentId) === next) queues.delete(contentId);
    })
    .catch(() => {});
  return next;
}

/**
 * Add to and remove from a set on the issue as it is now. `next` lists are
 * avoided on purpose: they would drop members we hadn't loaded.
 */
function applySet<T>(list: T[], add: T[], remove: T[], key: (x: T) => string) {
  const drop = new Set(remove.map(key));
  const kept = list.filter((x) => !drop.has(key(x)));
  const have = new Set(kept.map(key));
  return [...kept, ...add.filter((x) => !have.has(key(x)))];
}

interface SetEdit<T> {
  list: (c: ItemContent) => T[];
  patch: (c: ItemContent, next: T[]) => ItemContent;
  key: (x: T) => string;
  send: (c: ItemContent, add: string[], remove: string[]) => Promise<unknown>;
}

const assigneeSet: SetEdit<Person> = {
  list: (c) => c.assignees,
  patch: (c, assignees) => ({ ...c, assignees }),
  key: (p) => p.login,
  send: (...args) => api.setAssignees(...args),
};
const labelSet: SetEdit<Label> = {
  list: (c) => c.labels,
  patch: (c, labels) => ({ ...c, labels }),
  key: (l) => l.name,
  send: (...args) => api.setLabels(...args),
};

const latestContent = (qc: QueryClient, content: ItemContent) => {
  for (const [, data] of qc.getQueriesData<ItemsData>({ queryKey: ["projects", "items"] })) {
    const hit = data?.items.find((i) => i.content.id === content.id);
    if (hit) return hit.content;
  }
  return content;
};

/** Returns Undo, which reverses only what this edit really changed. */
async function editSet<T>(
  qc: QueryClient,
  set: SetEdit<T>,
  content: ItemContent,
  add: T[],
  remove: T[],
): Promise<() => Promise<void>> {
  const { id } = content;
  if (!id || (!add.length && !remove.length)) return async () => {};
  const have = new Set(set.list(latestContent(qc, content)).map(set.key));
  const added = add.filter((x) => !have.has(set.key(x)));
  const removed = remove.filter((x) => have.has(set.key(x)));
  const run = async (a: T[], r: T[], backA: T[], backR: T[]) => {
    const apply = (x: T[], y: T[]) =>
      patchContent(qc, id, (c) => set.patch(c, applySet(set.list(c), x, y, set.key)));
    apply(a, r);
    try {
      await inOrder(id, () => set.send(content, a.map(set.key), r.map(set.key)));
    } catch (e) {
      apply(backA, backR);
      throw e;
    }
  };
  await run(add, remove, removed, added);
  return async () => {
    if (added.length || removed.length) await run(removed, added, added, removed);
  };
}

export const editAssignees = (
  qc: QueryClient,
  content: ItemContent,
  add: Person[],
  remove: Person[],
) => editSet(qc, assigneeSet, content, add, remove);

export const editLabels = (qc: QueryClient, content: ItemContent, add: Label[], remove: Label[]) =>
  editSet(qc, labelSet, content, add, remove);

/** Assignee or label edits on any number of issues. Throws the first failure; returns Undo. */
export function useEditSet<T extends Person | Label>(
  edit: (
    qc: QueryClient,
    content: ItemContent,
    add: T[],
    remove: T[],
  ) => Promise<() => Promise<void>>,
) {
  const qc = useQueryClient();
  return useCallback(
    async (contents: ItemContent[], add: T[], remove: T[]) => {
      const ids = contents.map((c) => c.id ?? "");
      const results = await Promise.allSettled(contents.map((c) => edit(qc, c, add, remove)));
      throwFailed(ids, results);
      return async () => {
        const undos = results.flatMap((r) => (r.status === "fulfilled" ? [r.value()] : []));
        throwFailed(ids, await Promise.allSettled(undos));
      };
    },
    [qc, edit],
  );
}

/** Load the labels past the first page for an issue that has more, so a picker shows them all. */
export function useAllLabels(content: ItemContent | null | undefined, enabled = true) {
  const qc = useQueryClient();
  const id = enabled && content && content.moreLabels > 0 ? content.id : null;
  useEffect(() => {
    if (!id) return;
    let live = true;
    // Best effort: edits are diffs, so an incomplete list is only a display gap.
    void api.fetchContentLabels(id).then(
      (labels) => live && patchContent(qc, id, (c) => ({ ...c, labels, moreLabels: 0 })),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [qc, id]);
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
        throw e;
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
        if (!projectId) throw new Error("The project is still loading.");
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
          throw e;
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
          throw e;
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
        throw e;
      }
    },
    [qc, metaKey, projectId],
  );
}
