import { GitMerge, GitPullRequest, GitPullRequestClosed, Layers } from "lucide-react";
import { StateTab } from "@/app/features/issues/components/StateTab";
import type { PullsState } from "@/app/features/pulls/hooks";

const TABS = {
  open: { icon: GitPullRequest, label: "Open", activeTone: "text-(--color-success)" },
  merged: { icon: GitMerge, label: "Merged", activeTone: "text-(--color-pr-merged)" },
  closed: { icon: GitPullRequestClosed, label: "Closed", activeTone: "text-(--color-danger)" },
  all: { icon: Layers, label: "All", activeTone: "text-foreground" },
} satisfies Record<PullsState, object>;

/** The PR list's state tab: the shared StateTab with pull-request icons. */
export function PrStateTab({
  state,
  count,
  isActive,
  onClick,
}: {
  state: PullsState;
  count: number | undefined;
  isActive: boolean;
  onClick: () => void;
}) {
  return <StateTab {...TABS[state]} count={count} isActive={isActive} onClick={onClick} />;
}
