import { useNavigate } from "@tanstack/react-router";
import {
  Ban,
  CircleOff,
  Download,
  Ellipsis,
  ExternalLink,
  RotateCcw,
  RotateCw,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/app/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/app/components/ui/dropdown-menu";
import { describeError } from "@/app/lib/github/errors";
import { useActionsAccess } from "../hooks";
import { downloadRunLogs } from "../lib/download";
import { isWatched, type RunState, runMoved } from "../lib/runWatch";
import { isFailure, isTerminal, toUiStatus } from "../lib/statusMap";
import { useRunCommand } from "../mutations";
import type { WorkflowRun } from "../schemas";
import { type AskedCommand, RunCommandDialog } from "./RunCommandDialog";

/** Waiting on someone to let a fork's workflow run at all. */
export const needsApproval = (run: WorkflowRun) =>
  run.conclusion === "action_required" || run.status === "action_required";

/** Commands act on the run's latest attempt, whichever one is on screen. */
export function RunActions({
  owner,
  repo,
  run,
  shown,
}: {
  owner: string;
  repo: string;
  run: WorkflowRun;
  /** The attempt on screen, whose logs can be downloaded. */
  shown: WorkflowRun;
}) {
  const navigate = useNavigate();
  const { canWrite, reason } = useActionsAccess(owner, repo);
  const command = useRunCommand(owner, repo, run.id);
  const [asking, setAsking] = useState<AskedCommand | null>(null);
  /** The run as it was when the last command was sent. */
  const [sent, setSent] = useState<RunState>(run);
  const ui = toUiStatus(run.status, run.conclusion);
  const live = !isTerminal(ui);
  const kind = command.variables?.kind;
  // Accepted, but GitHub still reports the state before it.
  const settling =
    command.isSuccess &&
    kind !== "delete-logs" &&
    kind !== "delete" &&
    !runMoved(sent, run) &&
    isWatched(run.id);
  const busy = command.isPending || settling;
  const failed = isFailure(ui) || ui.kind === "cancelled";

  const now = (kind: "cancel" | "approve", failure: string) => {
    setSent(run);
    command.mutate(
      { kind },
      { onError: (error) => toast.error(failure, { description: describeError(error) }) },
    );
  };

  const confirm = async (kind: AskedCommand, debug: boolean) => {
    setSent(run);
    await command.mutateAsync(
      kind === "rerun" || kind === "rerun-failed"
        ? { kind, debug }
        : { kind: kind as "delete" | "delete-logs" | "force-cancel" },
    );
    if (kind === "delete") {
      toast.success(`Run #${run.run_number} deleted`);
      void navigate({
        to: "/$owner/$repo/actions",
        params: { owner, repo },
        search: { workflow: run.workflow_id },
        replace: true,
      });
    } else if (kind === "delete-logs") toast.success("Logs deleted");
    else if (kind !== "force-cancel")
      void navigate({
        to: "/$owner/$repo/actions/runs/$runId",
        params: { owner, repo, runId: String(run.id) },
        search: { view: "summary" },
      });
  };

  const primary = live
    ? {
        label: settling && kind === "cancel" ? "Cancelling…" : "Cancel run",
        icon: Ban,
        run: () => now("cancel", "Couldn't cancel the run"),
      }
    : needsApproval(run)
      ? {
          label: "Approve and run",
          icon: ShieldCheck,
          run: () => now("approve", "Couldn't approve the run"),
        }
      : failed
        ? {
            label: "Re-run failed jobs",
            icon: RotateCcw,
            run: () => setAsking("rerun-failed"),
          }
        : { label: "Re-run all jobs", icon: RotateCw, run: () => setAsking("rerun") };

  return (
    <div className="flex shrink-0 items-center gap-1">
      <span title={canWrite ? undefined : reason}>
        <Button size="sm" variant="secondary" disabled={!canWrite || busy} onClick={primary.run}>
          <primary.icon data-icon="inline-start" />
          {settling && !live ? "Starting…" : primary.label}
        </Button>
      </span>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button size="icon-sm" variant="ghost" aria-label="More run actions">
            <Ellipsis />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-64">
          {canWrite ? null : (
            <DropdownMenuLabel className="font-normal text-muted-foreground">
              {reason}
            </DropdownMenuLabel>
          )}
          {live ? (
            <DropdownMenuItem
              disabled={!canWrite}
              onSelect={() => setAsking("force-cancel")}
              variant="destructive"
            >
              <CircleOff />
              Force cancel…
            </DropdownMenuItem>
          ) : (
            <>
              <DropdownMenuItem
                disabled={!canWrite || busy || needsApproval(run)}
                onSelect={() => setAsking("rerun")}
              >
                <RotateCw />
                Re-run all jobs…
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled={!canWrite || busy || !failed}
                onSelect={() => setAsking("rerun-failed")}
              >
                <RotateCcw />
                Re-run failed jobs…
              </DropdownMenuItem>
            </>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem
            disabled={shown.status !== "completed"}
            onSelect={() => void downloadRunLogs(owner, repo, shown)}
          >
            <Download />
            Download all logs
          </DropdownMenuItem>
          <DropdownMenuItem asChild>
            <a href={shown.html_url} target="_blank" rel="noreferrer">
              <ExternalLink />
              View on GitHub
            </a>
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            disabled={!canWrite || live}
            variant="destructive"
            onSelect={() => setAsking("delete-logs")}
          >
            <Trash2 />
            Delete all logs…
          </DropdownMenuItem>
          <DropdownMenuItem
            disabled={!canWrite || live}
            variant="destructive"
            onSelect={() => setAsking("delete")}
          >
            <Trash2 />
            Delete run…
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {asking ? (
        <RunCommandDialog
          kind={asking}
          run={run}
          onClose={() => setAsking(null)}
          onConfirm={(debug) => confirm(asking, debug)}
        />
      ) : null}
    </div>
  );
}
