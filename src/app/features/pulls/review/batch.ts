import { create } from "zustand";
import { draftPage } from "@/app/stores/drafts";
import type { Suggestion } from "./commitSuggestions";

/**
 * Suggestions picked to go into one commit, per pull request. Not kept across
 * reloads: they are only right for the head they were picked on.
 */
type BatchState = {
  byPr: Record<string, Suggestion[]>;
  toggle: (o: string, r: string, n: number, s: Suggestion) => void;
  clear: (o: string, r: string, n: number) => void;
};

export const useSuggestionBatchStore = create<BatchState>()((set) => ({
  byPr: {},
  toggle: (o, r, n, s) =>
    set(({ byPr }) => {
      const key = draftPage(o, r, n);
      const list = byPr[key] ?? [];
      const next = list.some((x) => x.id === s.id)
        ? list.filter((x) => x.id !== s.id)
        : [...list, s];
      return { byPr: { ...byPr, [key]: next } };
    }),
  clear: (o, r, n) =>
    set(({ byPr }) => {
      const { [draftPage(o, r, n)]: _gone, ...rest } = byPr;
      return { byPr: rest };
    }),
}));

const EMPTY: Suggestion[] = [];

export function useSuggestionBatch(o: string, r: string, n: number): Suggestion[] {
  return useSuggestionBatchStore((s) => s.byPr[draftPage(o, r, n)] ?? EMPTY);
}
