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
import { inOrder, noteMove, openSlot, track, watchWrites, writing } from "./writeQueue";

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

export type Undo = () => Promise<void>;

/**
 * The first failure of a batch, rethrown as is (so it can be explained) with
 * the ids that failed and, when some went through, an Undo for those.
 */
function throwFailed(ids: string[], results: PromiseSettledResult<unknown>[], undo?: Undo) {
  const failed = ids.filter((_, n) => results[n]!.status === "rejected");
  if (!failed.length) return;
  const { reason } = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
  throw Object.assign(reason instanceof Error ? reason : new Error(String(reason)), {
    failed,
    undo,
  });
}
/** Which items a failed batch left unchanged. */
export const failedIds = (e: unknown) => (e as { failed?: string[] } | null)?.failed ?? null;

const someFailed = (results: PromiseSettledResult<unknown>[]) =>
  results.some((r) => r.status === "rejected");
/** Undo for the part of a failed batch that went through. */
export const undoOf = (e: unknown) => (e as { undo?: Undo } | null)?.undo;

const findItem = (qc: QueryClient, projectId: string, itemId: string) =>
  qc.getQueryData<ItemsData>(projectKeys.items(projectId))?.items.find((i) => i.id === itemId);

/** Projects whose loaded items include an issue: its edits show in all of them. */
const projectsWith = (qc: QueryClient, contentId: string) =>
  qc
    .getQueriesData<ItemsData>({ queryKey: ["projects", "items"] })
    .flatMap(([key, data]) =>
      data?.items.some((i) => i.content.id === contentId) ? [key[2] as string] : [],
    );

/** Re-read one item after a write so server-side effects (workflows) land. */
async function reconcile(qc: QueryClient, projectId: string, itemId: string) {
  const contentId = findItem(qc, projectId, itemId)?.content.id;
  const itemCurrent = watchWrites(itemId);
  const contentCurrent = contentId ? watchWrites(contentId) : () => true;
  // A newer write is in flight: its own re-read will reconcile.
  if (!itemCurrent()) return;
  try {
    const fresh = await api.fetchItem(itemId);
    if (fresh && itemCurrent())
      patchItem(qc, projectId, itemId, (i) =>
        contentCurrent() ? fresh : { ...fresh, content: i.content },
      );
  } catch {
    // The optimistic value stays; the next refresh reconciles.
  }
  // The edit may have moved the item in or out of a filter GitHub evaluates.
  void qc.invalidateQueries({ queryKey: projectKeys.members(projectId) });
}

/** Load the item list again in the background (after the writes in flight). */
const reloadItems = (qc: QueryClient, projectId: string) =>
  void qc.invalidateQueries({ queryKey: projectKeys.items(projectId) });

// ─── Fields ─────────────────────────────────────────────────────────────────

export function withValue(item: Item, fieldId: string, value: FieldValue | null): Item {
  const values = { ...item.values };
  if (value) values[fieldId] = value;
  else delete values[fieldId];
  return { ...item, values };
}

/**
 * Write a field's value per item: shown at once, sent in order per item. A
 * failed one goes back to what GitHub holds, unless a newer edit is showing.
 * `before` collects the values the writes replace.
 */
function sendField(
  qc: QueryClient,
  projectId: string,
  field: Field,
  next: ReadonlyMap<string, FieldValue | null>,
  before = new Map<string, FieldValue | null>(),
) {
  const show = (id: string, value: FieldValue | null) =>
    patchItem(qc, projectId, id, (i) => withValue(i, field.id, value));
  const ids = [...next.keys()];
  return track(
    qc,
    [projectId],
    () => {
      const writes = ids.map((id) => ({
        id,
        value: next.get(id)!,
        done: writing(id),
        slot: openSlot<FieldValue | null>(
          `${id}|${field.id}`,
          findItem(qc, projectId, id)?.values[field.id] ?? null,
        ),
      }));
      patchItems(qc, projectId, (items) =>
        items.map((i) => (next.has(i.id) ? withValue(i, field.id, next.get(i.id)!) : i)),
      );
      return Promise.allSettled(
        writes.map(({ id, value, done, slot }) =>
          inOrder(id, async () => {
            before.set(id, slot.confirmed());
            try {
              await api.setItemField(projectId, id, field, value);
              slot.landed(value);
            } catch (e) {
              if (slot.failed()) show(id, slot.confirmed());
              throw e;
            } finally {
              done();
            }
          }),
        ),
      );
    },
    // One saved item is read again on its own; a batch reloads the list once.
    (results) => ids.length > 1 || someFailed(results),
  );
}

/** Set one field on items: optimistic, ordered per item, reverted on failure. Returns Undo. */
export async function setFieldWrite(
  qc: QueryClient,
  projectId: string,
  itemIds: string[],
  field: Field,
  value: FieldValue | null,
): Promise<Undo> {
  const before = new Map<string, FieldValue | null>();
  const results = await sendField(
    qc,
    projectId,
    field,
    new Map(itemIds.map((id) => [id, value])),
    before,
  );
  const done = itemIds.filter((_, n) => results[n]!.status === "fulfilled");
  /** Undo: write each item's previous value back. */
  const undo = async () => {
    const undone = await sendField(
      qc,
      projectId,
      field,
      new Map(done.map((id) => [id, before.get(id) ?? null])),
    );
    throwFailed(done, undone);
  };
  throwFailed(itemIds, results, done.length ? undo : undefined);
  if (itemIds.length === 1) void reconcile(qc, projectId, itemIds[0]!);
  return undo;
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
  // Not in the list (or the item itself): stay put rather than jump to the top.
  if (afterId && !at) return items;
  return [...rest.slice(0, at), moving, ...rest.slice(at)];
}

/** What a move to the end goes after; null when the item is there already. */
export const lastOther = (items: Item[], itemId: string) => {
  const last = items.at(-1);
  return !last || last.id === itemId ? null : last.id;
};

/** Move an item in GitHub's order: optimistic, one at a time per project. Returns Undo. */
export async function moveWrite(
  qc: QueryClient,
  projectId: string,
  itemId: string,
  afterId: string | null,
): Promise<Undo> {
  const items = () => qc.getQueryData<ItemsData>(projectKeys.items(projectId))?.items ?? [];
  const above = () => {
    const list = items();
    const index = list.findIndex((i) => i.id === itemId);
    return index > 0 ? list[index - 1]!.id : null;
  };
  const send = (after: string | null, before = { after: null as string | null }) =>
    track(qc, [projectId], () => {
      const slot = openSlot(`${itemId}|position`, above());
      patchItems(qc, projectId, (list) => reorder(list, itemId, after));
      return inOrder(`order:${projectId}`, async () => {
        before.after = slot.confirmed();
        try {
          await api.moveItem(projectId, itemId, after);
          slot.landed(after);
        } catch (e) {
          // Put just this item back (a snapshot restore would undo newer writes too).
          if (slot.failed())
            patchItems(qc, projectId, (list) => reorder(list, itemId, slot.confirmed()));
          throw e;
        }
      });
    });
  const before = { after: null as string | null };
  await send(afterId, before);
  return () => send(before.after);
}

export function useMoveItem(projectId: string | undefined) {
  const qc = useQueryClient();
  return useCallback(
    (itemId: string, afterId: string | null) =>
      projectId ? moveWrite(qc, projectId, itemId, afterId) : Promise.resolve(undefined),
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
  const patchList = (key: typeof from, fn: (items: Item[]) => Item[]) =>
    qc.setQueryData<ItemsData>(key, (d) => (d ? { ...d, items: fn(d.items) } : d));
  const patch = (fn: (items: Item[]) => Item[]) => patchList(from, fn);
  const run = async (ids: string[], on: boolean) => {
    const results = await track(qc, [projectId], () => send(ids, on), someFailed);
    const done = ids.filter((_, n) => results[n]!.status === "fulfilled");
    throwFailed(ids, results, on && done.length ? () => run(done, false) : undefined);
  };
  const send = async (ids: string[], on: boolean) => {
    const set = new Set(ids);
    const take = (items: Item[]) => items.filter((i) => !set.has(i.id));
    const back = (which: ReadonlySet<string>) => (items: Item[]) => putBack(items, before, which);
    patch(on ? take : back(set));
    const moved = before
      .filter((i) => set.has(i.id))
      .map((i) => ({ ...i, isArchived: on ? archived : !archived }));
    const results = await Promise.allSettled(
      ids.map((id) => inOrder(id, () => api.archiveItem(projectId, id, on ? archived : !archived))),
    );
    const failed = new Set(ids.filter((_, n) => results[n]!.status === "rejected"));
    if (failed.size) patch(on ? back(failed) : (items) => items.filter((i) => !failed.has(i.id)));
    const done = ids.filter((id) => !failed.has(id));
    for (const id of done)
      noteMove(
        qc,
        projectId,
        id,
        on ? archived : !archived,
        moved.find((i) => i.id === id),
      );
    // The other list: shown at once if it is loaded, and read again when opened.
    const arrived = moved.filter((i) => !failed.has(i.id));
    patchList(to, (items) => [
      ...items.filter((i) => !done.includes(i.id)),
      ...(on ? arrived : []),
    ]);
    bumpArchived(qc, projectId, (on === archived ? 1 : -1) * done.length);
    if (done.length) void qc.invalidateQueries({ queryKey: to });
    return results;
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
 * back one by one. Drafts are deleted by GitHub and can't come back. When some
 * can't be removed, the error carries their ids and Undo for the others.
 * `loaded` stands in for a project whose items aren't in the cache.
 */
export async function removeWrite(
  qc: QueryClient,
  projectId: string,
  itemIds: string[],
  loaded?: { items: Item[]; fields: Field[] },
): Promise<Undo | undefined> {
  const ids = new Set(itemIds);
  const listed = qc.getQueryData<ItemsData>(projectKeys.items(projectId))?.items ?? [];
  const placed = new Set(listed.map((i) => i.id));
  const before = [...listed, ...(loaded?.items.filter((i) => !placed.has(i.id)) ?? [])];
  const results = await track(
    qc,
    [projectId],
    async () => {
      patchItems(qc, projectId, (items) => items.filter((i) => !ids.has(i.id)));
      const settled = await Promise.allSettled(
        itemIds.map((id) => inOrder(id, () => api.removeItem(projectId, id))),
      );
      const failed = new Set(itemIds.filter((_, n) => settled[n]!.status === "rejected"));
      if (failed.size) patchItems(qc, projectId, (items) => putBack(items, before, failed));
      for (const id of itemIds) if (!failed.has(id)) noteMove(qc, projectId, id, null);
      return settled;
    },
    someFailed,
  );
  const gone = new Set(itemIds.filter((_, n) => results[n]!.status === "fulfilled"));
  const restorable = before.filter(
    (i) => gone.has(i.id) && i.content.id && i.content.type !== "DraftIssue",
  );
  const fieldsBefore = loaded?.fields ?? projectFields(qc, projectId);
  const restore = async () => {
    const live = projectFields(qc, projectId);
    const fields = new Map((live.length ? live : fieldsBefore).map((f) => [f.id, f]));
    /** Restored items have new ids; later ones may sit after them. */
    const renamed = new Map<string, string>();
    const incomplete = new Set<string>();
    let cause: unknown;
    for (const item of restorable) {
      const itemId = await api.addExisting(projectId, item.content.id!);
      renamed.set(item.id, itemId);
      const now = qc.getQueryData<ItemsData>(projectKeys.items(projectId))?.items ?? [];
      const above = before
        .slice(0, before.indexOf(item))
        .reverse()
        .map((i) => renamed.get(i.id) ?? i.id)
        .find((id) => now.some((i) => i.id === id) || [...renamed.values()].includes(id));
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
      // Without the list we don't know its place: GitHub adds it at the end.
      if (placed.has(item.id))
        writes.push(
          api.moveItem(projectId, itemId, above ?? null).catch((e) => {
            incomplete.add("its position");
            cause ??= e;
          }),
        );
      await Promise.all(writes);
    }
    if (incomplete.size)
      throw new Error(
        errorText(cause, `The item is back, but without ${[...incomplete].join(", ")}`),
      );
  };
  const undo = restorable.length
    ? async () => {
        try {
          await track(qc, [projectId], restore);
        } finally {
          await qc.invalidateQueries({ queryKey: projectKeys.items(projectId) });
        }
      }
    : undefined;
  throwFailed(itemIds, results, undo);
  return undo;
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

export const createItem = (qc: QueryClient, req: CreateRequest): Promise<string> =>
  track(qc, [req.projectId], () => create(qc, req));

async function create(qc: QueryClient, req: CreateRequest): Promise<string> {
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
  // It exists by now: failing here would make a retry create it twice.
  const fresh = await api.fetchItem(p.itemId).catch(() => null);
  if (!fresh) reloadItems(qc, req.projectId);
  else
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
      await reconcile(qc, projectId, itemId);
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
  const setBody = (body: string) =>
    qc.setQueryData(detailKey, (d: { body: string } | undefined) => (d ? { ...d, body } : d));
  await track(qc, projectsWith(qc, id), () => {
    const now = latestContent(qc, content);
    const bodyNow = qc.getQueryData<{ body: string }>(detailKey)?.body;
    /** One value the edit changes: its slot, and how to show a value of it. */
    const part = <T>(name: string, current: T, next: T, show: (value: T) => void) => {
      const slot = openSlot(`${id}|${name}`, current);
      show(next);
      return {
        landed: () => slot.landed(next),
        failed: () => slot.failed() && show(slot.confirmed()),
      };
    };
    const show = (over: Partial<ItemContent>) => patchContent(qc, id, (c) => ({ ...c, ...over }));
    const parts = [
      ...(patch.title != null
        ? [part("title", now.title, patch.title, (title) => show({ title }))]
        : []),
      ...(patch.state
        ? [
            part<Pick<ItemContent, "state" | "stateReason">>(
              "state",
              { state: now.state, stateReason: now.stateReason },
              patch.state === "open"
                ? { state: "OPEN", stateReason: null }
                : {
                    state: "CLOSED",
                    stateReason: patch.stateReason === "not_planned" ? "NOT_PLANNED" : "COMPLETED",
                  },
              show,
            ),
          ]
        : []),
      ...(patch.body != null && bodyNow != null
        ? [part("body", bodyNow, patch.body, setBody)]
        : []),
    ];
    const done = writing(id);
    return inOrder(id, async () => {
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
        for (const p of parts) p.landed();
      } catch (e) {
        for (const p of parts) p.failed();
        throw e;
      } finally {
        done();
      }
    });
  });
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
  // One at a time per issue, so adding then removing the same label ends removed.
  const run = (a: T[], r: T[], backA: T[], backR: T[]) =>
    track(qc, projectsWith(qc, id), async () => {
      const apply = (x: T[], y: T[]) =>
        patchContent(qc, id, (c) => set.patch(c, applySet(set.list(c), x, y, set.key)));
      const done = writing(id);
      apply(a, r);
      try {
        await inOrder(id, () => set.send(content, a.map(set.key), r.map(set.key)));
      } catch (e) {
        apply(backA, backR);
        throw e;
      } finally {
        done();
      }
    });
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
      const done = ids.filter((_, n) => results[n]!.status === "fulfilled");
      const undo = async () => {
        const undos = results.flatMap((r) => (r.status === "fulfilled" ? [r.value()] : []));
        throwFailed(done, await Promise.allSettled(undos));
      };
      throwFailed(ids, results, done.length ? undo : undefined);
      return undo;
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
      const { id } = content;
      const show = (milestone: ItemContent["milestone"]) =>
        patchContent(qc, id, (c) => ({ ...c, milestone }));
      const to = next ? { id: next.id, title: next.title, dueOn: next.dueOn } : null;
      await track(qc, projectsWith(qc, id), () => {
        const slot = openSlot(`${id}|milestone`, latestContent(qc, content).milestone);
        const done = writing(id);
        show(to);
        return inOrder(id, async () => {
          try {
            await api.setMilestone(content, next?.number ?? null);
            slot.landed(to);
          } catch (e) {
            if (slot.failed()) show(slot.confirmed());
            throw e;
          } finally {
            done();
          }
        });
      });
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

/** Take back an edit of the project (`before` to `after`), key by key, where it still shows. */
export function revertMeta(
  qc: QueryClient,
  metaKey: readonly unknown[],
  before: ProjectMeta,
  after: ProjectMeta,
) {
  patchMeta(qc, metaKey, (m) => {
    const back = Object.entries(before).filter(([k, v]) => {
      const key = k as keyof ProjectMeta;
      return after[key] !== v && m[key] === after[key];
    });
    return { ...m, ...Object.fromEntries(back) };
  });
  void qc.invalidateQueries({ queryKey: metaKey });
}

/**
 * An optimistic edit of some keys of the project or one of its views, one
 * request at a time. A failure puts back only the keys it changed, unless a
 * newer edit is showing, and reads the project again.
 */
export function editKeys<T extends object>(
  qc: QueryClient,
  metaKey: readonly unknown[],
  id: string,
  read: (m: ProjectMeta) => T | undefined,
  show: (m: ProjectMeta, over: Partial<T>) => ProjectMeta,
  over: Partial<T>,
  send: () => Promise<unknown>,
): Promise<void> {
  const meta = qc.getQueryData<ProjectMeta>(metaKey);
  const now = meta && read(meta);
  const keys = (Object.keys(over) as (keyof T & string)[]).map((key) => ({
    key,
    slot: openSlot<T[keyof T] | undefined>(`${id}|${key}`, now?.[key]),
  }));
  patchMeta(qc, metaKey, (m) => show(m, over));
  return inOrder(`meta:${id}`, async () => {
    try {
      await send();
      const shown = keys.flatMap(({ key, slot }) =>
        slot.landed(over[key]) ? [[key, over[key]]] : [],
      );
      // A refresh that began earlier may have put the old values back.
      patchMeta(qc, metaKey, (m) => show(m, Object.fromEntries(shown)));
    } catch (e) {
      const back = keys.flatMap(({ key, slot }) =>
        slot.failed() ? [[key, slot.confirmed()]] : [],
      );
      if (now) patchMeta(qc, metaKey, (m) => show(m, Object.fromEntries(back)));
      void qc.invalidateQueries({ queryKey: metaKey });
      throw e;
    }
  });
}

export function updateViewWrite(
  qc: QueryClient,
  metaKey: readonly unknown[],
  viewId: string,
  patch: Parameters<typeof api.updateView>[1],
) {
  return editKeys<View>(
    qc,
    metaKey,
    viewId,
    (m) => m.views.find((v) => v.id === viewId),
    (m, over) => ({
      ...m,
      views: m.views.map((v) => (v.id === viewId ? { ...v, ...over } : v)),
    }),
    {
      ...(patch.name != null ? { name: patch.name } : {}),
      ...(patch.layout ? { layout: patch.layout } : {}),
      ...(patch.filter != null ? { filter: patch.filter || null } : {}),
      ...(patch.visibleFieldIds ? { visibleFieldIds: patch.visibleFieldIds } : {}),
    },
    () => api.updateView(viewId, patch),
  );
}

/** Delete a view. If GitHub refuses, just that tab returns, where it was. */
export async function removeViewWrite(
  qc: QueryClient,
  metaKey: readonly unknown[],
  viewId: string,
) {
  const before = patchMeta(qc, metaKey, (m) => ({
    ...m,
    views: m.views.filter((v) => v.id !== viewId),
  }))?.views;
  try {
    await inOrder(`meta:${viewId}`, () => api.deleteView(viewId));
  } catch (e) {
    const at = before?.findIndex((v) => v.id === viewId) ?? -1;
    if (at >= 0)
      patchMeta(qc, metaKey, (m) =>
        m.views.some((v) => v.id === viewId)
          ? m
          : { ...m, views: [...m.views.slice(0, at), before![at]!, ...m.views.slice(at)] },
      );
    void qc.invalidateQueries({ queryKey: metaKey });
    throw e;
  }
}

/** Change the project's own properties. */
export const updateProjectWrite = (
  qc: QueryClient,
  metaKey: readonly unknown[],
  projectId: string,
  patch: Parameters<typeof api.updateProject>[1],
) =>
  editKeys<ProjectMeta>(
    qc,
    metaKey,
    projectId,
    (m) => m,
    (m, over) => ({ ...m, ...over }),
    patch,
    () => api.updateProject(projectId, patch),
  );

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
      (viewId: string, patch: Parameters<typeof api.updateView>[1]) =>
        updateViewWrite(qc, metaKey, viewId, patch),
      [qc, metaKey],
    ),
    remove: useCallback((viewId: string) => removeViewWrite(qc, metaKey, viewId), [qc, metaKey]),
  };
}

export function useUpdateProject(metaKey: readonly unknown[], projectId: string | undefined) {
  const qc = useQueryClient();
  return useCallback(
    async (patch: Parameters<typeof api.updateProject>[1]) => {
      if (!projectId) return;
      await updateProjectWrite(qc, metaKey, projectId, patch);
      void qc.invalidateQueries({ queryKey: ["projects", "owner"] });
    },
    [qc, metaKey, projectId],
  );
}
