import { useParams } from "@tanstack/react-router";
import { RefPicker } from "@/app/components/repo/RefPicker";
import type { RepoBranch } from "@/app/hooks/useRepoBranches";

/** The branch-only form of `RefPicker`, for pages that filter by branch. */
export function BranchSelector({
  value,
  defaultBranch,
  onChange,
}: {
  /** No longer read: the picker searches on GitHub instead of filtering a first page. */
  branches?: RepoBranch[] | undefined;
  value: string | undefined;
  defaultBranch: string | undefined;
  isLoading?: boolean;
  onChange: (branch: string) => void;
}) {
  const { owner = "", repo = "" } = useParams({ strict: false }) as {
    owner?: string;
    repo?: string;
  };
  return (
    <RefPicker
      owner={owner}
      repo={repo}
      value={value}
      defaultBranch={defaultBranch}
      kinds={["branch"]}
      onChange={onChange}
    />
  );
}
