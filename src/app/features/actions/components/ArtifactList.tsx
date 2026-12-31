import { Archive, Download, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/app/components/ui/button";
import { ConfirmDialog } from "@/app/components/ui/confirm-dialog";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/app/components/ui/tooltip";
import { cn } from "@/app/lib/cn";
import { formatFullDate, formatRelativeTime } from "@/app/lib/time";
import { useActionsAccess } from "../hooks";
import { downloadArtifact } from "../lib/download";
import { formatBytes, formatUntil } from "../lib/format";
import { useDeleteArtifact } from "../mutations";
import type { Artifact, WorkflowRun } from "../schemas";

export function ArtifactList({
  owner,
  repo,
  run,
  artifacts,
}: {
  owner: string;
  repo: string;
  run: WorkflowRun;
  artifacts: Artifact[];
}) {
  const { canWrite } = useActionsAccess(owner, repo);
  const remove = useDeleteArtifact(owner, repo, run.id);
  const [deleting, setDeleting] = useState<Artifact | null>(null);
  return (
    <>
      <ul className="flex flex-col gap-1">
        {artifacts.map((artifact) => (
          <ArtifactRow
            key={artifact.id}
            owner={owner}
            repo={repo}
            run={run}
            artifact={artifact}
            onDelete={canWrite ? () => setDeleting(artifact) : undefined}
          />
        ))}
      </ul>
      {deleting ? (
        <ConfirmDialog
          open
          onOpenChange={(open) => {
            if (!open) setDeleting(null);
          }}
          title={`Delete ${deleting.name}?`}
          description="This removes the artifact from GitHub for everyone. It can't be undone."
          confirmLabel="Delete artifact"
          destructive
          onConfirm={async () => {
            await remove.mutateAsync(deleting.id);
            toast.success(`${deleting.name} deleted`);
          }}
        />
      ) : null}
    </>
  );
}

function ArtifactRow({
  owner,
  repo,
  run,
  artifact,
  onDelete,
}: {
  owner: string;
  repo: string;
  run: WorkflowRun;
  artifact: Artifact;
  onDelete?: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const until = artifact.expires_at ? formatUntil(artifact.expires_at) : null;
  const expired = artifact.expired || (!!artifact.expires_at && !until);
  return (
    <li className="flex items-start gap-3 rounded-lg px-4 py-2.5 hover:bg-muted">
      <Archive className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <p className={cn("text-ui wrap-anywhere", expired && "text-muted-foreground")}>
          {artifact.name}
        </p>
        <p className="flex flex-wrap gap-x-3 text-caption text-muted-foreground">
          <span className="tabular-nums">{formatBytes(artifact.size_in_bytes)}</span>
          {artifact.created_at ? (
            <span title={formatFullDate(artifact.created_at)}>
              {formatRelativeTime(artifact.created_at)}
            </span>
          ) : null}
          {expired ? (
            <span>Expired, so it can't be downloaded</span>
          ) : until && artifact.expires_at ? (
            <span title={formatFullDate(artifact.expires_at)}>Expires {until}</span>
          ) : null}
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        {expired ? null : (
          <Button
            variant="outline"
            size="sm"
            disabled={busy}
            aria-label={`Download ${artifact.name}`}
            onClick={async () => {
              setBusy(true);
              await downloadArtifact(owner, repo, artifact, run.html_url);
              setBusy(false);
            }}
          >
            <Download data-icon="inline-start" />
            {busy ? "Downloading…" : "Download"}
          </Button>
        )}
        {onDelete && !artifact.expired ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`Delete ${artifact.name}`}
                onClick={onDelete}
              >
                <Trash2 />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Delete artifact</TooltipContent>
          </Tooltip>
        ) : null}
      </div>
    </li>
  );
}
