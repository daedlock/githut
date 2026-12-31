import {
  infiniteQueryOptions,
  queryOptions,
  useInfiniteQuery,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useEffect, useMemo } from "react";
import { useRepo } from "@/app/hooks/useRepo";
import { useRepoFile } from "@/app/hooks/useRepoFile";
import { useCanMutate } from "@/app/lib/connectivity";
import { useLiveInterval } from "@/app/lib/freshness";
import { getGitHubClient } from "@/app/lib/github/client";
import { errorStatus } from "@/app/lib/github/errors";
import { fetchAllPages } from "@/app/lib/github/paginate";
import { retrySessionExpiry } from "@/app/lib/query";
import { useAuthStore } from "@/app/stores/auth";
import { parseDispatchInputs } from "./lib/parseDispatchInputs";
import { isWatched } from "./lib/runWatch";
import {
  type Annotation,
  AnnotationSchema,
  type Approval,
  ApprovalSchema,
  type Artifact,
  ArtifactsResponseSchema,
  type CachesPage,
  CachesResponseSchema,
  CacheUsageSchema,
  EnvironmentsResponseSchema,
  type Job,
  JobSchema,
  JobsResponseSchema,
  type PendingDeployment,
  PendingDeploymentSchema,
  type Workflow,
  type WorkflowRun,
  WorkflowRunSchema,
  WorkflowRunsResponseSchema,
  WorkflowsResponseSchema,
} from "./schemas";

export const actionsKeys = {
  workflows: (owner: string, repo: string) => ["actions-workflows", owner, repo] as const,
  runs: (owner: string, repo: string, filters: RunsFilters) =>
    ["actions-runs", owner, repo, filters] as const,
  run: (owner: string, repo: string, runId: number) => ["actions-run", owner, repo, runId] as const,
  jobs: (owner: string, repo: string, runId: number, attempt?: number) =>
    ["actions-jobs", owner, repo, runId, ...(attempt ? [attempt] : [])] as const,
  artifacts: (owner: string, repo: string, runId: number) =>
    ["actions-artifacts", owner, repo, runId] as const,
  logs: (owner: string, repo: string, jobId: number) =>
    ["actions-logs", owner, repo, jobId] as const,
  counts: (owner: string, repo: string) => ["actions-run-count", owner, repo] as const,
  deployments: (owner: string, repo: string, runId: number) =>
    ["actions-deployments", owner, repo, runId] as const,
  caches: (owner: string, repo: string) => ["actions-caches", owner, repo] as const,
};

export const RUN_STATUSES = [
  "queued",
  "in_progress",
  "waiting",
  "pending",
  "completed",
  "success",
  "failure",
  "cancelled",
  "skipped",
  "timed_out",
  "action_required",
  "neutral",
  "stale",
  "requested",
] as const;
export type RunsFilters = {
  workflowId?: number;
  status?: (typeof RUN_STATUSES)[number];
  branch?: string;
  event?: string;
  actor?: string;
};
const validId = (id: number) => Number.isSafeInteger(id) && id > 0;
const retry = (count: number, error: unknown) =>
  count < 2 && ![403, 404, 422, 429].includes((error as { status?: number })?.status ?? 0);
const requestOptions = { retry };

export const workflowsQueryOptions = (owner: string, repo: string) =>
  queryOptions({
    ...requestOptions,
    queryKey: actionsKeys.workflows(owner, repo),
    staleTime: 10 * 60_000,
    queryFn: async ({ signal }): Promise<Workflow[]> => {
      const workflows: Workflow[] = [];
      for (let page = 1; ; page++) {
        const res = await getGitHubClient().request("GET /repos/{owner}/{repo}/actions/workflows", {
          owner,
          repo,
          per_page: 100,
          page,
          request: { signal },
        });
        const data = WorkflowsResponseSchema.parse(res.data);
        workflows.push(...data.workflows);
        if (data.workflows.length < 100 || workflows.length >= data.total_count) return workflows;
      }
    },
  });
export function useWorkflows(owner: string, repo: string) {
  const token = useAuthStore((s) => s.token);
  return useQuery({ ...workflowsQueryOptions(owner, repo), enabled: !!token && !!owner && !!repo });
}

const RUNS_PER_PAGE = 30;
export const workflowRunsQueryOptions = (owner: string, repo: string, filters: RunsFilters = {}) =>
  infiniteQueryOptions({
    ...requestOptions,
    queryKey: actionsKeys.runs(owner, repo, filters),
    staleTime: 10_000,
    initialPageParam: 1,
    getNextPageParam: (lastPage: WorkflowRun[], _all, lastPageParam) =>
      lastPage.length < RUNS_PER_PAGE ? undefined : lastPageParam + 1,
    queryFn: async ({ pageParam, signal }): Promise<WorkflowRun[]> => {
      const { workflowId, ...rest } = filters;
      const base = {
        owner,
        repo,
        ...rest,
        per_page: RUNS_PER_PAGE,
        page: pageParam,
        request: { signal },
      };
      const client = getGitHubClient();
      const res = workflowId
        ? await client.request("GET /repos/{owner}/{repo}/actions/workflows/{workflow_id}/runs", {
            ...base,
            workflow_id: workflowId,
          })
        : await client.request("GET /repos/{owner}/{repo}/actions/runs", base);
      return WorkflowRunsResponseSchema.parse(res.data).workflow_runs;
    },
  });
export function useWorkflowRuns(owner: string, repo: string, filters: RunsFilters = {}) {
  const token = useAuthStore((s) => s.token);
  const live = useLiveInterval();
  return useInfiniteQuery({
    ...workflowRunsQueryOptions(owner, repo, filters),
    enabled: !!token && !!owner && !!repo,
    // Idle lists also refresh so newly dispatched runs can appear. A refresh
    // re-reads every loaded page, so the more there are the slower it gets.
    refetchInterval: (q) => {
      const pages = q.state.data?.pages ?? [];
      if (pages.length > 5) return false;
      return pages.some((page) => page.some((run) => run.status !== "completed"))
        ? live("ci", Math.max(5_000, (pages.length - 1) * 10_000))
        : live("changing", Math.max(30_000, pages.length * 20_000));
    },
  });
}

/** How many runs match. Asks for one, because only the total is of interest. */
export function useRunCount(owner: string, repo: string, filters: RunsFilters, enabled = true) {
  const token = useAuthStore((s) => s.token);
  return useQuery({
    ...requestOptions,
    queryKey: [...actionsKeys.counts(owner, repo), filters],
    staleTime: 60_000,
    enabled: enabled && !!token && !!owner && !!repo,
    queryFn: async ({ signal }): Promise<number> => {
      const { workflowId, ...rest } = filters;
      const base = { owner, repo, ...rest, per_page: 1, request: { signal } };
      const client = getGitHubClient();
      const res = workflowId
        ? await client.request("GET /repos/{owner}/{repo}/actions/workflows/{workflow_id}/runs", {
            ...base,
            workflow_id: workflowId,
          })
        : await client.request("GET /repos/{owner}/{repo}/actions/runs", base);
      return WorkflowRunsResponseSchema.parse(res.data).total_count;
    },
  });
}

export const workflowRunQueryOptions = (owner: string, repo: string, runId: number) =>
  queryOptions({
    ...requestOptions,
    queryKey: actionsKeys.run(owner, repo, runId),
    staleTime: 5_000,
    queryFn: async ({ signal }): Promise<WorkflowRun> => {
      const res = await getGitHubClient().request(
        "GET /repos/{owner}/{repo}/actions/runs/{run_id}",
        {
          owner,
          repo,
          run_id: runId,
          request: { signal },
        },
      );
      return WorkflowRunSchema.parse(res.data);
    },
  });
export function useWorkflowRun(owner: string, repo: string, runId: number) {
  const token = useAuthStore((s) => s.token);
  const live = useLiveInterval();
  return useQuery({
    ...workflowRunQueryOptions(owner, repo, runId),
    enabled: !!token && !!owner && !!repo && validId(runId),
    // A finished run still refreshes at the tab's cadence so a rerun started
    // elsewhere (or still propagating) shows up.
    refetchInterval: (q) =>
      live(
        isWatched(runId) || (q.state.data && q.state.data.status !== "completed")
          ? "ci"
          : "changing",
      ),
  });
}

/** An earlier attempt of a run. It is over, so it never changes. */
export function useRunAttempt(
  owner: string,
  repo: string,
  runId: number,
  attempt: number | undefined,
) {
  const token = useAuthStore((s) => s.token);
  return useQuery({
    ...requestOptions,
    queryKey: [...actionsKeys.run(owner, repo, runId), "attempt", attempt],
    staleTime: Number.POSITIVE_INFINITY,
    enabled: !!token && validId(runId) && !!attempt,
    queryFn: async ({ signal }): Promise<WorkflowRun> => {
      const res = await getGitHubClient().request(
        "GET /repos/{owner}/{repo}/actions/runs/{run_id}/attempts/{attempt_number}",
        { owner, repo, run_id: runId, attempt_number: attempt ?? 1, request: { signal } },
      );
      return WorkflowRunSchema.parse(res.data);
    },
  });
}

export const runJobsQueryOptions = (owner: string, repo: string, runId: number, attempt?: number) =>
  queryOptions({
    ...requestOptions,
    queryKey: actionsKeys.jobs(owner, repo, runId, attempt),
    staleTime: 5_000,
    queryFn: async ({ signal }): Promise<Job[]> => {
      const jobs: Job[] = [];
      for (let page = 1; ; page++) {
        const base = { owner, repo, run_id: runId, per_page: 100, page, request: { signal } };
        const client = getGitHubClient();
        const res = attempt
          ? await client.request(
              "GET /repos/{owner}/{repo}/actions/runs/{run_id}/attempts/{attempt_number}/jobs",
              {
                ...base,
                attempt_number: attempt,
              },
            )
          : await client.request("GET /repos/{owner}/{repo}/actions/runs/{run_id}/jobs", {
              ...base,
              filter: "latest",
            });
        const data = JobsResponseSchema.parse(res.data);
        jobs.push(...data.jobs);
        if (data.jobs.length < 100 || jobs.length >= data.total_count) return jobs;
      }
    },
  });
export function useRunJobs(owner: string, repo: string, runId: number, run?: WorkflowRun) {
  const token = useAuthStore((s) => s.token);
  const qc = useQueryClient();
  const attempt = run?.run_attempt;
  const status = run?.status;
  const live = useLiveInterval();
  // Reconcile once on completion even if a jobs response briefly trails run metadata.
  useEffect(() => {
    if (status === "completed")
      void qc.invalidateQueries({ queryKey: actionsKeys.jobs(owner, repo, runId, attempt) });
  }, [qc, owner, repo, runId, attempt, status]);
  return useQuery({
    ...runJobsQueryOptions(owner, repo, runId, attempt),
    enabled: !!token && validId(runId) && !!run,
    refetchInterval: (q) =>
      live(
        (status !== "completed" || !!q.state.data?.some((j) => j.status !== "completed")) && "ci",
      ),
  });
}

export function useJob(owner: string, repo: string, jobId: number) {
  const token = useAuthStore((s) => s.token);
  const live = useLiveInterval();
  return useQuery({
    ...requestOptions,
    queryKey: ["actions-job", owner, repo, jobId],
    staleTime: 10_000,
    enabled: !!token && !!owner && !!repo && validId(jobId),
    queryFn: async ({ signal }): Promise<Job> => {
      const res = await getGitHubClient().request(
        "GET /repos/{owner}/{repo}/actions/jobs/{job_id}",
        {
          owner,
          repo,
          job_id: jobId,
          request: { signal },
        },
      );
      return JobSchema.parse(res.data);
    },
    refetchInterval: (q) => live(!!q.state.data && q.state.data.status !== "completed" && "ci"),
  });
}

export const runArtifactsQueryOptions = (owner: string, repo: string, runId: number) =>
  queryOptions({
    ...requestOptions,
    queryKey: actionsKeys.artifacts(owner, repo, runId),
    staleTime: 30_000,
    queryFn: async ({ signal }): Promise<Artifact[]> => {
      const artifacts: Artifact[] = [];
      for (let page = 1; ; page++) {
        const res = await getGitHubClient().request(
          "GET /repos/{owner}/{repo}/actions/runs/{run_id}/artifacts",
          {
            owner,
            repo,
            run_id: runId,
            per_page: 100,
            page,
            request: { signal },
          },
        );
        const data = ArtifactsResponseSchema.parse(res.data);
        artifacts.push(...data.artifacts);
        if (data.artifacts.length < 100 || artifacts.length >= data.total_count) return artifacts;
      }
    },
  });
export function useRunArtifacts(owner: string, repo: string, runId: number, run?: WorkflowRun) {
  const token = useAuthStore((s) => s.token);
  const qc = useQueryClient();
  const status = run?.status;
  const attempt = run?.run_attempt;
  const live = useLiveInterval();
  useEffect(() => {
    if (status === "completed" && attempt)
      void qc.invalidateQueries({ queryKey: actionsKeys.artifacts(owner, repo, runId) });
  }, [qc, owner, repo, runId, status, attempt]);
  return useQuery({
    ...runArtifactsQueryOptions(owner, repo, runId),
    enabled: !!token && validId(runId) && !!run,
    refetchInterval: () => live(!!status && status !== "completed" && "ci", 10_000),
  });
}

export const jobLogsQueryOptions = (
  owner: string,
  repo: string,
  jobId: number,
  { isLive = false, pollUntil }: { isLive?: boolean; pollUntil?: number } = {},
) =>
  queryOptions<string>({
    // What a running job returned is never taken for the finished log.
    queryKey: [...actionsKeys.logs(owner, repo, jobId), isLive ? "live" : "final"],
    staleTime: isLive ? 0 : Infinity,
    gcTime: 10 * 60_000,
    retry: retrySessionExpiry,
    refetchInterval: (q) => {
      const status = (q.state.error as { status?: number } | null)?.status;
      if (status === 401 || status === 403 || status === 410 || status === 429) return false;
      // GitHub publishes the text when the job ends, so there is no hurry.
      if (isLive) return 15_000;
      return pollUntil &&
        Date.now() < pollUntil &&
        (!q.state.data || q.state.isInvalidated || q.state.status === "error")
        ? 3_000
        : false;
    },
    queryFn: async ({ signal }): Promise<string> => {
      const token = useAuthStore.getState().token;
      if (!token) throw new Error("Not authenticated");
      const res = await fetch(
        `/api/actions/jobs/${jobId}/logs?owner=${encodeURIComponent(owner)}&repo=${encodeURIComponent(repo)}`,
        {
          headers: { Authorization: `Bearer ${token}` },
          signal,
        },
      );
      if (res.status === 401 && useAuthStore.getState().token === token)
        useAuthStore.getState().markExpired();
      if (!res.ok)
        throw Object.assign(new Error(`Could not load logs (${res.status}).`), {
          status: res.status,
        });
      return res.text();
    },
  });
export function useJobLogs(
  owner: string,
  repo: string,
  jobId: number,
  {
    isLive = false,
    enabled = true,
    pollUntil,
  }: { isLive?: boolean; enabled?: boolean; pollUntil?: number } = {},
) {
  const token = useAuthStore((s) => s.token);
  return useQuery({
    ...jobLogsQueryOptions(owner, repo, jobId, { isLive, pollUntil }),
    enabled: enabled && !!token && validId(jobId),
  });
}

// ─── Why a job failed ──────────────────────────────────────────────────────

/** A job's id is also its check run's id, which is where annotations live. */
export function useJobAnnotations(owner: string, repo: string, jobId: number, enabled = true) {
  const token = useAuthStore((s) => s.token);
  return useQuery({
    ...requestOptions,
    queryKey: ["actions-annotations", owner, repo, jobId],
    staleTime: 5 * 60_000,
    enabled: enabled && !!token && validId(jobId),
    queryFn: async ({ signal }): Promise<Annotation[]> => {
      const res = await getGitHubClient().request(
        "GET /repos/{owner}/{repo}/check-runs/{check_run_id}/annotations",
        { owner, repo, check_run_id: jobId, per_page: 50, request: { signal } },
      );
      return AnnotationSchema.array().parse(res.data);
    },
  });
}

// ─── Deployment reviews ────────────────────────────────────────────────────

export function usePendingDeployments(
  owner: string,
  repo: string,
  runId: number,
  waiting: boolean,
) {
  const token = useAuthStore((s) => s.token);
  const live = useLiveInterval();
  return useQuery({
    ...requestOptions,
    queryKey: [...actionsKeys.deployments(owner, repo, runId), "pending"],
    staleTime: 10_000,
    enabled: waiting && !!token && validId(runId),
    refetchInterval: () => live(waiting && "ci"),
    queryFn: async ({ signal }): Promise<PendingDeployment[]> => {
      const res = await getGitHubClient().request(
        "GET /repos/{owner}/{repo}/actions/runs/{run_id}/pending_deployments",
        { owner, repo, run_id: runId, request: { signal } },
      );
      return PendingDeploymentSchema.array().parse(res.data);
    },
  });
}

export function useApprovals(owner: string, repo: string, runId: number, enabled = true) {
  const token = useAuthStore((s) => s.token);
  return useQuery({
    ...requestOptions,
    queryKey: [...actionsKeys.deployments(owner, repo, runId), "approvals"],
    staleTime: 60_000,
    enabled: enabled && !!token && validId(runId),
    queryFn: async ({ signal }): Promise<Approval[]> => {
      const res = await getGitHubClient().request(
        "GET /repos/{owner}/{repo}/actions/runs/{run_id}/approvals",
        { owner, repo, run_id: runId, request: { signal } },
      );
      return ApprovalSchema.array().parse(res.data);
    },
  });
}

export function useEnvironments(owner: string, repo: string, enabled = true) {
  const token = useAuthStore((s) => s.token);
  return useQuery({
    ...requestOptions,
    queryKey: ["repo-environments", owner, repo],
    staleTime: 5 * 60_000,
    enabled: enabled && !!token,
    queryFn: ({ signal }): Promise<string[]> =>
      fetchAllPages(
        (page) =>
          getGitHubClient().request("GET /repos/{owner}/{repo}/environments", {
            owner,
            repo,
            per_page: 100,
            page,
            request: { signal },
          }),
        (data) => EnvironmentsResponseSchema.parse(data).environments.map((e) => e.name),
      ),
  });
}

// ─── Repository state ──────────────────────────────────────────────────────

/** Whether Actions is on. Only admins may ask, so everyone else gets null. */
export function useActionsEnabled(owner: string, repo: string, enabled: boolean) {
  const token = useAuthStore((s) => s.token);
  return useQuery({
    ...requestOptions,
    queryKey: ["actions-permissions", owner, repo],
    staleTime: 5 * 60_000,
    enabled: enabled && !!token,
    queryFn: async ({ signal }): Promise<boolean | null> => {
      try {
        const res = await getGitHubClient().request(
          "GET /repos/{owner}/{repo}/actions/permissions",
          { owner, repo, request: { signal } },
        );
        return (res.data as { enabled: boolean }).enabled;
      } catch (error) {
        if (errorStatus(error) === 403 || errorStatus(error) === 404) return null;
        throw error;
      }
    },
  });
}

/** Whether this account may change runs and workflows here, and if not, why. */
export function useActionsAccess(owner: string, repo: string) {
  const { canMutate, reason } = useCanMutate();
  const permissions = useRepo(owner, repo).data?.permissions;
  if (!canMutate) return { canWrite: false, reason };
  // Unknown permissions are left to GitHub to judge.
  if (permissions && !permissions.push)
    return { canWrite: false, reason: `You need write access to ${owner}/${repo} to do this.` };
  return { canWrite: true, reason: undefined };
}

// ─── Caches ────────────────────────────────────────────────────────────────

const CACHES_PER_PAGE = 50;
export type CacheFilters = {
  key?: string;
  ref?: string;
  sort: "last_accessed_at" | "size_in_bytes" | "created_at";
};
export function useCaches(owner: string, repo: string, filters: CacheFilters) {
  const token = useAuthStore((s) => s.token);
  return useInfiniteQuery({
    ...requestOptions,
    queryKey: [...actionsKeys.caches(owner, repo), "list", filters],
    staleTime: 30_000,
    enabled: !!token,
    initialPageParam: 1,
    getNextPageParam: (last: CachesPage, _all, page) =>
      last.actions_caches.length < CACHES_PER_PAGE ? undefined : page + 1,
    queryFn: async ({ pageParam, signal }): Promise<CachesPage> => {
      const res = await getGitHubClient().request("GET /repos/{owner}/{repo}/actions/caches", {
        owner,
        repo,
        ...filters,
        direction: "desc",
        per_page: CACHES_PER_PAGE,
        page: pageParam,
        request: { signal },
      });
      return CachesResponseSchema.parse(res.data);
    },
  });
}

export function useCacheUsage(owner: string, repo: string) {
  const token = useAuthStore((s) => s.token);
  return useQuery({
    ...requestOptions,
    queryKey: [...actionsKeys.caches(owner, repo), "usage"],
    staleTime: 60_000,
    enabled: !!token,
    queryFn: async ({ signal }) => {
      const res = await getGitHubClient().request("GET /repos/{owner}/{repo}/actions/cache/usage", {
        owner,
        repo,
        request: { signal },
      });
      return CacheUsageSchema.parse(res.data);
    },
  });
}

// ─── What starts a workflow ────────────────────────────────────────────────

/** The workflow file at a ref (default branch when left out), read for its triggers. */
export function useWorkflowDispatchSchema(
  owner: string,
  repo: string,
  path: string | undefined,
  ref?: string,
  enabled = true,
) {
  const file = useRepoFile(owner, repo, path ?? "", ref, { enabled });
  const schema = useMemo(
    () => (file.data ? parseDispatchInputs(file.data.content) : null),
    [file.data],
  );
  return {
    schema,
    isPending: file.isPending,
    isError: file.isError,
    error: file.error,
    refetch: file.refetch,
  };
}
