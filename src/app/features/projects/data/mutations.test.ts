import { expect, mock, test } from "bun:test";
import { QueryClient } from "@tanstack/react-query";
import type { Field, Item } from "./types";

// Each setItemField call resolves (or rejects) when the test says so; the
// re-read returns whatever the "server" holds at that moment.
let server: string | null = "todo";
const calls: { value: string | null; resolve: () => void; reject: () => void }[] = [];
const real = await import("./api");
mock.module("./api", () => ({
  ...real,
  setItemField: (_p: string, _i: string, _f: Field, v: { optionId: string } | null) =>
    new Promise<void>((resolve, reject) => {
      calls.push({
        value: v?.optionId ?? null,
        resolve: () => {
          server = v?.optionId ?? null;
          resolve();
        },
        reject: () => reject(new Error("rejected")),
      });
    }),
  fetchItem: async (id: string) => item(id, server),
}));
const { setFieldWrite } = await import("./mutations");
const { projectKeys } = await import("./queries");

const field: Field = { id: "status", name: "Status", dataType: "SINGLE_SELECT" };
function item(id: string, optionId: string | null): Item {
  return {
    id,
    key: 1,
    values: optionId ? { status: { kind: "option", optionId } } : {},
    content: { type: "DraftIssue", id: "c1", title: "t" },
  } as unknown as Item;
}
const status = (qc: QueryClient) => {
  const v = qc.getQueryData<{ items: Item[] }>(projectKeys.items("P"))?.items[0]?.values.status;
  return v?.kind === "option" ? v.optionId : null;
};
const tick = () => new Promise((r) => setTimeout(r, 0));

test("an earlier write's re-read never lands over a newer optimistic value", async () => {
  server = "todo";
  calls.length = 0;
  const qc = new QueryClient();
  qc.setQueryData(projectKeys.items("P"), {
    items: [item("I1", "todo")],
    totalCount: 1,
    complete: true,
  });
  const first = setFieldWrite(qc, "P", ["I1"], field, { kind: "option", optionId: "review" });
  const second = setFieldWrite(qc, "P", ["I1"], field, { kind: "option", optionId: "done" });
  expect(status(qc)).toBe("done");
  calls[0]!.resolve(); // the first write lands; its re-read sees "review"
  await first;
  await tick();
  expect(status(qc)).toBe("done");
  calls[1]!.resolve();
  await second;
  await tick();
  expect(status(qc)).toBe("done");
});

test("a failed earlier write doesn't revert a newer one", async () => {
  server = "todo";
  calls.length = 0;
  const qc = new QueryClient();
  qc.setQueryData(projectKeys.items("P"), {
    items: [item("I1", "todo")],
    totalCount: 1,
    complete: true,
  });
  const first = setFieldWrite(qc, "P", ["I1"], field, { kind: "option", optionId: "review" });
  const second = setFieldWrite(qc, "P", ["I1"], field, { kind: "option", optionId: "done" });
  calls[0]!.reject();
  await expect(first).rejects.toThrow();
  expect(status(qc)).toBe("done");
  calls[1]!.resolve();
  await second;
  await tick();
  expect(status(qc)).toBe("done");
});

test("a lone failed write reverts", async () => {
  server = "todo";
  calls.length = 0;
  const qc = new QueryClient();
  qc.setQueryData(projectKeys.items("P"), {
    items: [item("I2", "todo")],
    totalCount: 1,
    complete: true,
  });
  const only = setFieldWrite(qc, "P", ["I2"], field, { kind: "option", optionId: "review" });
  calls[0]!.reject();
  await expect(only).rejects.toThrow();
  expect(status(qc)).toBe("todo");
});
