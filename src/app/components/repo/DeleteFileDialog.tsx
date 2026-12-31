import { CommitDialog } from "@/app/components/repo/CommitDialog";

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
      onCommitted={(result) => onDeleted(result.branch)}
    />
  );
}
