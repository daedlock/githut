import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

type DiffPrefs = {
  /** Wrap long lines in unified view. Split always wraps: its columns are fixed. */
  wrap: boolean;
  hideWhitespace: boolean;
  setWrap(wrap: boolean): void;
  setHideWhitespace(hide: boolean): void;
};

/** How this browser shows diffs, next to the unified/split choice in settings. */
export const useDiffPrefs = create<DiffPrefs>()(
  persist(
    (set) => ({
      wrap: true,
      hideWhitespace: false,
      setWrap: (wrap) => set({ wrap }),
      setHideWhitespace: (hideWhitespace) => set({ hideWhitespace }),
    }),
    {
      name: "githut.diff-prefs.v1",
      storage: createJSONStorage(() => localStorage),
      partialize: ({ wrap, hideWhitespace }) => ({ wrap, hideWhitespace }),
    },
  ),
);
