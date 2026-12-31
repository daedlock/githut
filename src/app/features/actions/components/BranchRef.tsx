import { Link } from "@tanstack/react-router";
import { GitBranch } from "lucide-react";
import { cn } from "@/app/lib/cn";
import type { WorkflowRun } from "../schemas";

/** The run's branch, leading to every run on it. A fork's branch says whose it is. */
export function BranchRef({
  owner,
  repo,
  run,
  className,
}: {
  owner: string;
  repo: string;
  run: WorkflowRun;
  className?: string;
}) {
  if (!run.head_branch) return null;
  const from = run.head_repository?.full_name;
  const fork = from && from.toLowerCase() !== `${owner}/${repo}`.toLowerCase();
  const name = fork ? `${from.split("/")[0]}:${run.head_branch}` : run.head_branch;
  return (
    <Link
      to="/$owner/$repo/actions"
      params={{ owner, repo }}
      search={{ branch: run.head_branch }}
      title={`Runs on ${name}`}
      className={cn(
        "inline-flex min-w-0 items-center gap-1 rounded-sm font-mono outline-none hover:text-foreground hover:underline focus-visible:ring-1 focus-visible:ring-ring",
        className,
      )}
    >
      <GitBranch className="size-3 shrink-0 text-(--color-fg-faint)" aria-hidden />
      <span className="truncate">{name}</span>
    </Link>
  );
}
