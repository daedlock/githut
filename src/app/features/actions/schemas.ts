import { z } from "zod";

// ─── Raw GitHub enums ──────────────────────────────────────────────────────
//
// Kept as string unions (not exhaustive enums) so a new GitHub value doesn't
// crash Zod parsing. `toUiStatus` collapses whatever we receive into the
// narrow union the UI actually cares about.

export const RunStatusSchema = z.string();
export type RunStatus = z.infer<typeof RunStatusSchema>;

export const RunConclusionSchema = z.string().nullable();
export type RunConclusion = z.infer<typeof RunConclusionSchema>;

// ─── Actors ────────────────────────────────────────────────────────────────

const ActorSchema = z
  .object({
    login: z.string(),
    avatar_url: z.string(),
  })
  .nullable();

// ─── Workflow ──────────────────────────────────────────────────────────────

export const WorkflowSchema = z.object({
  id: z.number(),
  node_id: z.string(),
  name: z.string(),
  path: z.string(),
  // active, deleted, disabled_fork, disabled_inactivity, disabled_manually
  state: z.string(),
  created_at: z.string(),
  updated_at: z.string(),
  html_url: z.string(),
  badge_url: z.string(),
});
export type Workflow = z.infer<typeof WorkflowSchema>;

export const WorkflowsResponseSchema = z.object({
  total_count: z.number(),
  workflows: z.array(WorkflowSchema),
});

// ─── Run ───────────────────────────────────────────────────────────────────

export const WorkflowRunSchema = z.object({
  id: z.number(),
  name: z.string().nullable(),
  display_title: z.string(),
  head_branch: z.string().nullable(),
  head_sha: z.string(),
  path: z.string(),
  run_number: z.number(),
  run_attempt: z.number(),
  event: z.string(),
  status: RunStatusSchema,
  conclusion: RunConclusionSchema,
  workflow_id: z.number(),
  url: z.string(),
  html_url: z.string(),
  /** Empty for runs from a fork, and may name pull requests in other repositories. */
  pull_requests: z
    .array(
      z.object({
        number: z.number(),
        base: z.object({ repo: z.object({ url: z.string() }) }).nullish(),
      }),
    )
    .nullish(),
  head_repository: z.object({ full_name: z.string() }).nullish(),
  created_at: z.string(),
  updated_at: z.string(),
  run_started_at: z.string().nullish(),
  actor: ActorSchema,
  triggering_actor: ActorSchema,
  head_commit: z
    .object({
      id: z.string(),
      message: z.string(),
      timestamp: z.string(),
      author: z.object({ name: z.string(), email: z.string() }).nullable(),
    })
    .nullable(),
});
export type WorkflowRun = z.infer<typeof WorkflowRunSchema>;

export const WorkflowRunsResponseSchema = z.object({
  total_count: z.number(),
  workflow_runs: z.array(WorkflowRunSchema),
});

// ─── Job + step ────────────────────────────────────────────────────────────

export const StepSchema = z.object({
  name: z.string(),
  status: RunStatusSchema,
  conclusion: RunConclusionSchema,
  number: z.number(),
  started_at: z.string().nullable().optional(),
  completed_at: z.string().nullable().optional(),
});
export type Step = z.infer<typeof StepSchema>;

export const JobSchema = z.object({
  id: z.number(),
  run_id: z.number(),
  run_attempt: z.number().optional(),
  node_id: z.string(),
  url: z.string(),
  html_url: z.string().nullable(),
  status: RunStatusSchema,
  conclusion: RunConclusionSchema,
  name: z.string(),
  started_at: z.string().nullable().optional(),
  completed_at: z.string().nullable().optional(),
  steps: z.array(StepSchema).default([]),
  runner_name: z.string().nullable().optional(),
  runner_group_name: z.string().nullable().optional(),
  labels: z.array(z.string()).default([]),
});
export type Job = z.infer<typeof JobSchema>;

export const JobsResponseSchema = z.object({
  total_count: z.number(),
  jobs: z.array(JobSchema),
});

// ─── Artifacts ─────────────────────────────────────────────────────────────

export const ArtifactSchema = z.object({
  id: z.number(),
  name: z.string(),
  size_in_bytes: z.number(),
  url: z.string(),
  archive_download_url: z.string(),
  expired: z.boolean(),
  created_at: z.string().nullable(),
  expires_at: z.string().nullable(),
  workflow_run: z
    .object({ id: z.number(), head_branch: z.string().nullable(), head_sha: z.string() })
    .nullable()
    .optional(),
});
export type Artifact = z.infer<typeof ArtifactSchema>;

export const ArtifactsResponseSchema = z.object({
  total_count: z.number(),
  artifacts: z.array(ArtifactSchema),
});

// ─── Annotations ───────────────────────────────────────────────────────────

export const AnnotationSchema = z.object({
  path: z.string(),
  start_line: z.number(),
  end_line: z.number(),
  annotation_level: z.enum(["failure", "warning", "notice"]).catch("notice"),
  title: z.string().nullable(),
  message: z
    .string()
    .nullable()
    .transform((m) => m ?? ""),
  raw_details: z.string().nullish(),
});
export type Annotation = z.infer<typeof AnnotationSchema>;

// ─── Deployment reviews ────────────────────────────────────────────────────

const ReviewerSchema = z.object({
  type: z.string(),
  reviewer: z.object({
    login: z.string().optional(),
    name: z.string().nullish(),
    slug: z.string().optional(),
  }),
});

export const PendingDeploymentSchema = z.object({
  environment: z.object({ id: z.number(), name: z.string() }),
  /** Minutes. */
  wait_timer: z.number(),
  wait_timer_started_at: z.string().nullable(),
  current_user_can_approve: z.boolean(),
  reviewers: z.array(ReviewerSchema).default([]),
});
export type PendingDeployment = z.infer<typeof PendingDeploymentSchema>;

export const ApprovalSchema = z.object({
  state: z.string(),
  comment: z.string().nullish(),
  user: ActorSchema,
  environments: z.array(z.object({ id: z.number(), name: z.string() })).default([]),
});
export type Approval = z.infer<typeof ApprovalSchema>;

export const EnvironmentsResponseSchema = z.object({
  environments: z.array(z.object({ id: z.number(), name: z.string() })).default([]),
});

// ─── Caches ────────────────────────────────────────────────────────────────

export const ActionsCacheSchema = z.object({
  id: z.number(),
  ref: z.string().nullish(),
  key: z.string(),
  last_accessed_at: z.string().nullish(),
  created_at: z.string().nullish(),
  size_in_bytes: z.number(),
});
export type ActionsCache = z.infer<typeof ActionsCacheSchema>;

export const CachesResponseSchema = z.object({
  total_count: z.number(),
  actions_caches: z.array(ActionsCacheSchema),
});
export type CachesPage = z.infer<typeof CachesResponseSchema>;

export const CacheUsageSchema = z.object({
  active_caches_size_in_bytes: z.number(),
  active_caches_count: z.number(),
});
