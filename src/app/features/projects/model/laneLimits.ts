/**
 * Item limits for board lanes. GitHub's API neither returns nor accepts a
 * column limit, so these stay on this device, keyed by view and lane.
 */
import { z } from "zod";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

const Limits = z.record(z.string(), z.record(z.string(), z.number().int().positive()));
type Limits = z.infer<typeof Limits>;

/** The limits with one lane's changed; null, zero or nonsense removes it. */
export function withLimit(
  limits: Limits,
  view: string,
  lane: string,
  limit: number | null,
): Limits {
  const lanes = { ...limits[view] };
  if (limit && Number.isInteger(limit) && limit > 0) lanes[lane] = limit;
  else delete lanes[lane];
  return { ...limits, [view]: lanes };
}

export const useLaneLimits = create<{
  limits: Limits;
  setLimit: (view: string, lane: string, limit: number | null) => void;
}>()(
  persist(
    (set) => ({
      limits: {},
      setLimit: (view, lane, limit) =>
        set((s) => ({ limits: withLimit(s.limits, view, lane, limit) })),
    }),
    {
      name: "githut.project-lane-limits",
      storage: createJSONStorage(() => localStorage),
      partialize: (s) => ({ limits: s.limits }),
      merge: (persisted, current) => {
        const parsed = z.object({ limits: Limits }).safeParse(persisted);
        return parsed.success ? { ...current, ...parsed.data } : current;
      },
    },
  ),
);
