import { expect, mock, test } from "bun:test";
import { useAuthStore } from "@/app/stores/auth";

const saved: string[] = [];
const real = await import("idb-keyval");
mock.module("idb-keyval", () => ({
  ...real,
  createStore: () => ({}),
  set: async (key: string) => void saved.push(key),
}));
// A query string gives this file its own copy, bound to the mock above.
const { persisted } = (await import(
  // @ts-expect-error query suffix
  "./persist?account"
)) as typeof import("./persist");

test("data loaded for one account is not saved under another", async () => {
  const before = useAuthStore.getState().accountId;
  const had = globalThis.indexedDB;
  globalThis.indexedDB = {} as IDBFactory;
  try {
    useAuthStore.setState({ accountId: 1 });
    await persisted(["k"], async () => "mine")(undefined);
    expect(saved).toHaveLength(1);
    expect(saved[0]).toContain(":1:");
    await persisted(["k"], async () => {
      useAuthStore.setState({ accountId: 2 });
      return "theirs";
    })(undefined);
    expect(saved).toHaveLength(1);
  } finally {
    globalThis.indexedDB = had;
    useAuthStore.setState({ accountId: before });
  }
});
