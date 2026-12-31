import { describe, expect, test } from "bun:test";
import type { PrMergeStatusData } from "@/app/features/pulls/hooks";
import { buildCheckBreakdown } from "@/app/features/pulls/lib/mergeReadiness";
import { buildRequirements, mergeVerdict } from "@/app/features/pulls/lib/mergeRequirements";

const status = (over: Partial<PrMergeStatusData> = {}): PrMergeStatusData => ({
  reviewDecision: null,
  mergeable: "MERGEABLE",
  mergeStateStatus: "CLEAN",
  viewerPermission: "WRITE",
  autoMergeRequest: null,
  viewerCanEnableAutoMerge: false,
  viewerCanDisableAutoMerge: false,
  viewerCanMergeAsAdmin: false,
  viewerCanDeleteHeadRef: false,
  viewerCanUpdateBranch: false,
  viewerCannotUpdateReasons: [],
  mergeQueueEnabled: false,
  mergeQueueEntry: null,
  headRefExists: true,
  headRefOid: null,
  baseRefOid: null,
  baseRefName: "main",
  hasClassicProtection: false,
  classicIsAdminEnforced: false,
  hasMergeQueueRule: false,
  rulesetBypass: "none",
  protection: {
    requiresApprovingReviews: false,
    requiredApprovingReviewCount: 0,
    requiresCodeOwnerReviews: false,
    dismissesStaleReviews: false,
    requiresStatusChecks: false,
    requiresStrictStatusChecks: false,
    requiresConversationResolution: false,
    requiredStatusCheckContexts: [],
  },
  reviewThreads: { totalCount: 0, unresolvedCount: 0 },
  ...over,
});

const requirements = (
  mergeStatus: PrMergeStatusData | undefined,
  over: Partial<Parameters<typeof buildRequirements>[0]> = {},
) =>
  buildRequirements({
    base: "main",
    state: "open",
    mergeStatus,
    mergeStatusLoading: !mergeStatus,
    checks: buildCheckBreakdown(
      { checkRuns: [], combined: { state: "success", statuses: [] } } as never,
      mergeStatus,
    ),
    checksPending: false,
    checksError: false,
    hasConflicts: false,
    isBehind: false,
    ...over,
  });

const verdict = (
  mergeStatus: PrMergeStatusData,
  over: Partial<Parameters<typeof buildRequirements>[0]> = {},
) =>
  mergeVerdict({
    base: "main",
    requirements: requirements(mergeStatus, over),
    checking: false,
    checkingTimedOut: false,
    viewerCanMerge: true,
    hasMethods: true,
    mergeStatus,
  });

describe("buildRequirements", () => {
  test("lists nothing when no rule applies", () => {
    expect(requirements(status())).toEqual([]);
  });

  test("open conversations and a stale branch only block when a rule says so", () => {
    const threads = { totalCount: 3, unresolvedCount: 2 };
    const loose = requirements(status({ reviewThreads: threads }), { isBehind: true });
    expect(loose.map((r) => [r.id, r.blocksMerge])).toEqual([
      ["conversations", false],
      ["behind", false],
    ]);
    const protection = {
      ...status().protection,
      requiresConversationResolution: true,
      requiresStrictStatusChecks: true,
    };
    const strict = requirements(status({ reviewThreads: threads, protection }), { isBehind: true });
    expect(strict.every((r) => r.blocksMerge)).toBe(true);
  });

  test("names a required check that never reported", () => {
    const protection = {
      ...status().protection,
      requiresStatusChecks: true,
      requiredStatusCheckContexts: ["build"],
    };
    const [check] = requirements(status({ protection }));
    expect(check).toMatchObject({ id: "checks", blocksMerge: true });
    expect(check?.detail).toContain("build");
  });

  test("an unexplained block still blocks, a known one isn't repeated", () => {
    expect(requirements(status({ mergeStateStatus: "BLOCKED" })).map((r) => r.id)).toEqual([
      "rules",
    ]);
    expect(
      requirements(status({ mergeStateStatus: "BLOCKED", reviewDecision: "REVIEW_REQUIRED" })).map(
        (r) => r.id,
      ),
    ).toEqual(["reviews"]);
  });

  test("loading checks block until the rules are known", () => {
    expect(requirements(undefined, { checksPending: true })[0]?.blocksMerge).toBe(true);
    expect(requirements(status(), { checksPending: true })[0]?.blocksMerge).toBe(false);
  });
});

describe("mergeVerdict", () => {
  test("a failure outranks something still pending", () => {
    const v = verdict(status({ reviewDecision: "REVIEW_REQUIRED" }), { hasConflicts: true });
    expect(v).toMatchObject({ tone: "blocked", title: "Conflicts with main" });
    expect(v.detail).toContain("1 more thing to do");
  });

  test("auto-merge names what it waits for", () => {
    const v = verdict(
      status({
        reviewDecision: "REVIEW_REQUIRED",
        autoMergeRequest: { enabledAt: null, mergeMethod: "squash", enabledBy: null },
      }),
    );
    expect(v.detail).toBe("Waiting on: review required.");
  });

  test("the queue is reported before anything else", () => {
    const v = verdict(status({ mergeQueueEntry: { position: 2, state: "AWAITING_CHECKS" } }));
    expect(v.title).toBe("In the merge queue");
    expect(v.detail).toContain("Position 2");
  });

  test("a clean branch is ready", () => {
    expect(verdict(status())).toMatchObject({ tone: "ready", title: "Ready to merge" });
  });
});
