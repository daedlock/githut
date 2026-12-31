import { useQueryClient } from "@tanstack/react-query";
import { useMemo } from "react";
import {
  isMergeabilityPollExhausted,
  type MergeMethod,
  pullsKeys,
  resetMergeabilityPoll,
  usePrChecks,
  usePrMergeStatus,
} from "@/app/features/pulls/hooks";
import {
  buildCheckBreakdown,
  evaluateMergeReadiness,
  resolveMergeability,
} from "@/app/features/pulls/lib/mergeReadiness";
import { buildRequirements, mergeVerdict } from "@/app/features/pulls/lib/mergeRequirements";
import { toUiState } from "@/app/features/pulls/lib/prStatus";
import type { PullRequest } from "@/app/features/pulls/schemas";
import { useRepo } from "@/app/hooks/useRepo";
import { evictETagsForRepo } from "@/app/lib/github/client";

/** Everything the merge box and the header's one-line status decide from. */
export function useMergeState(owner: string, repo: string, pr: PullRequest) {
  const queryClient = useQueryClient();
  const repoData = useRepo(owner, repo).data;
  const checksQuery = usePrChecks(owner, repo, pr.head.sha);
  const mergeStatusQuery = usePrMergeStatus(owner, repo, pr.number, pr.base.ref);
  const mergeStatus = mergeStatusQuery.data;
  const state = toUiState(pr);

  const allowedMethods = useMemo(() => {
    const methods: MergeMethod[] = [];
    if (repoData?.allow_merge_commit !== false) methods.push("merge");
    if (repoData?.allow_squash_merge !== false) methods.push("squash");
    if (repoData?.allow_rebase_merge !== false) methods.push("rebase");
    return methods;
  }, [repoData]);
  const checks = useMemo(
    () => buildCheckBreakdown(checksQuery.data, mergeStatus),
    [checksQuery.data, mergeStatus],
  );

  const mergeability = resolveMergeability(pr, mergeStatus);
  const hasConflicts = mergeability === "conflicting";
  const checking = mergeability === "checking";
  const checkingTimedOut =
    checking && isMergeabilityPollExhausted(owner, repo, pr.number, pr.head.sha);
  const isBehind = pr.mergeable_state === "behind" || mergeStatus?.mergeStateStatus === "BEHIND";

  const requirements = buildRequirements({
    base: pr.base.ref,
    state,
    mergeStatus,
    mergeStatusLoading: mergeStatusQuery.isPending,
    checks,
    checksPending: checksQuery.isPending,
    checksError: checksQuery.isError,
    hasConflicts,
    isBehind,
  });
  const readiness = evaluateMergeReadiness({
    state,
    mergeability,
    mergeabilityTimedOut: checkingTimedOut,
    blockedByRequirements: requirements.some((item) => item.blocksMerge),
    allowedMethods,
    repoPermissions: repoData?.permissions,
    mergeStatus,
  });
  const verdict = mergeVerdict({
    base: pr.base.ref,
    requirements,
    checking,
    checkingTimedOut,
    viewerCanMerge: readiness.viewerCanMerge,
    hasMethods: allowedMethods.length > 0,
    mergeStatus,
  });

  function refresh() {
    evictETagsForRepo(owner, repo);
    resetMergeabilityPoll(owner, repo, pr.number);
    return Promise.all(
      [
        pullsKeys.detail(owner, repo, pr.number),
        pullsKeys.mergeStatus(owner, repo, pr.number),
        pullsKeys.checks(owner, repo, pr.head.sha),
      ].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
    );
  }

  return {
    state,
    repo: repoData,
    checksQuery,
    mergeStatusQuery,
    mergeStatus,
    allowedMethods,
    checks,
    hasConflicts,
    checking,
    checkingTimedOut,
    isBehind,
    requirements,
    readiness,
    verdict,
    refresh,
    refreshing: checksQuery.isFetching || mergeStatusQuery.isFetching,
  };
}
