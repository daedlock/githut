import { CommitDialog } from "@/app/components/repo/CommitDialog";
import { WorkflowNotice } from "@/app/components/repo/WorkflowNotice";
import { useLockedWorkflow } from "@/app/hooks/useTokenScopes";

export function DeleteFileDialog({
  open,
  onOpenChange,
  owner,
  repo,
  branch,
  path,
  sha,
  onDeleted,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  owner: string;
  repo: string;
  branch: string;
  path: string;
  /** The version on show: a newer one isn't deleted unseen. */
  sha: string;
  onDeleted: (branch: string) => void;
}) {
  const locked = useLockedWorkflow([path]);
  return (
    <CommitDialog
      open={open}
      onOpenChange={onOpenChange}
      owner={owner}
      repo={repo}
      branch={branch}
      title="Delete this file?"
      description={
        <>
          Removes <span className="break-all font-mono text-caption">{path}</span> in a new commit.
          It stays in the history.
        </>
      }
      defaultHeadline={`Delete ${path.slice(path.lastIndexOf("/") + 1)}`}
      confirmLabel="Delete file"
      destructive
      changes={() => ({ deletions: [path], expected: { [path]: sha } })}
      blocked={
        locked && (
          <WorkflowNotice owner={owner} repo={repo} branch={branch} path={path} action="delete" />
        )
      }
      onCommitted={(result, here) => here && onDeleted(result.branch)}
    />
  );
}
