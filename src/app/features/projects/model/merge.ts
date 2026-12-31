/**
 * GitHub replaces a field's whole list of options (or iterations) on every
 * save. A list left out of date by someone else's edit would delete what they
 * added, together with its values on every item. So an edit is applied to the
 * list as it is on GitHub now, not to the one on screen.
 */
export function applyListEdit<T extends { id: string }>(
  /** What the edit started from. */
  before: readonly T[],
  after: readonly T[],
  current: readonly T[],
): T[] {
  const was = new Map(before.map((x) => [x.id, x]));
  const now = new Map(current.map((x) => [x.id, x]));
  const kept = after.flatMap((next) => {
    const old = was.get(next.id);
    if (!old) return [next];
    const live = now.get(next.id);
    // Deleted on GitHub meanwhile: its id no longer exists.
    if (!live) return [];
    const changed = Object.fromEntries(
      Object.entries(next).filter(([k, v]) => v !== old[k as keyof T]),
    );
    return [{ ...live, ...changed }];
  });
  return [...kept, ...current.filter((x) => !was.has(x.id))];
}
