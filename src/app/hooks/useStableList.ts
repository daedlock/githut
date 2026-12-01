import { useCallback, useEffect, useState } from "react";

type Key = string | number;

/**
 * Retain row positions (including removed rows) while updating fields for
 * surviving identities. Rows that arrive while held are appended at the end,
 * so nothing shifts under the pointer and nothing new is hidden.
 */
export function holdListOrder<T>(
  held: T[],
  incoming: T[],
  key: (item: T) => Key,
  merge?: (held: T, current: T) => T,
): T[] {
  const latest = new Map(incoming.map((item) => [key(item), item]));
  const rows = held.map((item) => {
    const k = key(item);
    const current = latest.get(k) ?? item;
    latest.delete(k);
    return merge ? merge(item, current) : current;
  });
  return latest.size ? [...rows, ...latest.values()] : rows;
}

/** `merge` for grouped lists: hold each group's own rows. A group only ever
 * takes rows from its current version, never from the whole list.
 * Prefer `groupedHold`, which also stops a moved row rendering twice. */
export function holdGroupItems<T>(key: (item: T) => Key) {
  return <G extends { items: T[] }>(held: G, current: G): G => ({
    ...current,
    items: holdListOrder(held.items, current.items, key),
  });
}

/** How a list holds, rebases and pins rows. Flat lists use the default. */
export interface HoldStrategy<R> {
  /** Background update while held: keep positions, refresh data. */
  hold: (held: R[], incoming: R[]) => R[];
  /** Your own edits: move `keys` to their incoming place now. */
  rebase: (displayed: R[], incoming: R[], keys: ReadonlySet<Key>) => R[];
  /** Released, but pinned rows keep their displayed place (departure hold). */
  keepPins: (displayed: R[], incoming: R[], pins: ReadonlySet<Key>) => R[];
}

function flatStrategy<T>(
  key: (item: T) => Key,
  merge?: (held: T, current: T) => T,
): HoldStrategy<T> {
  return {
    hold: (held, incoming) => holdListOrder(held, incoming, key, merge),
    rebase: (displayed, incoming, keys) =>
      insertAtIncoming(
        displayed.filter((r) => !keys.has(key(r))),
        incoming,
        keys,
        key,
      ),
    keepPins: (displayed, incoming, pins) => {
      const pinned = displayed.filter((r) => pins.has(key(r)));
      let rows = incoming.filter((r) => !pins.has(key(r)));
      for (const p of pinned) {
        const before = displayed
          .slice(0, displayed.indexOf(p))
          .reverse()
          .find((r) => rows.some((x) => key(x) === key(r)));
        const at = before ? rows.findIndex((x) => key(x) === key(before)) + 1 : 0;
        const fresh = incoming.find((x) => key(x) === key(p)) ?? p;
        rows = [...rows.slice(0, at), fresh, ...rows.slice(at)];
      }
      return rows;
    },
  };
}

/** Insert each of `keys` (taken from `incoming`) after its nearest preceding incoming neighbour present in `rows`. */
function insertAtIncoming<T>(
  rows: T[],
  incoming: T[],
  keys: ReadonlySet<Key>,
  key: (item: T) => Key,
) {
  let out = rows;
  incoming.forEach((item, index) => {
    if (!keys.has(key(item))) return;
    const before = incoming
      .slice(0, index)
      .reverse()
      .find((p) => out.some((r) => key(r) === key(p)));
    const at = before ? out.findIndex((r) => key(r) === key(before)) + 1 : 0;
    out = [...out.slice(0, at), item, ...out.slice(at)];
  });
  return out;
}

/**
 * Hold strategy for grouped lists. A row held in one group is never also
 * appended to another (no key renders twice), own edits move between groups
 * at once, and pinned rows stay in their displayed group.
 */
export function groupedHold<T, G extends { key: string; items: T[] }>(
  itemKey: (item: T) => Key,
): HoldStrategy<G> {
  const flatKeys = (groups: G[]) => new Set(groups.flatMap((g) => g.items.map(itemKey)));
  const latestItems = (groups: G[]) =>
    new Map(groups.flatMap((g) => g.items.map((t) => [itemKey(t), t] as const)));
  return {
    hold: (held, incoming) => {
      const heldKeys = flatKeys(held);
      const items = latestItems(incoming);
      const groups = new Map(incoming.map((g) => [g.key, g]));
      const out = held.map((hg) => {
        const cg = groups.get(hg.key);
        groups.delete(hg.key);
        return {
          ...(cg ?? hg),
          items: [
            ...hg.items.map((t) => items.get(itemKey(t)) ?? t),
            ...(cg?.items ?? []).filter((t) => !heldKeys.has(itemKey(t))),
          ],
        };
      });
      for (const g of groups.values())
        out.push({ ...g, items: g.items.filter((t) => !heldKeys.has(itemKey(t))) });
      return out;
    },
    rebase: (displayed, incoming, keys) => {
      const incomingByGroup = new Map(incoming.map((g) => [g.key, g]));
      return displayed.map((g) => {
        const target = incomingByGroup.get(g.key);
        const rows = g.items.filter((t) => !keys.has(itemKey(t)));
        return target
          ? { ...g, items: insertAtIncoming(rows, target.items, keys, itemKey) }
          : { ...g, items: rows };
      });
    },
    keepPins: (displayed, incoming, pins) => {
      if (!pins.size) return incoming;
      const items = latestItems(incoming);
      const pinnedAt = new Map<Key, string>();
      for (const g of displayed)
        for (const t of g.items) if (pins.has(itemKey(t))) pinnedAt.set(itemKey(t), g.key);
      return incoming.map((g) => {
        const shown = displayed.find((d) => d.key === g.key);
        let rows = g.items.filter(
          (t) => !pinnedAt.has(itemKey(t)) || pinnedAt.get(itemKey(t)) === g.key,
        );
        for (const t of shown?.items ?? []) {
          const k = itemKey(t);
          if (pinnedAt.get(k) !== g.key || rows.some((r) => itemKey(r) === k)) continue;
          const i = shown!.items.indexOf(t);
          const before = shown!.items
            .slice(0, i)
            .reverse()
            .find((p) => rows.some((r) => itemKey(r) === itemKey(p)));
          const at = before ? rows.findIndex((r) => itemKey(r) === itemKey(before)) + 1 : 0;
          rows = [...rows.slice(0, at), items.get(k) ?? t, ...rows.slice(at)];
        }
        return { ...g, items: rows };
      });
    },
  };
}

/**
 * Queue ordering changes while pointing. Background updates are held while the
 * pointer is over the list and release only on a real pointerleave (never on a
 * timer). `commit` moves your own edits at once, including the cache write
 * that lands after the call; `pin` keeps a row in place past release (the
 * departure hold) until `unpin`.
 */
export function useStableList<T>(
  incoming: T[],
  options: {
    key: (item: T) => Key;
    resetKey?: unknown;
    merge?: (held: T, current: T) => T;
    strategy?: HoldStrategy<T>;
  },
) {
  const strategy = options.strategy ?? flatStrategy(options.key, options.merge);
  const [state, setState] = useState<{
    mode: "held" | "free";
    rows: T[];
    resetKey: unknown;
    pins: ReadonlySet<Key>;
    /** Own edits: always placed where `incoming` has them while held. */
    commits?: ReadonlySet<Key>;
  } | null>(null);
  // A deliberate filter/sort change is not an incoming update. Refresh the
  // pointer's snapshot immediately, then hold subsequent background updates.
  if (state && state.resetKey !== options.resetKey) {
    setState(
      state.mode === "held"
        ? { mode: "held", rows: incoming, resetKey: options.resetKey, pins: new Set() }
        : null,
    );
  }
  const current = state && state.resetKey === options.resetKey ? state : null;
  const items = !current
    ? incoming
    : current.mode === "held"
      ? current.commits?.size
        ? strategy.rebase(strategy.hold(current.rows, incoming), incoming, current.commits)
        : strategy.hold(current.rows, incoming)
      : strategy.keepPins(current.rows, incoming, current.pins);

  // A hidden page gets no pointerleave: release the hold when the tab is
  // hidden (<Activity> runs effect cleanups) or the window is.
  useEffect(() => {
    const release = () => {
      if (document.hidden) setState((s) => (s?.pins.size ? { ...s, mode: "free" } : null));
    };
    document.addEventListener("visibilitychange", release);
    return () => {
      document.removeEventListener("visibilitychange", release);
      setState(null);
    };
  }, []);

  const release = () =>
    setState((s) => (s?.pins.size ? { ...s, mode: "free", rows: items } : null));

  // Commits are applied at render against the latest `incoming`, so an
  // optimistic write made right after `commit` still moves the row.
  const commit = useCallback((keys: Iterable<Key>) => {
    const add = [...keys];
    setState((s) =>
      s && s.mode === "held" ? { ...s, commits: new Set([...(s.commits ?? []), ...add]) } : s,
    );
  }, []);
  const pin = useCallback(
    (keys: Iterable<Key>) => {
      const add = [...keys];
      setState((s) => ({
        mode: s?.mode ?? "free",
        rows: items,
        resetKey: options.resetKey,
        pins: new Set([...(s?.pins ?? []), ...add]),
        commits: s?.commits,
      }));
    },
    [items, options.resetKey],
  );
  const unpin = useCallback(
    (keys: Iterable<Key>) => {
      const remove = new Set(keys);
      setState((s) => {
        if (!s) return s;
        const pins = new Set([...s.pins].filter((k) => !remove.has(k)));
        if (!pins.size && s.mode === "free") return null;
        // Held: the released rows leave the snapshot now (or move to where
        // `incoming` has them), so no invisible slot waits for pointerleave.
        const rows = s.mode === "held" ? strategy.rebase(items, incoming, remove) : items;
        return { ...s, pins, rows };
      });
    },
    [items, incoming, strategy],
  );

  return {
    items,
    commit,
    pin,
    unpin,
    pinned: current?.pins ?? (new Set() as ReadonlySet<Key>),
    listProps: {
      onPointerEnter: () =>
        setState((s) => ({
          mode: "held",
          rows: items,
          resetKey: options.resetKey,
          pins: s?.pins ?? new Set(),
          commits: s?.mode === "held" ? s.commits : undefined,
        })),
      onPointerLeave: release,
      onPointerCancel: release,
    },
  };
}
