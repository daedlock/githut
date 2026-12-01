/**
 * Device-only project view preferences (docs/design/projects.md §3): GitHub
 * exposes a view's grouping and sort for reading but not writing, so a local
 * change is remembered here per view, alongside collapsed groups, hidden
 * lanes, roadmap zoom and dates, and the last view used per project.
 *
 * Client UI state only: server data never enters this store.
 */
import { z } from "zod";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

const Pref = z.object({
  groupBy: z.string().optional(),
  subGroupBy: z.string().optional(),
  sort: z.string().optional(),
  sumFieldId: z.string().optional(),
  collapsed: z.array(z.string()).default([]),
  hiddenLanes: z.array(z.string()).default([]),
  zoom: z.enum(["week", "month", "quarter"]).optional(),
  startFieldId: z.string().optional(),
  targetFieldId: z.string().optional(),
  showEmpty: z.boolean().optional(),
});
export type ViewPref = z.infer<typeof Pref>;
export type ViewPrefKey = Exclude<keyof ViewPref, "collapsed" | "hiddenLanes">;

const EMPTY: ViewPref = { collapsed: [], hiddenLanes: [] };

type State = {
  views: Record<string, ViewPref>;
  lastView: Record<string, string>;
  set: <K extends ViewPrefKey>(view: string, key: K, value: ViewPref[K] | undefined) => void;
  toggle: (view: string, list: "collapsed" | "hiddenLanes", keys: string[], on: boolean) => void;
  reset: (view: string, keys: ViewPrefKey[]) => void;
  setLastView: (project: string, view: string) => void;
};

export const useProjectViewPrefs = create<State>()(
  persist(
    (set) => ({
      views: {},
      lastView: {},
      set: (view, key, value) =>
        set((s) => {
          const next = { ...(s.views[view] ?? EMPTY) };
          if (value === undefined) delete next[key];
          else next[key] = value;
          return { views: { ...s.views, [view]: next } };
        }),
      toggle: (view, list, keys, on) =>
        set((s) => {
          const pref = s.views[view] ?? EMPTY;
          const values = new Set(pref[list]);
          for (const k of keys) on ? values.add(k) : values.delete(k);
          return { views: { ...s.views, [view]: { ...pref, [list]: [...values] } } };
        }),
      reset: (view, keys) =>
        set((s) => {
          const next = { ...(s.views[view] ?? EMPTY) };
          for (const k of keys) delete next[k];
          return { views: { ...s.views, [view]: next } };
        }),
      setLastView: (project, view) =>
        set((s) =>
          s.lastView[project] === view ? s : { lastView: { ...s.lastView, [project]: view } },
        ),
    }),
    {
      name: "githut.project-views",
      storage: createJSONStorage(() => localStorage),
      partialize: (s) => ({ views: s.views, lastView: s.lastView }),
      merge: (persisted, current) => {
        const parsed = z
          .object({ views: z.record(z.string(), Pref), lastView: z.record(z.string(), z.string()) })
          .safeParse(persisted);
        return parsed.success ? { ...current, ...parsed.data } : current;
      },
    },
  ),
);

const NO_PREF: ViewPref = EMPTY;
export function useViewPref(viewKey: string) {
  return useProjectViewPrefs((s) => s.views[viewKey] ?? NO_PREF);
}
