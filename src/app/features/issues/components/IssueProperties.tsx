import { Link } from "@tanstack/react-router";
import { GitBranch, Plus, X } from "lucide-react";
import { type ReactNode, useRef, useState } from "react";
import { Button } from "@/app/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/app/components/ui/dropdown-menu";
import { Skeleton } from "@/app/components/ui/skeleton";
import { IssueProjects } from "@/app/features/issues/components/IssueProjects";
import {
  AssigneesProperty,
  LabelsProperty,
  MilestoneProperty,
  NoValue,
  Property,
  PropertyList,
  TEXT_BUTTON,
  TypeProperty,
} from "@/app/features/issues/components/PropertyList";
import { RelatedIssuePicker } from "@/app/features/issues/components/RelatedIssuePicker";
import { RelatedItemIcon, RelatedItemLink } from "@/app/features/issues/components/RelatedItemLink";
import {
  useSetIssueAssignees,
  useSetIssueLabels,
  useUpdateIssue,
} from "@/app/features/issues/hooks";
import { type IssueMeta, useRelateIssue, useSubscribeIssue } from "@/app/features/issues/meta";
import { type RelatedItem, splitRepository } from "@/app/features/issues/relations";
import type { RepoIssue } from "@/app/features/issues/schemas";
import type { Relation } from "@/app/features/issues/timeline";
import { TipButton } from "@/app/features/pulls/components/TipButton";
import { useCanMutate } from "@/app/lib/connectivity";
import { describeError } from "@/app/lib/github/errors";

const toggled = (id: string, next: boolean) =>
  next ? { add: [id], remove: [] } : { add: [], remove: [id] };

/** Everything about an issue that isn't its conversation. */
export function IssueProperties({
  owner,
  repo,
  issue,
  meta,
  metaError,
  onRetryMeta,
  canEdit,
  subscribedBecause,
}: {
  owner: string;
  repo: string;
  issue: RepoIssue;
  meta: IssueMeta | undefined;
  metaError: unknown;
  onRetryMeta: () => void;
  /** Used until `meta` says what exactly the viewer may change. */
  canEdit: boolean;
  subscribedBecause: string;
}) {
  const { number } = issue;
  const update = useUpdateIssue(owner, repo);
  const setAssignees = useSetIssueAssignees(owner, repo, number);
  const setLabels = useSetIssueLabels(owner, repo, number);
  const where = { owner, repo };

  return (
    <div className="flex flex-col gap-3">
      <PropertyList>
        <AssigneesProperty
          {...where}
          canEdit={meta?.can.assign ?? canEdit}
          assignees={issue.assignees}
          onToggle={(login, next) => setAssignees.mutate(toggled(login, next))}
        />
        <LabelsProperty
          {...where}
          canEdit={meta?.can.label ?? canEdit}
          labels={issue.labels}
          onToggle={(name, next) => setLabels.mutate(toggled(name, next))}
        />
        <TypeProperty
          {...where}
          canEdit={meta?.can.type ?? canEdit}
          type={issue.type}
          onChange={(type) => update.mutate({ issueNumber: number, type })}
        />
        <MilestoneProperty
          {...where}
          canEdit={meta?.can.milestone ?? canEdit}
          milestone={issue.milestone}
          onChange={(milestone) => update.mutate({ issueNumber: number, milestone })}
        />
        <IssueProjects owner={owner} repo={repo} number={number} />
      </PropertyList>

      <div className="border-t border-border" />

      {meta ? (
        <Relations
          owner={owner}
          repo={repo}
          number={number}
          meta={meta}
          canEdit={canEdit}
          subscribedBecause={subscribedBecause}
        />
      ) : metaError ? (
        <div role="alert" className="flex flex-col items-start gap-2 text-ui text-muted-foreground">
          Couldn't load related issues and branches. {describeError(metaError)}
          <Button size="xs" variant="secondary" onClick={onRetryMeta}>
            Try again
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-4 py-1.5" aria-hidden>
          {["w-1/2", "w-2/3", "w-2/5", "w-3/5"].map((width) => (
            <Skeleton key={width} className={`h-3.5 ${width}`} />
          ))}
        </div>
      )}
    </div>
  );
}

function Relations({
  owner,
  repo,
  number,
  meta,
  canEdit,
  subscribedBecause,
}: {
  owner: string;
  repo: string;
  number: number;
  meta: IssueMeta;
  canEdit: boolean;
  subscribedBecause: string;
}) {
  const relate = useRelateIssue(owner, repo, number);
  const subscribe = useSubscribeIssue(owner, repo, number);
  const { canMutate, reason } = useCanMutate();
  const subscribed = meta.subscription === "SUBSCRIBED";

  const relation = (label: string, kind: Relation, items: RelatedItem[], addLabel: string) => (
    <Property
      label={label}
      action={
        canEdit && !(kind === "parent" && items.length) ? (
          <RelatedIssuePicker
            owner={owner}
            repo={repo}
            title={addLabel}
            exclude={[meta.id, ...items.map((i) => i.id)]}
            onPick={(item) => relate.mutate({ relation: kind, item, added: true })}
            trigger={<AddTrigger label={addLabel} />}
          />
        ) : undefined
      }
    >
      <RelatedList
        items={items}
        owner={owner}
        repo={repo}
        onRemove={
          canEdit ? (item) => relate.mutate({ relation: kind, item, added: false }) : undefined
        }
      />
    </Property>
  );

  return (
    <PropertyList>
      {relation("Parent", "parent", meta.parent ? [meta.parent] : [], "Set parent issue")}
      {meta.subIssuesTotal === 0 && (
        <Property
          label="Sub-issues"
          action={
            canEdit && (
              <AddSubIssue owner={owner} repo={repo} number={number} meta={meta}>
                <AddTrigger label="Add sub-issue" />
              </AddSubIssue>
            )
          }
        >
          <NoValue />
        </Property>
      )}
      {relation("Blocked by", "blocked-by", meta.blockedBy, "Add an issue that blocks this")}
      {relation("Blocking", "blocking", meta.blocking, "Add an issue this blocks")}
      <Property label="Development">
        {meta.pulls.length + meta.branches.length === 0 ? (
          <NoValue />
        ) : (
          <span className="flex flex-col gap-1">
            <RelatedList items={meta.pulls} owner={owner} repo={repo} />
            {meta.branches.map((branch) => (
              <span key={branch.id} className="flex min-w-0 items-center gap-1.5">
                <GitBranch className="size-3.5 shrink-0 text-(--color-fg-faint)" aria-hidden />
                <Link
                  to="/$owner/$repo/tree/$"
                  params={{ ...splitRepository(branch.repository), _splat: branch.name }}
                  className="truncate rounded-sm font-mono text-caption underline-offset-2 outline-none hover:underline focus-visible:ring-1 focus-visible:ring-ring"
                >
                  {branch.name}
                </Link>
              </span>
            ))}
          </span>
        )}
      </Property>
      <Property label="Updates">
        <span className="text-muted-foreground">
          {subscribed
            ? meta.watchingRepo
              ? "You're watching this repository"
              : subscribedBecause
            : meta.subscription === "IGNORED"
              ? "Ignored"
              : "Not subscribed"}
        </span>
        {meta.subscription && (
          <>
            <span className="text-(--color-fg-faint)"> · </span>
            <button
              type="button"
              disabled={!canMutate}
              title={reason}
              onClick={() =>
                subscribe.mutate({ state: subscribed ? "UNSUBSCRIBED" : "SUBSCRIBED" })
              }
              className={TEXT_BUTTON}
            >
              {subscribed ? "Unsubscribe" : "Subscribe"}
            </button>
          </>
        )}
      </Property>
    </PropertyList>
  );
}

function AddTrigger({ label, ...props }: { label: string }) {
  const { canMutate } = useCanMutate();
  // Radix passes its trigger props through.
  return (
    <Button
      variant="ghost"
      size="icon-xs"
      aria-label={label}
      title={label}
      disabled={!canMutate}
      className="text-muted-foreground"
      {...props}
    >
      <Plus />
    </Button>
  );
}

function RelatedList({
  items,
  owner,
  repo,
  onRemove,
}: {
  items: RelatedItem[];
  owner: string;
  repo: string;
  onRemove?: (item: RelatedItem) => void;
}) {
  const { canMutate } = useCanMutate();
  if (!items.length) return <NoValue />;
  return (
    <span className="flex flex-col gap-1">
      {items.map((item) => (
        <span key={item.id} className="group/related flex items-start gap-1.5">
          <RelatedItemIcon item={item} className="mt-0.5 size-3.5" />
          <span className="min-w-0 flex-1">
            <RelatedItemLink item={item} owner={owner} repo={repo} className="font-normal" />
          </span>
          {onRemove && (
            <TipButton
              icon={X}
              label={`Remove #${item.number}`}
              disabled={!canMutate}
              onClick={() => onRemove(item)}
              className="-my-0.5 text-muted-foreground opacity-0 group-focus-within/related:opacity-100 group-hover/related:opacity-100 [@media(hover:none)]:opacity-100"
            />
          )}
        </span>
      ))}
    </span>
  );
}

/** Write a new sub-issue, or pick one that exists. */
export function AddSubIssue({
  owner,
  repo,
  number,
  meta,
  children,
}: {
  owner: string;
  repo: string;
  number: number;
  meta: IssueMeta;
  children: ReactNode;
}) {
  const relate = useRelateIssue(owner, repo, number);
  const [picking, setPicking] = useState(false);
  const pickNext = useRef(false);
  return (
    <span className="relative inline-flex">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>{children}</DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          className="min-w-44"
          // The picker opens once the menu is gone: a closing menu would dismiss it.
          onCloseAutoFocus={(e) => {
            if (!pickNext.current) return;
            pickNext.current = false;
            e.preventDefault();
            setPicking(true);
          }}
        >
          <DropdownMenuItem asChild>
            <Link
              to="/$owner/$repo/issues/new"
              params={{ owner, repo }}
              search={{ parent: number }}
            >
              Create a sub-issue
            </Link>
          </DropdownMenuItem>
          <DropdownMenuItem
            onSelect={() => {
              pickNext.current = true;
            }}
          >
            Add an existing issue
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <RelatedIssuePicker
        owner={owner}
        repo={repo}
        title="Add a sub-issue"
        exclude={[meta.id, meta.parent?.id, ...meta.subIssues.map((i) => i.id)]}
        open={picking}
        onOpenChange={setPicking}
        onPick={(item) => relate.mutate({ relation: "sub-issue", item, added: true })}
        // Only a place for the list to open from.
        trigger={<span aria-hidden className="pointer-events-none absolute inset-0" />}
      />
    </span>
  );
}
