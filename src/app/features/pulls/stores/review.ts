import { create } from "zustand";
import { persist } from "zustand/middleware";
import {
  accountStorage,
  followAccount,
  ownsMemory,
  type StorageOwner,
  updateAccountRecord,
} from "@/app/stores/accountStorage";
import { clearSentDraft, draftKey, draftPage, useDraftsStore } from "@/app/stores/drafts";

// ─── Pending review store ──────────────────────────────────────────────────
//
// Review drafts live here until submit. Keyed per PR (owner/repo/number)
// so opening a different PR doesn't collide. Wiping happens explicitly:
// cancelling drops everything, submitting drops what was posted. Persisted, so a review in progress is a draft:
// it survives closing the tab, reloading and signing in again.
//
// Three entities:
//   • pendingComments — drafts for inline comments, keyed by line
//   • composer        — the line whose comment box is open (persisted)
//   • reviewMode       — is the "Start review" cursor armed?
// All three are persisted. Pending comments older than a month are forgotten,
// a composer is only restored while its line still has draft text, and review
// mode only while the review still holds something to submit or discard.
// Nothing else lives here; existing server state continues to be owned
// by TanStack Query.

export type PendingSide = "LEFT" | "RIGHT";

export type PendingComment = {
  /** Local-only id; negative so it can't collide with server ids. */
  id: number;
  path: string;
  side: PendingSide;
  /** The last line commented on; 0 for a comment on the whole file. */
  line: number;
  body: string;
  /** First line, when the comment covers several. */
  startLine?: number;
  startSide?: PendingSide;
  /** "file" comments on the file as a whole. Missing means "line". */
  subjectType?: "line" | "file";
  /** The head commit the line number belongs to. */
  commitId?: string;
  /** The base branch's tip then; old-side lines are those of its merge base with `commitId`. */
  baseSha?: string;
  /** The commented lines as written, to show if they later change. */
  excerpt?: string;
  /** These lines are gone. `commitId` stays the last commit that had them. */
  stale?: boolean;
};

export type PendingPatch = Partial<Omit<PendingComment, "id">>;

type PrKey = string; // `${owner}/${repo}/${number}`

const prKey = draftPage;
const REVIEW_NAME = "githut.review-drafts.v1";
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

export type ActiveComposer = {
  path: string;
  side: PendingSide;
  line: number;
  startLine?: number;
  startSide?: PendingSide;
  subjectType?: "line" | "file";
  /** The head commit the line number belongs to. */
  commitId?: string;
  /** The base branch's tip, for lines on the old side. */
  baseSha?: string;
} | null;

/**
 * The draft slot of the composer on a line, or on the whole file. A range is
 * anchored by its last line, as on GitHub.
 */
export function composerSlot(c: {
  path: string;
  side: PendingSide;
  line: number;
  subjectType?: "line" | "file";
}): string {
  return c.subjectType === "file"
    ? `inline:${c.path}:FILE:0`
    : `inline:${c.path}:${c.side}:${c.line}`;
}

type ReviewState = {
  modeByPr: Record<PrKey, boolean>;
  pendingByPr: Record<PrKey, PendingComment[]>;
  composerByPr: Record<PrKey, ActiveComposer>;

  startReview(o: string, r: string, n: number): void;
  cancelReview(o: string, r: string, n: number): void;
  addPending(o: string, r: string, n: number, c: Omit<PendingComment, "id">): number;
  updatePending(o: string, r: string, n: number, id: number, body: string): void;
  /** Move or change several pending comments in one write. */
  patchPending(o: string, r: string, n: number, patches: Map<number, PendingPatch>): void;
  removePending(o: string, r: string, n: number, id: number): void;
  clearPending(o: string, r: string, n: number): void;
  openComposer(o: string, r: string, n: number, c: ActiveComposer): void;
  closeComposer(o: string, r: string, n: number): void;
};

export const useReviewStore = create<ReviewState>()(
  persist(
    (set, get) => {
      return {
        modeByPr: {},
        pendingByPr: {},
        composerByPr: {},

        startReview: (o, r, n) => {
          const k = prKey(o, r, n);
          set({ modeByPr: { ...get().modeByPr, [k]: true } });
        },

        cancelReview: (o, r, n) => {
          const k = prKey(o, r, n);
          const { modeByPr, pendingByPr, composerByPr } = get();
          const nextMode = { ...modeByPr };
          const nextPending = { ...pendingByPr };
          const nextComposer = { ...composerByPr };
          delete nextMode[k];
          delete nextPending[k];
          delete nextComposer[k];
          set({ modeByPr: nextMode, pendingByPr: nextPending, composerByPr: nextComposer });
          const drafts = useDraftsStore.getState();
          drafts.clearDrafts(k, "review");
          drafts.clearDrafts(k, "inline:");
        },

        addPending: (o, r, n, c) => {
          const k = prKey(o, r, n);
          const list = get().pendingByPr[k] ?? [];
          // Two comments in the same millisecond still need their own ids.
          const id = Math.min(-Date.now(), ...list.map((p) => p.id - 1));
          set({
            pendingByPr: { ...get().pendingByPr, [k]: [...list, { ...c, id }] },
          });
          return id;
        },

        updatePending: (o, r, n, id, body) => {
          const k = prKey(o, r, n);
          const list = get().pendingByPr[k] ?? [];
          set({
            pendingByPr: {
              ...get().pendingByPr,
              [k]: list.map((c) => (c.id === id ? { ...c, body } : c)),
            },
          });
        },

        patchPending: (o, r, n, patches) => {
          const k = prKey(o, r, n);
          const list = get().pendingByPr[k];
          if (!list) return;
          set({
            pendingByPr: {
              ...get().pendingByPr,
              [k]: list.map((c) => (patches.has(c.id) ? { ...c, ...patches.get(c.id) } : c)),
            },
          });
        },

        removePending: (o, r, n, id) => {
          const k = prKey(o, r, n);
          const list = (get().pendingByPr[k] ?? []).filter((c) => c.id !== id);
          const next = { ...get().pendingByPr, [k]: list };
          if (list.length === 0) delete next[k];
          set({ pendingByPr: next });
        },

        clearPending: (o, r, n) => {
          const k = prKey(o, r, n);
          const next = { ...get().pendingByPr };
          delete next[k];
          set({ pendingByPr: next });
        },

        openComposer: (o, r, n, c) => {
          const k = prKey(o, r, n);
          set({ composerByPr: { ...get().composerByPr, [k]: c } });
        },

        closeComposer: (o, r, n) => {
          const k = prKey(o, r, n);
          const next = { ...get().composerByPr };
          delete next[k];
          set({ composerByPr: next });
        },
      };
    },
    {
      name: REVIEW_NAME,
      storage: accountStorage<Pick<ReviewState, "modeByPr" | "pendingByPr" | "composerByPr">>(),
      partialize: (s) => ({
        modeByPr: s.modeByPr,
        pendingByPr: s.pendingByPr,
        composerByPr: s.composerByPr,
      }),
      merge: (persisted, current) => {
        const saved = persisted as Partial<ReviewState> | undefined;
        // Pending ids are `-Date.now()` at creation.
        const cutoff = Date.now() - MAX_AGE_MS;
        const pendingByPr: Record<PrKey, PendingComment[]> = {};
        for (const [k, list] of Object.entries(saved?.pendingByPr ?? {})) {
          const kept = Array.isArray(list) ? list.filter((c) => c && -c.id > cutoff) : [];
          if (kept.length) pendingByPr[k] = kept;
        }
        // Drafts hydrate first (this module imports them), so an empty composer is dropped.
        const drafts = useDraftsStore.getState().drafts;
        const composerByPr: Record<PrKey, ActiveComposer> = {};
        for (const [k, c] of Object.entries(saved?.composerByPr ?? {})) {
          if (c && draftKey(k, composerSlot(c)) in drafts) composerByPr[k] = c;
        }
        const draftPages = new Set(
          Object.keys(drafts)
            .filter((k) => /#(?:review|inline:)/.test(k))
            .map((k) => k.slice(0, k.indexOf("#"))),
        );
        const modeByPr: Record<PrKey, boolean> = {};
        for (const [k, on] of Object.entries(saved?.modeByPr ?? {})) {
          if (on === true && (pendingByPr[k] || composerByPr[k] || draftPages.has(k)))
            modeByPr[k] = true;
        }
        return { ...current, modeByPr, pendingByPr, composerByPr };
      },
    },
  ),
);

followAccount(REVIEW_NAME, {
  rehydrate: () => useReviewStore.persist.rehydrate(),
  snapshot: () => {
    const { modeByPr, pendingByPr, composerByPr } = useReviewStore.getState();
    return { modeByPr, pendingByPr, composerByPr };
  },
  adopt: (pending) => {
    const now = useReviewStore.getState();
    const pendingByPr = { ...now.pendingByPr };
    for (const [k, list] of Object.entries(pending.pendingByPr)) {
      const ids = new Set((pendingByPr[k] ?? []).map((c) => c.id));
      pendingByPr[k] = [...(pendingByPr[k] ?? []), ...list.filter((c) => !ids.has(c.id))];
    }
    useReviewStore.setState({
      modeByPr: { ...now.modeByPr, ...pending.modeByPr },
      pendingByPr,
      composerByPr: { ...now.composerByPr, ...pending.composerByPr },
    });
  },
});

/** What is left of `now` once `sent` is posted: anything added or edited since. */
export function unsentComments(now: PendingComment[], sent: PendingComment[]): PendingComment[] {
  const posted = new Map(sent.map((c) => [c.id, c.body]));
  return now.filter((c) => posted.get(c.id) !== c.body);
}

/**
 * A review was submitted: drop what it posted for the account that submitted
 * it, even if the window has switched accounts or the PR's tab is gone.
 * Comments and text written since, and half-written inline drafts, stay.
 */
export function finishReview(
  owner: StorageOwner,
  o: string,
  r: string,
  n: number,
  sent: { pending: PendingComment[]; body: string },
) {
  const k = prKey(o, r, n);
  clearSentDraft({ key: draftKey(k, "review"), body: sent.body.trim(), owner });
  const withoutSent = (pendingByPr: Record<PrKey, PendingComment[]> | undefined) => {
    const next = { ...pendingByPr };
    const left = unsentComments(next[k] ?? [], sent.pending);
    if (left.length) next[k] = left;
    else delete next[k];
    return next;
  };
  if (ownsMemory(owner)) {
    const { modeByPr, pendingByPr, composerByPr } = useReviewStore.getState();
    const drafts = Object.keys(useDraftsStore.getState().drafts);
    const next = {
      modeByPr: { ...modeByPr },
      pendingByPr: withoutSent(pendingByPr),
      composerByPr: { ...composerByPr },
    };
    const composer = next.composerByPr[k];
    if (composer && !drafts.includes(draftKey(k, composerSlot(composer))))
      delete next.composerByPr[k];
    if (!next.pendingByPr[k] && !next.composerByPr[k] && !drafts.some((d) => isReviewDraft(k, d)))
      delete next.modeByPr[k];
    useReviewStore.setState(next);
    return;
  }
  if (owner.accountId == null) return;
  // An empty composer, and the mode of an empty review, are dropped on load.
  updateAccountRecord<Pick<ReviewState, "modeByPr" | "pendingByPr" | "composerByPr">>(
    REVIEW_NAME,
    owner.accountId,
    (state) => ({ ...state, pendingByPr: withoutSent(state.pendingByPr) }),
  );
}

const isReviewDraft = (k: PrKey, draft: string) =>
  draft.startsWith(`${k}#review`) || draft.startsWith(`${k}#inline:`);

// ─── Selector helpers (keeps subscribers from re-rendering on unrelated PRs) ─

export function useReviewMode(o: string, r: string, n: number): boolean {
  return useReviewStore((s) => !!s.modeByPr[prKey(o, r, n)]);
}

/** Whether the PR's review holds anything to submit or discard. */
export function useReviewHasDraft(o: string, r: string, n: number): boolean {
  const k = prKey(o, r, n);
  const review = useReviewStore((s) => !!s.pendingByPr[k]?.length || !!s.composerByPr[k]);
  const drafts = useDraftsStore((s) => Object.keys(s.drafts).some((d) => isReviewDraft(k, d)));
  return review || drafts;
}

export function usePendingComments(o: string, r: string, n: number): PendingComment[] {
  return useReviewStore((s) => s.pendingByPr[prKey(o, r, n)] ?? EMPTY);
}

export function useActiveComposer(o: string, r: string, n: number): ActiveComposer {
  return useReviewStore((s) => s.composerByPr[prKey(o, r, n)] ?? null);
}

const EMPTY: PendingComment[] = [];
