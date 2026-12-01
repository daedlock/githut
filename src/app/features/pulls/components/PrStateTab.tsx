import { GitPullRequest, GitPullRequestClosed } from "lucide-react";
import { StateTab } from "@/app/features/issues/components/StateTab";
import type { PullsState } from "@/app/features/pulls/hooks";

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
  return (
    <StateTab
      icon={state === "open" ? GitPullRequest : GitPullRequestClosed}
      label={state === "open" ? "Open" : "Closed"}
      activeTone={state === "open" ? "text-[var(--color-success)]" : "text-muted-foreground"}
      count={count}
      isActive={isActive}
      onClick={onClick}
    />
  );
}
