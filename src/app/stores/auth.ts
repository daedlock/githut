import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

type AuthState = {
  token: string | null;
  /** Verified GitHub user id, persisted only together with the token it belongs to. */
  accountId: number | null;
  /**
   * GitHub rejected the token mid-session (401). The token is kept so route
   * guards don't bounce every tab to /login: the workspace stays as it is,
   * requests pause, and a banner asks to sign in again.
   */
  expired: boolean;
  setToken: (token: string, accountId?: number) => void;
  verifyAccount: (token: string, accountId: number) => void;
  markExpired: () => void;
  clear: () => void;
};

const STORAGE_KEY = "githut.auth";

/** The token saved by a stored value: null when signed out, undefined when unknown. */
export function savedToken(raw: string | null | undefined): string | null | undefined {
  if (!raw) return undefined;
  try {
    const token = (JSON.parse(raw) as { state?: { token?: unknown } }).state?.token;
    return typeof token === "string" ? token : null;
  } catch {
    return undefined;
  }
}

/** Another window signed out or switched since; saving ours would undo that. */
function replacedElsewhere(token: string): boolean {
  try {
    const saved = savedToken(globalThis.localStorage?.getItem(STORAGE_KEY));
    return saved !== undefined && saved !== token;
  } catch {
    return false;
  }
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set, get) => ({
      token: null,
      accountId: null,
      expired: false,
      setToken: (token, accountId) =>
        set((s) => ({
          token,
          expired: false,
          accountId: accountId ?? (s.token === token ? s.accountId : null),
        })),
      // Checked before `set`, which saves even when nothing changed.
      verifyAccount: (token, accountId) => {
        if (get().token === token && !replacedElsewhere(token)) set({ accountId });
      },
      markExpired: () => {
        const { token, expired } = get();
        if (token && !expired && !replacedElsewhere(token)) set({ expired: true });
      },
      clear: () => set({ token: null, accountId: null, expired: false }),
    }),
    {
      name: STORAGE_KEY,
      storage: createJSONStorage(() => ({
        getItem: (name) => globalThis.localStorage?.getItem(name) ?? null,
        setItem: (name, value) => globalThis.localStorage?.setItem(name, value),
        removeItem: (name) => globalThis.localStorage?.removeItem(name),
      })),
      partialize: (s) => ({ token: s.token, accountId: s.accountId }),
      merge: (persisted, current) => {
        const saved = persisted as Partial<AuthState> | undefined;
        const token = typeof saved?.token === "string" ? saved.token : null;
        const id = saved?.accountId;
        return {
          ...current,
          token,
          accountId:
            token && typeof id === "number" && Number.isSafeInteger(id) && id > 0 ? id : null,
        };
      },
    },
  ),
);
