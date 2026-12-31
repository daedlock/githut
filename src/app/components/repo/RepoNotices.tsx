import { Link } from "@tanstack/react-router";
import { Archive, GitFork, RefreshCw } from "lucide-react";
import { type ReactNode, useState } from "react";
import { toast } from "sonner";
import { comparePath } from "@/app/components/repo/CommitDialog";
import { Button } from "@/app/components/ui/button";
import { ConfirmDialog } from "@/app/components/ui/confirm-dialog";
import type { Repo } from "@/app/hooks/useRepo";
import { useForkStatus, useSyncFork } from "@/app/hooks/useRepoFork";
import { useCanMutate } from "@/app/lib/connectivity";

export function ArchivedNotice() {
  return (
    <Notice icon={<Archive className="size-4 shrink-0" />}>
      This repository is archived. It can be read but not changed.
    </Notice>
  );
}

/** How a fork stands against its original, and the way to catch up or send changes back. */
export function ForkNotice({ repo, branch }: { repo: Repo; branch: string }) {
  const parent = repo.parent;
  const owner = repo.owner.login;
  const status = useForkStatus(
    owner,
    repo.name,
    branch,
    parent && { owner: parent.owner.login, branch: parent.default_branch },
  );
  const sync = useSyncFork(owner, repo.name);
  const { canMutate, reason } = useCanMutate();
  const [asking, setAsking] = useState(false);
  if (!parent || !status.data) return null;

  const { ahead, behind } = status.data;
  // GitHub syncs a branch with its own counterpart, and only this one is
  // compared with the branch it would come from.
  const canSync =
    repo.permissions?.push && !repo.archived && behind > 0 && branch === repo.default_branch;
  const count = (n: number) => `${n.toLocaleString()} ${n === 1 ? "commit" : "commits"}`;
  const standing =
    ahead && behind
      ? `${count(ahead)} ahead of and ${count(behind)} behind`
      : ahead
        ? `${count(ahead)} ahead of`
        : behind
          ? `${count(behind)} behind`
          : "up to date with";

  return (
    <Notice icon={<GitFork className="size-4 shrink-0" />}>
      <span className="min-w-0 flex-1 basis-64">
        This branch is {standing}{" "}
        <Link
          to="/$owner/$repo/code"
          params={{ owner: parent.owner.login, repo: parent.name }}
          className="break-all text-foreground underline-offset-2 hover:underline"
        >
          {parent.full_name}
        </Link>
        .
      </span>
      {canSync && (
        <Button
          size="xs"
          variant="secondary"
          disabled={!canMutate}
          title={reason}
          onClick={() => setAsking(true)}
        >
          <RefreshCw data-icon="inline-start" />
          Sync fork
        </Button>
      )}
      {ahead > 0 && (
        <Button asChild size="xs" variant="secondary">
          <Link
            to={
              comparePath(
                owner,
                repo.name,
                branch,
                parent.default_branch,
                parent.full_name,
              ) as string
            }
          >
            Open a pull request
          </Link>
        </Button>
      )}
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title="Sync this fork?"
        description={
          <>
            Brings {count(behind)} from {parent.full_name} into{" "}
            <span className="font-mono text-caption">{branch}</span>.
            {ahead > 0 && " Your own commits stay, joined by a merge commit."}
          </>
        }
        confirmLabel="Sync fork"
        onConfirm={async () => {
          const result = await sync.mutateAsync(branch);
          toast.success(result === "none" ? "Already up to date" : `${branch} is up to date`);
        }}
      />
    </Notice>
  );
}

function Notice({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-md border border-border bg-muted px-3 py-2 text-ui text-muted-foreground">
      {icon}
      {children}
    </div>
  );
}
