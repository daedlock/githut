import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronRight,
  Circle,
  Clock,
  Copy,
  GitMerge,
  GitPullRequestClosed,
  GitPullRequestDraft,
  type LucideIcon,
  RefreshCcw,
  RotateCcw,
  Trash2,
  Undo2,
  X,
} from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/app/components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/app/components/ui/collapsible";
import { ConfirmDialog } from "@/app/components/ui/confirm-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/app/components/ui/dropdown-menu";
import { Field, FieldLabel } from "@/app/components/ui/field";
import { Input } from "@/app/components/ui/input";
import { useDequeuePr, useEnqueuePr, useRevertPr } from "@/app/features/pulls/actions";
import { CheckGlyph } from "@/app/features/pulls/components/CheckGlyph";
import { CheckRunRow, MissingCheckRow, StatusRow } from "@/app/features/pulls/components/CheckRow";
import { type MergeIntent, PrMergeDialog } from "@/app/features/pulls/components/PrMergeDialog";
import { TipButton } from "@/app/features/pulls/components/TipButton";
import {
  type MergeMethod,
  pullsKeys,
  useDeletePrHeadRef,
  useMergePr,
  useRestorePrHeadRef,
  useSetPrAutoMerge,
  useSetPrDraft,
  useTogglePrState,
  useUpdatePrBranch,
} from "@/app/features/pulls/hooks";
import {
  type CheckBucket,
  checkRunBucket,
  dedupeLatestCheckRuns,
  statusBucket,
  summaryCounts,
  summaryState,
  summaryTitle,
} from "@/app/features/pulls/lib/checkSummary";
import { hasLiveChecks } from "@/app/features/pulls/lib/mergeReadiness";
import type {
  MergeTone,
  Requirement,
  RequirementStatus,
} from "@/app/features/pulls/lib/mergeRequirements";
import type { PullRequest } from "@/app/features/pulls/schemas";
import { useMergeState } from "@/app/features/pulls/useMergeState";
import { cn } from "@/app/lib/cn";
import { useCanMutate } from "@/app/lib/connectivity";
import { evictETagsForRepo } from "@/app/lib/github/client";
import { describeError } from "@/app/lib/github/errors";

type Props = { owner: string; repo: string; pr: PullRequest };
type MergeState = ReturnType<typeof useMergeState>;

/** Where the header's status line scrolls to. */
export const MERGE_BOX_ID = "merge";

export function PrMergeBox({ owner, repo, pr }: Props) {
  const merge = useMergeState(owner, repo, pr);
  const queryClient = useQueryClient();

  // When live CI checks finish, refresh PR detail + mergeStatus so the merge box
  // immediately transitions out of BLOCKED/pending without hanging on stale data.
  const checksLive = hasLiveChecks(merge.checksQuery.data);
  const prevChecksLiveRef = useRef({ sha: pr.head.sha, live: checksLive });
  useEffect(() => {
    const prev = prevChecksLiveRef.current;
    prevChecksLiveRef.current = { sha: pr.head.sha, live: checksLive };
    if (prev.sha === pr.head.sha && prev.live && !checksLive) {
      evictETagsForRepo(owner, repo);
      for (const queryKey of [
        pullsKeys.detail(owner, repo, pr.number),
        pullsKeys.mergeStatus(owner, repo, pr.number),
      ])
        void queryClient.invalidateQueries({ queryKey });
    }
  }, [checksLive, owner, pr.head.sha, pr.number, queryClient, repo]);

  if (merge.state === "merged")
    return <MergedBox owner={owner} repo={repo} pr={pr} merge={merge} />;
  if (merge.state === "closed")
    return <ClosedBox owner={owner} repo={repo} pr={pr} merge={merge} />;
  return <OpenBox owner={owner} repo={repo} pr={pr} merge={merge} />;
}

// ─── Open ──────────────────────────────────────────────────────────────────

const TONE_COLOR: Record<MergeTone, string> = {
  ready: "--color-success",
  blocked: "--color-danger",
  waiting: "--color-warning",
  quiet: "--color-fg-faint",
};

const TONE_ICON: Record<MergeTone, LucideIcon> = {
  ready: Check,
  blocked: X,
  waiting: Clock,
  quiet: GitPullRequestDraft,
};

function OpenBox({ owner, repo, pr, merge }: Props & { merge: MergeState }) {
  const { state, mergeStatus, readiness, requirements, verdict, allowedMethods } = merge;
  const { canMutate, reason } = useCanMutate();
  const doMerge = useMergePr(owner, repo, pr.number);
  const autoMerge = useSetPrAutoMerge(owner, repo, pr.number);
  const updateBranch = useUpdatePrBranch(owner, repo, pr.number);
  const enqueue = useEnqueuePr(owner, repo, pr.number);
  const dequeue = useDequeuePr(owner, repo, pr.number);
  const toggleState = useTogglePrState(owner, repo, pr.number);
  const setDraft = useSetPrDraft(owner, repo, pr.number);
  const [dialog, setDialog] = useState<MergeIntent | null>(null);
  // Which dialog the closing animation still shows.
  const lastIntent = useRef<MergeIntent>("merge");
  if (dialog) lastIntent.current = dialog;

  const isDraft = state === "draft";
  const queue = mergeStatus?.mergeQueueEnabled ?? false;
  const queued = mergeStatus?.mergeQueueEntry ?? null;
  const auto = mergeStatus?.autoMergeRequest ?? null;
  const canAuto =
    !auto &&
    !queued &&
    !isDraft &&
    !merge.hasConflicts &&
    !readiness.canMergeNow &&
    allowedMethods.length > 0 &&
    !!mergeStatus?.viewerCanEnableAutoMerge;
  const canUpdate =
    merge.isBehind && !merge.hasConflicts && (mergeStatus?.viewerCanUpdateBranch ?? false);

  const openDialog = (intent: MergeIntent) => {
    doMerge.reset();
    autoMerge.reset();
    setDialog(intent);
  };

  return (
    <Box tone={TONE_COLOR[verdict.tone]}>
      <div className="flex items-start gap-3 px-4 py-3">
        <Mark color={TONE_COLOR[verdict.tone]} icon={TONE_ICON[verdict.tone]} />
        <div className="min-w-0 flex-1">
          <p className="text-body font-medium text-foreground">{verdict.title}</p>
          {verdict.detail && <p className="text-ui text-muted-foreground">{verdict.detail}</p>}
        </div>
        <TipButton
          icon={RefreshCcw}
          label="Refresh merge status"
          size="icon-sm"
          disabled={merge.refreshing}
          iconClassName={cn(merge.refreshing && "animate-spin motion-reduce:animate-none")}
          onClick={() => void merge.refresh()}
        />
      </div>

      {(requirements.length > 0 || merge.mergeStatusQuery.isError) && (
        <ul className="flex flex-col gap-2 border-t border-border px-4 py-3">
          {merge.mergeStatusQuery.isError && (
            <RequirementRow
              status="warn"
              label="Couldn't load the branch rules"
              detail={`${describeError(merge.mergeStatusQuery.error)} GitHub still checks them when you merge.`}
            />
          )}
          {requirements.map((item) => (
            <RequirementRow key={item.id} {...item} />
          ))}
        </ul>
      )}

      {merge.hasConflicts && <ConflictHelp pr={pr} owner={owner} repo={repo} />}

      <ChecksSection owner={owner} repo={repo} merge={merge} />

      {auto && (
        <Strip
          icon={Clock}
          text={`${METHOD_NAME[auto.mergeMethod]} is set to happen once the requirements are met${
            auto.enabledBy ? `, turned on by ${auto.enabledBy.login}` : ""
          }.`}
        >
          {mergeStatus?.viewerCanDisableAutoMerge && (
            <Button
              size="sm"
              variant="outline"
              disabled={autoMerge.isPending || !canMutate}
              title={reason}
              onClick={() => autoMerge.mutate({ pullRequestId: pr.node_id, enabled: false })}
            >
              Turn off
            </Button>
          )}
        </Strip>
      )}

      <div className="flex flex-wrap items-center gap-2 border-t border-border px-4 py-3">
        {queued ? (
          <Button
            size="sm"
            variant="outline"
            disabled={dequeue.isPending || !canMutate}
            title={reason}
            onClick={() => dequeue.mutate({ pullRequestId: pr.node_id })}
          >
            Remove from queue
          </Button>
        ) : isDraft ? (
          readiness.canWrite && (
            <Button
              size="sm"
              disabled={setDraft.isPending || !canMutate}
              title={reason}
              onClick={() => setDraft.mutate({ draft: false, nodeId: pr.node_id })}
            >
              Ready for review
            </Button>
          )
        ) : (
          <>
            {readiness.canMergeNow && (
              <Button
                size="sm"
                disabled={doMerge.isPending || enqueue.isPending || !canMutate}
                title={reason}
                onClick={() =>
                  queue
                    ? enqueue.mutate({ pullRequestId: pr.node_id, expectedHeadOid: pr.head.sha })
                    : openDialog("merge")
                }
              >
                <GitMerge data-icon="inline-start" />
                {queue ? "Add to merge queue" : "Merge"}
              </Button>
            )}
            {canAuto && (
              <Button
                size="sm"
                disabled={!canMutate}
                title={reason}
                onClick={() => openDialog("auto-merge")}
              >
                <Clock data-icon="inline-start" />
                Merge when ready
              </Button>
            )}
            {readiness.canBypassRequirements && !merge.checksQuery.isPending && (
              <Button
                size="sm"
                variant="outline"
                disabled={doMerge.isPending || !canMutate}
                title={reason}
                onClick={() => openDialog("bypass")}
              >
                <AlertTriangle data-icon="inline-start" />
                {requirements.some((item) => item.blocksMerge) ? "Bypass and merge" : "Try merging"}
              </Button>
            )}
          </>
        )}

        {canUpdate && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                size="sm"
                variant="outline"
                disabled={updateBranch.isPending || !canMutate}
                title={reason}
              >
                {updateBranch.isPending ? "Updating" : "Update branch"}
                <ChevronDown data-icon="inline-end" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              {(["merge", "rebase"] as const).map((method) => (
                <DropdownMenuItem
                  key={method}
                  onSelect={() =>
                    updateBranch.mutate({
                      pullRequestId: pr.node_id,
                      expectedHeadSha: pr.head.sha,
                      method,
                    })
                  }
                >
                  {method === "merge"
                    ? `Merge ${pr.base.ref} into this branch`
                    : `Rebase this branch onto ${pr.base.ref}`}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        )}

        {/* The author can close their own; anyone else needs write access. GitHub has the last word. */}
        <Button
          size="sm"
          variant="ghost"
          className="ml-auto"
          disabled={toggleState.isPending || !canMutate}
          title={reason}
          onClick={() => toggleState.mutate({ state: "closed" })}
        >
          Close
        </Button>
      </div>

      <PrMergeDialog
        open={dialog !== null}
        onOpenChange={(open) => !open && setDialog(null)}
        owner={owner}
        repo={repo}
        pr={pr}
        intent={dialog ?? lastIntent.current}
        allowedMethods={allowedMethods}
        unmet={requirements.filter((item) => item.blocksMerge).map((item) => item.label)}
        isPending={doMerge.isPending || autoMerge.isPending}
        error={doMerge.error ?? autoMerge.error}
        onConfirm={(vars) => {
          // Still clickable while it animates closed, after the merge went through.
          if (!dialog) return;
          const done = { onSuccess: () => setDialog(null) };
          if (dialog === "auto-merge")
            autoMerge.mutate(
              {
                ...vars,
                pullRequestId: pr.node_id,
                enabled: true,
                expectedHeadOid: pr.head.sha,
              },
              done,
            );
          else
            doMerge.mutate(
              {
                ...vars,
                pullRequestId: pr.node_id,
                expectedHeadOid: pr.head.sha,
                bypassRequirements: dialog === "bypass",
              },
              done,
            );
        }}
      />
    </Box>
  );
}

const METHOD_NAME: Record<MergeMethod, string> = {
  merge: "A merge commit",
  squash: "A squash merge",
  rebase: "A rebase merge",
};

const REQUIREMENT_ICON: Record<RequirementStatus, { Icon: LucideIcon; tone: string }> = {
  pass: { Icon: Check, tone: "text-(--color-success)" },
  fail: { Icon: X, tone: "text-(--color-danger)" },
  pending: { Icon: Clock, tone: "text-(--color-warning)" },
  warn: { Icon: AlertTriangle, tone: "text-(--color-warning)" },
};

function RequirementRow({
  status,
  label,
  detail,
}: Pick<Requirement, "status" | "label" | "detail">) {
  const { Icon, tone } = REQUIREMENT_ICON[status];
  return (
    <li className="flex items-start gap-2.5">
      <Icon className={cn("mt-0.5 size-4 shrink-0", tone)} strokeWidth={2.25} aria-hidden />
      <p className="min-w-0 text-ui text-muted-foreground">
        <span className="font-medium text-foreground">{label}</span>
        {detail && <span className="ml-1.5">{detail}</span>}
      </p>
    </li>
  );
}

/** Conflicts can't be fixed here, so hand over the commands that fix them. */
function ConflictHelp({ owner, repo, pr }: Props) {
  const fork = pr.head.repo && pr.head.repo.full_name !== `${owner}/${repo}`;
  const commands = [
    fork ? `gh pr checkout ${pr.number}` : `git fetch origin && git switch ${pr.head.ref}`,
    fork
      ? `git pull --no-rebase https://github.com/${owner}/${repo}.git ${pr.base.ref}`
      : `git merge origin/${pr.base.ref}`,
    "# fix the files Git lists, then",
    "git commit -a",
    "git push",
  ].join("\n");
  return (
    <Collapsible className="border-t border-border">
      <CollapsibleTrigger className="group flex w-full items-center gap-2 px-4 py-2 text-left text-ui text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">
        <ChevronRight className="size-3.5 transition-transform group-data-[state=open]:rotate-90" />
        How to resolve the conflicts
      </CollapsibleTrigger>
      <CollapsibleContent className="relative px-4 pb-3">
        <pre className="overflow-x-auto rounded-md border border-border bg-background p-3 pr-10 font-mono text-code text-foreground">
          {commands}
        </pre>
        <TipButton
          icon={Copy}
          label="Copy commands"
          className="absolute top-2 right-6"
          onClick={() =>
            void navigator.clipboard.writeText(commands).then(
              () => toast.success("Copied"),
              () => toast.error("Couldn't copy to the clipboard"),
            )
          }
        />
      </CollapsibleContent>
    </Collapsible>
  );
}

// ─── Checks ────────────────────────────────────────────────────────────────

const ORDER: CheckBucket[] = ["failing", "cancelled", "pending", "passing", "skipped"];

function ChecksSection({ owner, repo, merge }: { owner: string; repo: string; merge: MergeState }) {
  const { checksQuery, checks } = merge;
  const summary = checks.all;
  const state = summaryState(summary);
  const [openByUser, setOpen] = useState<boolean>();
  if (!checksQuery.data) return null;
  if (!state && checks.missingRequired.length === 0) return null;

  const rows = [
    ...dedupeLatestCheckRuns(checksQuery.data.checkRuns).map((run) => ({
      key: `run-${run.id}`,
      bucket: checkRunBucket(run),
      required: checks.requiredNames.has(run.name),
      row: (required: boolean) => (
        <CheckRunRow owner={owner} repo={repo} run={run} required={required} />
      ),
    })),
    ...checksQuery.data.combined.statuses.map((status) => ({
      key: `status-${status.id}`,
      bucket: statusBucket(status.state),
      required: checks.requiredNames.has(status.context),
      row: (required: boolean) => <StatusRow status={status} required={required} />,
    })),
  ].sort(
    (a, b) =>
      ORDER.indexOf(a.bucket) - ORDER.indexOf(b.bucket) || Number(b.required) - Number(a.required),
  );

  return (
    <Collapsible
      open={openByUser ?? state === "failing"}
      onOpenChange={setOpen}
      className="border-t border-border"
    >
      <CollapsibleTrigger className="group flex w-full items-center gap-2.5 px-4 py-2.5 text-left transition-colors hover:bg-muted">
        {state ? <CheckGlyph bucket={state} /> : <Circle className="size-4" />}
        <span className="text-ui font-medium text-foreground">{summaryTitle(summary)}</span>
        <span className="min-w-0 flex-1 truncate text-caption text-muted-foreground">
          {state && state !== "passing" && state !== "skipped" ? summaryCounts(summary) : ""}
        </span>
        <ChevronRight className="size-3.5 text-muted-foreground transition-transform group-data-[state=open]:rotate-90" />
      </CollapsibleTrigger>
      <CollapsibleContent className="max-h-80 overflow-y-auto border-t border-border">
        {checks.missingRequired.map((name) => (
          <MissingCheckRow key={name} name={name} />
        ))}
        {rows.map(({ key, row, required }) => (
          <div key={key}>{row(required)}</div>
        ))}
      </CollapsibleContent>
    </Collapsible>
  );
}

// ─── Merged and closed ─────────────────────────────────────────────────────

function MergedBox({ owner, repo, pr, merge }: Props & { merge: MergeState }) {
  const { canMutate, reason } = useCanMutate();
  const navigate = useNavigate();
  const revert = useRevertPr(owner, repo, pr.number);
  const [reverting, setReverting] = useState(false);
  const [title, setTitle] = useState(`Revert "${pr.title}"`);

  return (
    <Box tone="--color-pr-merged">
      <div className="flex flex-wrap items-center gap-3 px-4 py-3">
        <Mark color="--color-pr-merged" icon={GitMerge} />
        <div className="min-w-40 flex-1">
          <p className="text-body font-medium text-foreground">
            Merged{pr.merged_by ? ` by ${pr.merged_by.login}` : ""}
          </p>
          <p className="text-ui text-muted-foreground">
            {merge.mergeStatus && !merge.mergeStatus.headRefExists
              ? "The branch was deleted."
              : `The commits are in ${pr.base.ref}.`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <HeadBranchActions owner={owner} repo={repo} pr={pr} merge={merge} />
          {merge.readiness.canWrite && (
            <Button
              size="sm"
              variant="outline"
              disabled={!canMutate}
              title={reason}
              onClick={() => setReverting(true)}
            >
              <Undo2 data-icon="inline-start" />
              Revert
            </Button>
          )}
        </div>
      </div>
      <ConfirmDialog
        open={reverting}
        onOpenChange={setReverting}
        title="Revert this pull request?"
        description={`Opens a new pull request into ${pr.base.ref} that undoes these changes. Nothing changes until you merge it.`}
        confirmLabel="Create revert"
        onConfirm={async () => {
          const created = await revert.mutateAsync({
            pullRequestId: pr.node_id,
            title: title.trim() || `Revert "${pr.title}"`,
            body: `Reverts ${owner}/${repo}#${pr.number}`,
            draft: false,
          });
          void navigate({
            to: "/$owner/$repo/pull/$number",
            params: { owner, repo, number: created },
          });
        }}
      >
        <Field>
          <FieldLabel htmlFor="revert-title">Title</FieldLabel>
          <Input id="revert-title" value={title} onChange={(e) => setTitle(e.target.value)} />
        </Field>
      </ConfirmDialog>
    </Box>
  );
}

function ClosedBox({ owner, repo, pr, merge }: Props & { merge: MergeState }) {
  const { canMutate, reason } = useCanMutate();
  const toggleState = useTogglePrState(owner, repo, pr.number);
  const gone = merge.mergeStatus?.headRefExists === false;
  return (
    <Box tone="--color-danger">
      <div className="flex flex-wrap items-center gap-3 px-4 py-3">
        <Mark color="--color-danger" icon={GitPullRequestClosed} />
        <div className="min-w-40 flex-1">
          <p className="text-body font-medium text-foreground">Closed without merging</p>
          {gone && (
            <p className="text-ui text-muted-foreground">
              The branch was deleted. Restore it to reopen this.
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <HeadBranchActions owner={owner} repo={repo} pr={pr} merge={merge} />
          <Button
            size="sm"
            variant="outline"
            disabled={toggleState.isPending || !canMutate || gone}
            title={reason}
            onClick={() => toggleState.mutate({ state: "open" })}
          >
            Reopen
          </Button>
        </div>
      </div>
    </Box>
  );
}

function HeadBranchActions({ owner, repo, pr, merge }: Props & { merge: MergeState }) {
  const { canMutate, reason } = useCanMutate();
  const remove = useDeletePrHeadRef(owner, repo, pr.number);
  const restore = useRestorePrHeadRef(owner, repo, pr.number);
  const status = merge.mergeStatus;
  if (!status) return null;
  if (!status.headRefExists)
    return (
      <Button
        size="sm"
        variant="outline"
        disabled={restore.isPending || !canMutate}
        title={reason}
        onClick={() => restore.mutate({ pr })}
      >
        <RotateCcw data-icon="inline-start" />
        Restore branch
      </Button>
    );
  if (!status.viewerCanDeleteHeadRef) return null;
  return (
    <Button
      size="sm"
      variant="outline"
      disabled={remove.isPending || !canMutate}
      title={reason}
      onClick={() => remove.mutate({ pr })}
    >
      <Trash2 data-icon="inline-start" />
      Delete branch
    </Button>
  );
}

// ─── Parts ─────────────────────────────────────────────────────────────────

function Box({ tone, children }: { tone: string; children: ReactNode }) {
  return (
    <section
      id={MERGE_BOX_ID}
      aria-label="Merge status"
      className="scroll-mt-16 overflow-hidden rounded-lg border"
      style={{
        borderColor: `color-mix(in oklab, var(${tone}) 40%, var(--color-border))`,
        backgroundColor: `color-mix(in oklab, var(${tone}) 6%, var(--color-bg))`,
      }}
    >
      {children}
    </section>
  );
}

function Mark({ color, icon: Icon }: { color: string; icon: LucideIcon }) {
  return (
    <span
      className="flex size-6 shrink-0 items-center justify-center rounded-full"
      style={{ backgroundColor: `var(${color})` }}
    >
      <Icon className="size-3.5 text-background" strokeWidth={2.5} aria-hidden />
    </span>
  );
}

function Strip({
  icon: Icon,
  text,
  children,
}: {
  icon: LucideIcon;
  text: string;
  children?: ReactNode;
}) {
  return (
    <div className="flex items-center gap-2.5 border-t border-border px-4 py-2.5">
      <Icon className="size-4 shrink-0 text-(--color-warning)" aria-hidden />
      <p className="min-w-0 flex-1 text-ui text-muted-foreground">{text}</p>
      {children}
    </div>
  );
}
