import { Link } from "@tanstack/react-router";
import {
  CircleSlash,
  Database,
  Ellipsis,
  ExternalLink,
  FileCode2,
  Image,
  Play,
  Power,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { copyText } from "@/app/components/repo/downloads";
import { Button } from "@/app/components/ui/button";
import { ConfirmDialog } from "@/app/components/ui/confirm-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/app/components/ui/dropdown-menu";
import { formatDuration } from "@/app/components/ui/Timeline";
import { useRepo } from "@/app/hooks/useRepo";
import { describeError } from "@/app/lib/github/errors";
import { useActionsAccess, useWorkflowDispatchSchema } from "../hooks";
import { disabledReason, runStats } from "../lib/runFilters";
import { useSetWorkflowEnabled } from "../mutations";
import type { Workflow, WorkflowRun } from "../schemas";
import { DispatchDialog } from "./DispatchDialog";
import { Panel } from "./Notice";
import { useSettingsLinks } from "./WorkflowSidebar";

/** The heading of the runs list: which workflow it is and what can be done with it. */
export function WorkflowHeader({
  owner,
  repo,
  workflow,
  title,
  count,
  runs,
  branch,
}: {
  owner: string;
  repo: string;
  workflow: Workflow | undefined;
  title: string;
  count: string | null;
  runs: WorkflowRun[];
  branch: string | undefined;
}) {
  const defaultBranch = useRepo(owner, repo).data?.default_branch;
  const { canWrite, reason } = useActionsAccess(owner, repo);
  const setEnabled = useSetWorkflowEnabled(owner, repo);
  const links = useSettingsLinks(owner, repo);
  const [dispatching, setDispatching] = useState(false);
  const [disabling, setDisabling] = useState(false);
  // GitHub makes up workflows like Dependabot's, which have no file.
  const path = workflow?.path.startsWith(".github/") ? workflow.path : undefined;
  const { schema } = useWorkflowDispatchSchema(owner, repo, path, undefined, !!path);
  const off = workflow ? disabledReason(workflow.state) : null;
  const stats = workflow ? runStats(runs) : null;

  const enable = () =>
    workflow &&
    setEnabled.mutate(
      { id: workflow.id, enabled: true },
      {
        onSuccess: () => toast.success(`${workflow.name} enabled`),
        onError: (error) =>
          toast.error(`Couldn't enable ${workflow.name}`, { description: describeError(error) }),
      },
    );
  const canRun = !!workflow && !!path && !off && !!defaultBranch;

  return (
    <div className="flex flex-col gap-3">
      <header className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 className="text-heading font-[475] tracking-tight wrap-anywhere">
            {title}{" "}
            {count ? (
              <span className="text-body font-normal text-muted-foreground tabular-nums">
                {count}
              </span>
            ) : null}
          </h1>
          {schema?.schedules.length ? (
            <p className="text-ui text-muted-foreground">
              Scheduled at{" "}
              {schema.schedules.map((cron, i) => (
                <span key={cron}>
                  {i ? ", " : ""}
                  <span className="font-mono">{cron}</span>
                </span>
              ))}{" "}
              UTC
            </p>
          ) : null}
          {stats ? (
            <p className="text-ui text-muted-foreground tabular-nums">
              {Math.round(stats.passRate * 100)}% of the last {stats.count} finished runs passed
              {stats.medianMs === null ? "" : `, typically in ${formatDuration(stats.medianMs)}`}
            </p>
          ) : null}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {canRun && schema?.dispatchable ? (
            <span title={reason}>
              <Button size="sm" disabled={!canWrite} onClick={() => setDispatching(true)}>
                <Play data-icon="inline-start" />
                Run workflow
              </Button>
            </span>
          ) : null}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label="More actions"
                // On wide panes the sidebar has everything that isn't about one workflow.
                className={workflow ? undefined : "@3xl/pane:hidden"}
              >
                <Ellipsis />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-64">
              {workflow ? (
                <>
                  {path ? (
                    <DropdownMenuItem asChild>
                      <Link
                        to="/$owner/$repo/code"
                        params={{ owner, repo }}
                        search={{ path, view: "blob" }}
                      >
                        <FileCode2 />
                        View workflow file
                      </Link>
                    </DropdownMenuItem>
                  ) : null}
                  {canRun && canWrite && schema && !schema.dispatchable ? (
                    <DropdownMenuItem onSelect={() => setDispatching(true)}>
                      <Play />
                      Run on another branch or tag
                    </DropdownMenuItem>
                  ) : null}
                  {path ? (
                    <DropdownMenuItem
                      onSelect={() =>
                        void copyText(
                          `[![${workflow.name}](${workflow.badge_url})](https://github.com/${owner}/${repo}/actions/workflows/${path.split("/").at(-1)})`,
                          "Badge Markdown",
                        )
                      }
                    >
                      <Image />
                      Copy status badge
                    </DropdownMenuItem>
                  ) : null}
                  <DropdownMenuItem asChild>
                    <a
                      href={`https://github.com/${owner}/${repo}/actions/workflows/${workflow.path.split("/").at(-1)}`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      <ExternalLink />
                      Open on GitHub
                    </a>
                  </DropdownMenuItem>
                  {workflow.state === "deleted" ? null : (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        disabled={!canWrite}
                        onSelect={() => (off ? enable() : setDisabling(true))}
                      >
                        {off ? <Power /> : <CircleSlash />}
                        {off ? "Enable workflow" : "Disable workflow"}
                      </DropdownMenuItem>
                      {reason ? (
                        <DropdownMenuLabel className="font-normal text-muted-foreground">
                          {reason}
                        </DropdownMenuLabel>
                      ) : null}
                    </>
                  )}
                </>
              ) : null}
              <div className="@3xl/pane:hidden">
                {workflow ? <DropdownMenuSeparator /> : null}
                <DropdownMenuItem asChild>
                  <Link
                    to="/$owner/$repo/actions"
                    params={{ owner, repo }}
                    search={{ view: "caches" }}
                  >
                    <Database />
                    Caches
                  </Link>
                </DropdownMenuItem>
                {links.map((link) => (
                  <DropdownMenuItem key={link.label} asChild>
                    <a href={link.href} target="_blank" rel="noreferrer">
                      <ExternalLink />
                      {link.label} on GitHub
                    </a>
                  </DropdownMenuItem>
                ))}
              </div>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>
      {workflow && off ? (
        <Panel
          tone="warning"
          label="Workflow disabled"
          className="flex flex-wrap items-center justify-between gap-3 text-ui"
        >
          <p className="min-w-0 flex-1 basis-64">{off}</p>
          {canWrite && workflow.state !== "deleted" ? (
            <Button
              size="sm"
              variant="secondary"
              disabled={setEnabled.isPending}
              onClick={() => enable()}
            >
              Enable
            </Button>
          ) : null}
        </Panel>
      ) : null}
      {path && schema?.error ? (
        <Panel tone="danger" label="Workflow file problem" className="text-ui wrap-anywhere">
          The workflow file can't be read, so GitHub won't run it: {schema.error}
        </Panel>
      ) : null}
      {dispatching && workflow && defaultBranch ? (
        <DispatchDialog
          owner={owner}
          repo={repo}
          workflow={workflow}
          defaultBranch={defaultBranch}
          initialRef={branch}
          onClose={() => setDispatching(false)}
        />
      ) : null}
      {disabling && workflow ? (
        <ConfirmDialog
          open
          onOpenChange={setDisabling}
          title={`Disable ${workflow.name}?`}
          description="Nothing will start it, including pushes and schedules, until someone enables it again. Runs that already started keep going."
          confirmLabel="Disable workflow"
          onConfirm={async () => {
            await setEnabled.mutateAsync({ id: workflow.id, enabled: false });
            toast.success(`${workflow.name} disabled`);
          }}
        />
      ) : null}
    </div>
  );
}
