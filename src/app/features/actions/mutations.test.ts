import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { useAuthStore } from "@/app/stores/auth";
import { commandRequest, dispatchWorkflow, withoutCache } from "./mutations";
import type { ActionsCache } from "./schemas";

describe("run commands", () => {
  test("each one goes to its own endpoint", () => {
    const path = (command: Parameters<typeof commandRequest>[1]) => {
      const { method, path } = commandRequest(7, command);
      return `${method} ${path}`;
    };
    expect(path({ kind: "rerun" })).toBe("POST /actions/runs/7/rerun");
    expect(path({ kind: "rerun-failed" })).toBe("POST /actions/runs/7/rerun-failed-jobs");
    expect(path({ kind: "rerun-job", jobId: 9 })).toBe("POST /actions/jobs/9/rerun");
    expect(path({ kind: "cancel" })).toBe("POST /actions/runs/7/cancel");
    expect(path({ kind: "force-cancel" })).toBe("POST /actions/runs/7/force-cancel");
    expect(path({ kind: "approve" })).toBe("POST /actions/runs/7/approve");
    expect(path({ kind: "delete-logs" })).toBe("DELETE /actions/runs/7/logs");
    expect(path({ kind: "delete" })).toBe("DELETE /actions/runs/7");
  });

  test("debug logging only when it was asked for", () => {
    expect(commandRequest(7, { kind: "rerun", debug: true }).body).toEqual({
      enable_debug_logging: true,
    });
    expect(commandRequest(7, { kind: "rerun", debug: false }).body).toEqual({});
  });
});

describe("starting a workflow", () => {
  const realFetch = globalThis.fetch;
  let posts: Record<string, unknown>[];
  beforeEach(() => {
    posts = [];
    useAuthStore.setState({ token: "test" });
  });
  afterEach(() => {
    globalThis.fetch = realFetch;
    useAuthStore.setState({ token: null });
  });
  const listRun = (id: number, login = "me", head_branch = "main") => ({
    id,
    node_id: String(id),
    name: "CI",
    display_title: "CI",
    path: ".github/workflows/ci.yml",
    url: "",
    run_number: id,
    run_attempt: 1,
    event: "workflow_dispatch",
    status: "queued",
    conclusion: null,
    workflow_id: 1,
    head_branch,
    head_sha: "a".repeat(40),
    html_url: "https://github.com/o/r/actions/runs/1",
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
    run_started_at: "2026-01-01T00:00:00Z",
    actor: { login, avatar_url: "", id: 1, html_url: "" },
    triggering_actor: { login, avatar_url: "", id: 1, html_url: "" },
    head_commit: null,
    pull_requests: [],
  });
  const json = (status: number, body: unknown) =>
    new Response(body === undefined ? null : JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" },
    });
  function serve(lists: unknown[][], onPost: (body: Record<string, unknown>) => Response) {
    let reads = 0;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = new Request(input as RequestInfo, init);
      if (request.method === "POST") {
        const body = (await request.json()) as Record<string, unknown>;
        posts.push(body);
        return onPost(body);
      }
      const workflow_runs = lists[Math.min(reads++, lists.length - 1)]!;
      return json(200, { total_count: workflow_runs.length, workflow_runs });
    }) as typeof fetch;
  }
  const start = () =>
    dispatchWorkflow(
      "o",
      "r",
      { workflowId: 1, ref: "main", inputs: { a: "b" } },
      { delayMs: 0, login: "me" },
    );

  test("uses the run GitHub names", async () => {
    serve([[]], () => json(200, { workflow_run_id: 42 }));
    expect(await start()).toBe(42);
    expect(posts).toMatchObject([{ ref: "main", inputs: { a: "b" } }]);
  });

  test("otherwise finds the new run, not an old one or someone else's", async () => {
    serve([[listRun(1)], [listRun(1)], [listRun(3, "other"), listRun(2), listRun(1)]], () =>
      json(204, undefined),
    );
    expect(await start()).toBe(2);
    expect(posts).toHaveLength(1);
  });

  test("never sends a refused request twice", async () => {
    serve([[]], () => json(422, { message: "Unexpected inputs provided" }));
    await expect(start()).rejects.toThrow("Unexpected inputs");
    expect(posts).toHaveLength(1);
  });

  test("a run that doesn't show up is not a failure", async () => {
    serve([[listRun(1)]], () => json(204, undefined));
    expect(await start()).toBeNull();
  });
});

test("a deleted cache leaves its page and the count", () => {
  const cache = (id: number) => ({ id }) as ActionsCache;
  const data = {
    pageParams: [1, 2],
    pages: [
      { total_count: 3, actions_caches: [cache(1), cache(2)] },
      { total_count: 3, actions_caches: [cache(3)] },
    ],
  };
  const next = withoutCache(data, 2)!;
  expect(next.pages.map((p) => p.actions_caches.map((c) => c.id))).toEqual([[1], [3]]);
  expect(next.pages[0]!.total_count).toBe(2);
  expect(withoutCache(data, 99)).toBe(data);
});
