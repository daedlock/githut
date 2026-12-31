import { afterEach, expect, test } from "bun:test";
import { useAuthStore } from "@/app/stores/auth";
import { bootstrapAuthFromHash } from "./auth";

const globals = ["window", "history", "sessionStorage", "localStorage"] as const;
const original = new Map(
  globals.map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]),
);
afterEach(() => {
  useAuthStore.getState().clear();
  for (const key of globals) {
    const descriptor = original.get(key);
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else Reflect.deleteProperty(globalThis, key);
  }
});

function storage(values: Record<string, string> = {}) {
  const entries = new Map(Object.entries(values));
  return {
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => entries.set(key, value),
    removeItem: (key: string) => entries.delete(key),
  };
}

test("an OAuth redirect in this window cannot consume another window's popup marker", () => {
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: { location: { hash: "" } },
  });
  Object.defineProperty(globalThis, "sessionStorage", {
    configurable: true,
    value: storage({ "githut.oauth_token": "new-token" }),
  });
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: storage({ "githut.reauth_pending": String(Date.now()) }),
  });
  expect(bootstrapAuthFromHash()).toBe("redirect");
});

/** One window's life across page loads: its URL and sessionStorage persist. */
function browser(url: string) {
  const session = storage();
  const load = (href: string) => {
    const location = new URL(href, "https://githut.example");
    const define = (key: string, value: unknown) =>
      Object.defineProperty(globalThis, key, { configurable: true, value });
    define("window", { location });
    define("sessionStorage", session);
    define("history", {
      replaceState: (_: unknown, __: string, next: string) => {
        location.href = new URL(next, location).href;
      },
    });
    const start = bootstrapAuthFromHash();
    return { start, path: `${location.pathname}${location.search}${location.hash}` };
  };
  return { first: load(url), load };
}

test("signing in returns to the shared link that asked for it", () => {
  const { first, load } = browser("/octo/app/pull/7?x=1#issuecomment-3");
  expect(first.start).toBe("none");
  // A failed attempt lands on the login page and must not lose the link.
  expect(load("/login?error=access_denied").start).toBe("none");
  expect(load("/#t=token")).toEqual({
    start: "none",
    path: "/octo/app/pull/7?x=1#issuecomment-3",
  });
  // Used once: a later load is just that page.
  expect(load("/").path).toBe("/");
});

test("signing in from the login page itself restores the workspace", () => {
  const { load } = browser("/login");
  expect(load("/#t=token").start).toBe("redirect");
});
