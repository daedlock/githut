import type { PrMergeStatusData } from "@/app/features/pulls/hooks";
import type { CheckBreakdown } from "@/app/features/pulls/lib/mergeReadiness";
import type { PrUiState } from "@/app/features/pulls/lib/prStatus";

// ─── What stands between a pull request and its merge ──────────────────────
//
// Only what applies is listed: a branch with no rules and no conflicts has no
// requirements to read through.

export type RequirementStatus = "pass" | "fail" | "pending" | "warn";

export type Requirement = {
  id: "reviews" | "checks" | "conversations" | "conflicts" | "behind" | "draft" | "rules";
  status: RequirementStatus;
  label: string;
  detail: string;
  blocksMerge: boolean;
};

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

export function buildRequirements({
  base,
  state,
  mergeStatus,
  mergeStatusLoading,
  checks,
  checksPending,
  checksError,
  hasConflicts,
  isBehind,
}: {
  base: string;
  state: PrUiState;
  mergeStatus: PrMergeStatusData | undefined;
  mergeStatusLoading: boolean;
  checks: CheckBreakdown;
  checksPending: boolean;
  checksError: boolean;
  hasConflicts: boolean;
  isBehind: boolean;
}): Requirement[] {
  const out: Requirement[] = [];
  const add = (requirement: Requirement | null) => requirement && out.push(requirement);

  if (state === "draft")
    add({
      id: "draft",
      status: "pending",
      label: "This is a draft",
      detail: "Mark it ready for review before merging.",
      blocksMerge: true,
    });

  if (hasConflicts)
    add({
      id: "conflicts",
      status: "fail",
      label: `Conflicts with ${base}`,
      detail: "Resolve the conflicts on this branch, then push.",
      blocksMerge: true,
    });

  add(reviewRequirement(mergeStatus));
  add(checksRequirement(checks, checksPending, checksError, mergeStatus, mergeStatusLoading));

  const protection = mergeStatus?.protection;
  const unresolved = mergeStatus?.reviewThreads.unresolvedCount ?? 0;
  if (unresolved > 0) {
    const required = protection?.requiresConversationResolution ?? false;
    add({
      id: "conversations",
      status: required ? "fail" : "warn",
      label: `${count(unresolved, "unresolved conversation")}`,
      detail: required
        ? `${base} requires every conversation to be resolved.`
        : "They don't block merging.",
      blocksMerge: required,
    });
  }

  if (isBehind && !hasConflicts) {
    const required = protection?.requiresStrictStatusChecks ?? false;
    add({
      id: "behind",
      status: required ? "fail" : "warn",
      label: `Behind ${base}`,
      detail: required
        ? `${base} requires branches to be up to date before merging.`
        : "The branch is missing newer commits. They don't block merging.",
      blocksMerge: required,
    });
  }

  if (mergeStatus?.mergeStateStatus === "BLOCKED" && !out.some((item) => item.blocksMerge))
    add({
      id: "rules",
      status: "fail",
      label: "Blocked by a rule",
      detail: `GitHub won't say which rule on ${base} isn't met.`,
      blocksMerge: true,
    });

  return out;
}

function reviewRequirement(mergeStatus: PrMergeStatusData | undefined): Requirement | null {
  if (!mergeStatus) return null;
  const { protection, reviewDecision } = mergeStatus;
  const needed = protection.requiredApprovingReviewCount;
  const rule = [
    needed > 0 && count(needed, "approval"),
    protection.requiresCodeOwnerReviews && "a code owner's review",
  ]
    .filter(Boolean)
    .join(" and ");

  if (reviewDecision === "APPROVED")
    return {
      id: "reviews",
      status: "pass",
      label: "Approved",
      detail: rule
        ? `The required ${rule} ${needed > 1 ? "are" : "is"} in.`
        : "Reviewers approved this.",
      blocksMerge: false,
    };
  if (reviewDecision === "CHANGES_REQUESTED")
    return {
      id: "reviews",
      status: "fail",
      label: "Changes requested",
      detail: "The reviewer has to approve, or the review has to be dismissed.",
      blocksMerge: true,
    };
  if (reviewDecision === "REVIEW_REQUIRED" || protection.requiresApprovingReviews)
    return {
      id: "reviews",
      status: "pending",
      label: "Review required",
      detail: rule ? `Needs ${rule}.` : "Needs an approving review.",
      blocksMerge: true,
    };
  return null;
}

function checksRequirement(
  { required, missingRequired }: CheckBreakdown,
  pending: boolean,
  failed: boolean,
  mergeStatus: PrMergeStatusData | undefined,
  mergeStatusLoading: boolean,
): Requirement | null {
  const requiresChecks = mergeStatus?.protection.requiresStatusChecks ?? false;
  if (failed)
    return {
      id: "checks",
      status: "warn",
      label: "Couldn't load checks",
      detail: "Refresh to try again.",
      blocksMerge: requiresChecks,
    };
  if (pending)
    return {
      id: "checks",
      status: "pending",
      label: "Loading checks",
      detail: "",
      // Until both have loaded, a failing required check could still turn up.
      blocksMerge:
        mergeStatusLoading || requiresChecks || mergeStatus?.mergeStateStatus === "BLOCKED",
    };
  if (required.total === 0) return null;
  if (required.failing > 0)
    return {
      id: "checks",
      status: "fail",
      label: `${count(required.failing, "required check")} failing`,
      detail: "Fix and push, or rerun them from the Checks tab.",
      blocksMerge: true,
    };
  if (required.pending > 0)
    return {
      id: "checks",
      status: "pending",
      label: `${count(required.pending, "required check")} running`,
      detail: `${required.passing} of ${required.total} passed.`,
      blocksMerge: true,
    };
  if (required.missing > 0)
    return {
      id: "checks",
      status: "pending",
      label: `${count(required.missing, "required check")} not reported`,
      detail: `Waiting for ${missingRequired.join(", ")}.`,
      blocksMerge: true,
    };
  return null;
}

// ─── The one-line verdict ──────────────────────────────────────────────────

export type MergeTone = "ready" | "blocked" | "waiting" | "quiet";
export type MergeVerdict = { tone: MergeTone; title: string; detail: string };

/** What the merge box says first, and what the header repeats. */
export function mergeVerdict({
  base,
  requirements,
  checking,
  checkingTimedOut,
  viewerCanMerge,
  hasMethods,
  mergeStatus,
}: {
  base: string;
  requirements: readonly Requirement[];
  checking: boolean;
  checkingTimedOut: boolean;
  viewerCanMerge: boolean;
  hasMethods: boolean;
  mergeStatus: PrMergeStatusData | undefined;
}): MergeVerdict {
  const queued = mergeStatus?.mergeQueueEntry;
  if (queued)
    return {
      tone: "waiting",
      title: "In the merge queue",
      detail: queueDetail(queued),
    };

  const blocking = requirements.filter((item) => item.blocksMerge);
  const first = blocking.find((item) => item.status === "fail") ?? blocking[0];
  if (first) {
    if (mergeStatus?.autoMergeRequest)
      return {
        tone: "waiting",
        title: "Merges on its own when it can",
        detail: `Waiting on: ${blocking.map((item) => lowerFirst(item.label)).join(", ")}.`,
      };
    const rest = blocking.length - 1;
    return {
      tone: first.id === "draft" ? "quiet" : first.status === "fail" ? "blocked" : "waiting",
      title: first.label,
      detail: [first.detail, rest > 0 && `${count(rest, "more thing")} to do below.`]
        .filter(Boolean)
        .join(" "),
    };
  }
  if (checking)
    return checkingTimedOut
      ? {
          tone: "waiting",
          title: "GitHub hasn't checked for conflicts yet",
          detail: "Refresh to ask again, or try merging.",
        }
      : { tone: "waiting", title: "Checking for conflicts", detail: "" };
  if (!hasMethods)
    return {
      tone: "quiet",
      title: "Merging is turned off",
      detail: "This repository allows no merge method.",
    };
  if (!viewerCanMerge)
    return {
      tone: "ready",
      title: "Can be merged",
      detail: "Someone with write access has to merge it.",
    };
  return { tone: "ready", title: "Ready to merge", detail: `No conflicts with ${base}.` };
}

const lowerFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

function queueDetail({ position, state }: { position: number; state: string }): string {
  switch (state) {
    case "AWAITING_CHECKS":
      return `Position ${position}. Its checks are running.`;
    case "MERGEABLE":
      return `Position ${position}. Its checks passed and it merges next.`;
    case "UNMERGEABLE":
      return "It can't be merged as it is and will be removed from the queue.";
    case "LOCKED":
      return `Position ${position}. The queue is locked.`;
    default:
      return `Position ${position}.`;
  }
}
