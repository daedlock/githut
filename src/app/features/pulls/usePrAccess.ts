import type { PullRequest } from "@/app/features/pulls/schemas";
import { useMe } from "@/app/hooks/useMe";
import { useRepo } from "@/app/hooks/useRepo";
import { useCanMutate } from "@/app/lib/connectivity";

/** What the viewer may change on this pull request. GitHub has the last word on every write. */
export function usePrAccess(owner: string, repo: string, pr: PullRequest) {
  const me = useMe().data;
  const repoData = useRepo(owner, repo).data;
  const { canMutate, reason } = useCanMutate();
  const open = canMutate && !repoData?.archived;
  const canPush = !!repoData?.permissions?.push;
  const isAuthor = !!me && me.login === pr.user?.login;
  return {
    me,
    isAuthor,
    /** Title, description, base branch, draft, close. */
    canEdit: open && (isAuthor || canPush),
    /** Labels, assignees, reviewers, milestone. */
    canTriage: open && (canPush || !!repoData?.permissions?.triage),
    /** Hide comments, lock, dismiss reviews. */
    canModerate: open && canPush,
    canWrite: open,
    archived: !!repoData?.archived,
    defaultBranch: repoData?.default_branch,
    reason: repoData?.archived ? "This repository is archived" : reason,
  };
}
