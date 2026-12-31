import { type ReactNode, useId, useState } from "react";
import { Checkbox } from "@/app/components/ui/checkbox";
import { ConfirmDialog } from "@/app/components/ui/confirm-dialog";
import { Label } from "@/app/components/ui/label";
import type { RunCommand } from "../mutations";
import type { WorkflowRun } from "../schemas";

/** The commands that ask first. */
export type AskedCommand = Exclude<RunCommand["kind"], "cancel" | "approve">;

type Texts = { title: string; description: ReactNode; confirm: string; destructive?: boolean };

function texts(kind: AskedCommand, run: WorkflowRun, jobName?: string): Texts {
  switch (kind) {
    case "rerun":
      return {
        title: "Re-run all jobs?",
        description: `This starts attempt ${run.run_attempt + 1} of the run on the same commit.`,
        confirm: "Re-run all jobs",
      };
    case "rerun-failed":
      return {
        title: "Re-run failed jobs?",
        description: `This starts attempt ${run.run_attempt + 1} with the failed jobs and the jobs that depend on them. The others keep their results.`,
        confirm: "Re-run failed jobs",
      };
    case "rerun-job":
      return {
        title: "Re-run this job?",
        description: `This starts attempt ${run.run_attempt + 1} with ${jobName ?? "this job"} and the jobs that depend on it.`,
        confirm: "Re-run job",
      };
    case "force-cancel":
      return {
        title: "Force cancel this run?",
        description:
          "This stops the run at once, even where a step asks to always run, so clean-up steps may be skipped. Use it when an ordinary cancel doesn't work.",
        confirm: "Force cancel",
        destructive: true,
      };
    case "delete-logs":
      return {
        title: "Delete all logs of this run?",
        description:
          "This removes the logs of every attempt from GitHub for everyone. It can't be undone. The run and its results stay.",
        confirm: "Delete logs",
        destructive: true,
      };
    case "delete":
      return {
        title: `Delete run #${run.run_number}?`,
        description:
          "This removes the run, its logs and its artifacts from GitHub for everyone. It can't be undone.",
        confirm: "Delete run",
        destructive: true,
      };
  }
}

export function RunCommandDialog({
  kind,
  run,
  jobName,
  onClose,
  onConfirm,
}: {
  kind: AskedCommand;
  run: WorkflowRun;
  jobName?: string;
  onClose: () => void;
  onConfirm: (debug: boolean) => Promise<unknown>;
}) {
  const [debug, setDebug] = useState(false);
  const id = useId();
  const text = texts(kind, run, jobName);
  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={text.title}
      description={text.description}
      confirmLabel={text.confirm}
      destructive={text.destructive}
      onConfirm={() => onConfirm(debug)}
    >
      {kind.startsWith("rerun") ? (
        <div className="flex items-center gap-2">
          <Checkbox id={id} checked={debug} onCheckedChange={(on) => setDebug(on === true)} />
          <Label htmlFor={id} className="text-ui">
            Enable debug logging
          </Label>
        </div>
      ) : null}
    </ConfirmDialog>
  );
}
