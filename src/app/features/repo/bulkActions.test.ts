import { afterEach, expect, test } from "bun:test";
import { useAuthStore } from "@/app/stores/auth";
import { sendJob } from "./bulkActions";

const originalFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = originalFetch;
  useAuthStore.setState({ token: null });
});

/** Close #6 as a duplicate again; returns what the mutation was sent. */
async function closeAgain(events: object[]) {
  useAuthStore.setState({ token: "bulk-test-token" });
  const sent: { query: string; variables: object }[] = [];
  globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
    sent.push(JSON.parse(String(init?.body)));
    return Response.json({
      data: { repository: { issue: { id: "I_6", timelineItems: { nodes: events } } } },
    });
  }) as unknown as typeof fetch;
  await sendJob(
    { owner: "o", repo: "r", kind: "issues" },
    {
      number: 6,
      action: { type: "status", value: "duplicate" },
      undo: { type: "status", value: "open" },
    },
  );
  expect(sent).toHaveLength(2);
  expect(sent[1]?.query).toContain("stateReason: DUPLICATE");
  return sent[1]?.variables;
}

test("closing a duplicate again names the issue it repeated last", async () => {
  expect(
    await closeAgain([
      { stateReason: "DUPLICATE", duplicateOf: { id: "I_1" } },
      { stateReason: "DUPLICATE", duplicateOf: { id: "I_2" } },
      { stateReason: "COMPLETED", duplicateOf: null },
    ]),
  ).toEqual({ issueId: "I_6", duplicateIssueId: "I_2" });
});

test("a duplicate of nothing in particular stays one", async () => {
  expect(await closeAgain([{ stateReason: "DUPLICATE", duplicateOf: null }])).toEqual({
    issueId: "I_6",
    duplicateIssueId: null,
  });
});
