/** Edits to a field's options or iterations: shown at once, saved one after another (§8). */
import { inOrder } from "./writeQueue";

/** Applied to whatever the list is when its turn comes, so nothing typed meanwhile is lost. */
export type ListEdit<T> = (list: T[]) => T[];

export interface ListEdits<T> {
  /** The saved list with the edits still waiting on top. */
  shown: () => T[];
  busy: () => boolean;
  /** Rejects when GitHub refuses the edit, which is then taken back. */
  run: (edit: ListEdit<T>) => Promise<void>;
}

export function listEdits<T>({
  key,
  read,
  save,
  changed,
}: {
  key: string;
  /** The list as last loaded. `save` brings it up to date before it resolves. */
  read: () => T[];
  save: (after: T[]) => Promise<void>;
  changed: () => void;
}): ListEdits<T> {
  const waiting: ListEdit<T>[] = [];
  return {
    shown: () => waiting.reduce((list, edit) => edit(list), read()),
    busy: () => waiting.length > 0,
    run(edit) {
      waiting.push(edit);
      changed();
      return inOrder(key, async () => {
        try {
          await save(edit(read()));
        } finally {
          waiting.splice(waiting.indexOf(edit), 1);
          changed();
        }
      });
    },
  };
}

export const editEntry =
  <P extends object>(id: string, patch: P) =>
  <T extends { id: string }>(list: T[]): T[] =>
    list.map((x) => (x.id === id ? { ...x, ...patch } : x));

export const removeEntry =
  (id: string) =>
  <T extends { id: string }>(list: T[]): T[] =>
    list.filter((x) => x.id !== id);

export const moveEntry =
  (id: string, by: -1 | 1) =>
  <T extends { id: string }>(list: T[]): T[] => {
    const from = list.findIndex((x) => x.id === id);
    const to = from + by;
    if (from < 0 || to < 0 || to >= list.length) return list;
    const next = [...list];
    next.splice(to, 0, ...next.splice(from, 1));
    return next;
  };
