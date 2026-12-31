import {
  type InfiniteData,
  type QueryClient,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import { z } from "zod";
import { getGitHubClient } from "@/app/lib/github/client";
import { describeError, errorStatus } from "@/app/lib/github/errors";
import { actionsKeys } from "./hooks";
import { watchRun } from "./lib/runWatch";
import {
  type Artifact,
  type CachesPage,
  type Workflow,
  type WorkflowRun,
  WorkflowRunsResponseSchema,
} from "./schemas";

// ─── Runs ──────────────────────────────────────────────────────────────────

export type RunCommand =
  | { kind: "rerun" | "rerun-failed"; debug?: boolean }
  | { kind: "rerun-job"; jobId: number; debug?: boolean }
  | { kind: "cancel" | "force-cancel" | "approve" | "delete-logs" | "delete" };

/** The request a command makes, below the repository. */
export function commandRequest(runId: number, command: RunCommand) {
  const run = `/actions/runs/${runId}`;
  const debug = "debug" in command && command.debug ? { enable_debug_logging: true } : {};
  switch (command.kind) {
    case "rerun":
      return { method: "POST", path: `${run}/rerun`, body: debug };
    case "rerun-failed":
      return { method: "POST", path: `${run}/rerun-failed-jobs`, body: debug };
    case "rerun-job":
      return { method: "POST", path: `/actions/jobs/${command.jobId}/rerun`, body: debug };
    case "cancel":
    case "force-cancel":
    case "approve":
      return { method: "POST", path: `${run}/${command.kind}`, body: {} };
    case "delete-logs":
      return { method: "DELETE", path: `${run}/logs`, body: {} };
    case "delete":
      return { method: "DELETE", path: run, body: {} };
  }
}

function refreshRun(qc: QueryClient, owner: string, repo: string, runId: number) {
  for (const queryKey of [
    actionsKeys.run(owner, repo, runId),
    actionsKeys.jobs(owner, repo, runId),
    actionsKeys.artifacts(owner, repo, runId),
    actionsKeys.deployments(owner, repo, runId),
    ["actions-runs", owner, repo],
    actionsKeys.counts(owner, repo),
  ])
    void qc.invalidateQueries({ queryKey });
}

const mapRuns =
  (update: (runs: WorkflowRun[]) => WorkflowRun[]) =>
  (data: InfiniteData<WorkflowRun[]> | undefined) =>
    data && { ...data, pages: data.pages.map(update) };

export function useRunCommand(owner: string, repo: string, runId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationKey: ["actions-command", owner, repo, runId],
    mutationFn: async (command: RunCommand) => {
      const { method, path, body } = commandRequest(runId, command);
      await getGitHubClient().request(`${method} /repos/{owner}/{repo}${path}`, {
        owner,
        repo,
        ...body,
      });
    },
    onSuccess: (_, command) => {
      if (command.kind === "delete") {
        // Its own queries are left alone: asking for a deleted run is a 404.
        qc.setQueriesData(
          { queryKey: ["actions-runs", owner, repo] },
          mapRuns((runs) => runs.filter((run) => run.id !== runId)),
        );
        void qc.invalidateQueries({ queryKey: actionsKeys.counts(owner, repo) });
        return;
      }
      if (command.kind === "delete-logs") {
        void qc.resetQueries({ queryKey: ["actions-logs", owner, repo] });
        return;
      }
      watchRun(runId);
      refreshRun(qc, owner, repo, runId);
    },
  });
}

export function useReviewDeployments(owner: string, repo: string, runId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (review: {
      environmentIds: number[];
      state: "approved" | "rejected";
      comment: string;
    }) => {
      await getGitHubClient().request(
        "POST /repos/{owner}/{repo}/actions/runs/{run_id}/pending_deployments",
        {
          owner,
          repo,
          run_id: runId,
          environment_ids: review.environmentIds,
          state: review.state,
          comment: review.comment,
        },
      );
    },
    onSuccess: () => {
      watchRun(runId);
      refreshRun(qc, owner, repo, runId);
    },
  });
}

// ─── Workflows ─────────────────────────────────────────────────────────────

export function useSetWorkflowEnabled(owner: string, repo: string) {
  const qc = useQueryClient();
  const key = actionsKeys.workflows(owner, repo);
  return useMutation({
    mutationFn: async ({ id, enabled }: { id: number; enabled: boolean }) => {
      await getGitHubClient().request(
        `PUT /repos/{owner}/{repo}/actions/workflows/{workflow_id}/${enabled ? "enable" : "disable"}`,
        { owner, repo, workflow_id: id },
      );
    },
    onSuccess: (_, { id, enabled }) => {
      qc.setQueryData<Workflow[]>(key, (all) =>
        all?.map((w) =>
          w.id === id ? { ...w, state: enabled ? "active" : "disabled_manually" } : w,
        ),
      );
    },
  });
}

const DispatchedSchema = z.object({ workflow_run_id: z.number() });

export type Dispatch = {
  workflowId: number;
  ref: string;
  inputs?: Record<string, string>;
};

const FIND_ATTEMPTS = 8;
const FIND_DELAY_MS = 1_500;

/**
 * Start a workflow and find the run it made. GitHub can answer with the run's
 * id; where it doesn't, the run is the new one started by hand since.
 * Null means the workflow was started but its run hasn't shown up yet.
 */
export async function dispatchWorkflow(
  owner: string,
  repo: string,
  { workflowId, ref, inputs }: Dispatch,
  { delayMs = FIND_DELAY_MS, login }: { delayMs?: number; login?: string } = {},
): Promise<number | null> {
  const client = getGitHubClient();
  const listed = async () => {
    const res = await client.request(
      "GET /repos/{owner}/{repo}/actions/workflows/{workflow_id}/runs",
      { owner, repo, workflow_id: workflowId, event: "workflow_dispatch", per_page: 20 },
    );
    return WorkflowRunsResponseSchema.parse(res.data).workflow_runs;
  };
  // Not knowing what was there before must not stop the dispatch.
  const before = await listed().catch(() => null);

  const send = (extra: object) =>
    client.request("POST /repos/{owner}/{repo}/actions/workflows/{workflow_id}/dispatches", {
      owner,
      repo,
      workflow_id: workflowId,
      ref,
      inputs,
      ...extra,
    });
  let res: { data: unknown };
  try {
    res = await send({ return_run_details: true });
  } catch (error) {
    // An older GitHub refuses the parameter itself. Any other 422 is about the
    // request, and sending it again would only repeat it.
    if (errorStatus(error) !== 422 || !describeError(error).includes("return_run_details"))
      throw error;
    res = await send({});
  }
  const details = DispatchedSchema.safeParse(res.data);
  if (details.success) return details.data.workflow_run_id;
  if (!before) return null;

  const known = new Set(before.map((run) => run.id));
  for (let i = 0; i < FIND_ATTEMPTS; i++) {
    await new Promise((resolve) => setTimeout(resolve, delayMs));
    const fresh = (await listed().catch(() => [])).filter(
      (run) =>
        !known.has(run.id) &&
        (!login || !run.actor || run.actor.login === login) &&
        (run.head_branch === null || ref.endsWith(run.head_branch)),
    );
    if (fresh.length) return fresh.at(-1)!.id;
  }
  return null;
}

export function useDispatchWorkflow(owner: string, repo: string, login?: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (dispatch: Dispatch) => dispatchWorkflow(owner, repo, dispatch, { login }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["actions-runs", owner, repo] });
      void qc.invalidateQueries({ queryKey: actionsKeys.counts(owner, repo) });
    },
  });
}

// ─── Artifacts and caches ──────────────────────────────────────────────────

export function useDeleteArtifact(owner: string, repo: string, runId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: number) => {
      await getGitHubClient().request(
        "DELETE /repos/{owner}/{repo}/actions/artifacts/{artifact_id}",
        { owner, repo, artifact_id: id },
      );
    },
    onSuccess: (_, id) => {
      qc.setQueryData<Artifact[]>(actionsKeys.artifacts(owner, repo, runId), (all) =>
        all?.filter((a) => a.id !== id),
      );
    },
  });
}

export function withoutCache(data: InfiniteData<CachesPage> | undefined, id: number) {
  if (!data?.pages.some((page) => page.actions_caches.some((c) => c.id === id))) return data;
  return {
    ...data,
    pages: data.pages.map((page) => ({
      total_count: Math.max(0, page.total_count - 1),
      actions_caches: page.actions_caches.filter((c) => c.id !== id),
    })),
  };
}

export function useDeleteCache(owner: string, repo: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: number) => {
      await getGitHubClient().request("DELETE /repos/{owner}/{repo}/actions/caches/{cache_id}", {
        owner,
        repo,
        cache_id: id,
      });
    },
    onSuccess: (_, id) => {
      const key = actionsKeys.caches(owner, repo);
      qc.setQueriesData<InfiniteData<CachesPage>>({ queryKey: [...key, "list"] }, (data) =>
        withoutCache(data, id),
      );
      void qc.invalidateQueries({ queryKey: [...key, "usage"] });
    },
  });
}
