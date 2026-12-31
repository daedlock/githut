/**
 * An item, two ways (docs/design/projects.md §6). Opening it (click, ↵) gives
 * it its own page: a centred reading column with its properties beside it, the
 * project as the way back. Space peeks instead: one column next to the list,
 * which keeps focus on the row. j/k walk items in both.
 */
import { Link } from "@tanstack/react-router";
import {
  Archive,
  ArchiveRestore,
  ArrowDownToLine,
  ArrowUpToLine,
  Ban,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CircleDot,
  ExternalLink,
  FileText,
  Hash,
  Link2,
  ListTree,
  Lock,
  Maximize2,
  MoreHorizontal,
  Plus,
  Text,
  Trash2,
  X,
} from "lucide-react";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { EmptyState } from "@/app/components/PageState";
import { copyText } from "@/app/components/repo/downloads";
import { RepoMark } from "@/app/components/shell/RepoMark";
import { Avatar } from "@/app/components/ui/avatar";
import { Button } from "@/app/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/app/components/ui/dropdown-menu";
import { Kbd } from "@/app/components/ui/kbd";
import { Skeleton, SkeletonGroup } from "@/app/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/app/components/ui/tooltip";
import { IssueStateIcon } from "@/app/features/issues/components/IssueStateIcon";
import { PrStateIcon } from "@/app/features/pulls/components/PrStatePill";
import { type PickerItem, SidebarPicker } from "@/app/features/pulls/components/SidebarPicker";
import { TipButton } from "@/app/features/pulls/components/TipButton";
import { cn } from "@/app/lib/cn";
import { DURATION } from "@/app/lib/motion";
import { explain } from "../data/errors";
import type { ContentPatch } from "../data/mutations";
import { useItemDetail, useViewerRepos } from "../data/queries";
import type {
  Field,
  FieldValue,
  Item,
  ItemContent,
  ItemDetail,
  Label,
  Person,
  ProjectMeta,
} from "../data/types";
import type { ProjectSchema } from "../model/schema";
import type { MilestoneChoice } from "./ContentPicker";
import { valueText } from "./fields";
import { itemIdentifier } from "./glyphs";
import { IssueActivity } from "./IssueActivity";
import { AddButton, FieldText, ItemProperties } from "./ItemProperties";
import { Dependencies, IssuePicker, ParentLink, PullRequests, SubIssues } from "./ItemRelations";
import { Description, EditableTitle, useDescriptionEditor } from "./ItemText";

/**
 * Edits resolve to false when they failed. The failure has been reported by
 * then, and an editor keeps what was typed.
 */
export interface ItemPanelActions {
  setField: (items: Item[], field: Field, value: FieldValue | null) => Promise<boolean>;
  updateContent: (content: ItemContent, patch: ContentPatch) => Promise<boolean>;
  editAssignees: (content: ItemContent, add: Person[], remove: Person[]) => Promise<boolean>;
  editLabels: (content: ItemContent, add: Label[], remove: Label[]) => Promise<boolean>;
  setMilestone: (content: ItemContent, next: MilestoneChoice | null) => Promise<boolean>;
  convertDraft: (item: Item, repositoryId: string) => Promise<boolean>;
  archive: (item: Item) => void;
  remove: (item: Item) => void;
  /** Absent while the view is sorted: position means nothing there. */
  move?: (item: Item, where: "top" | "bottom") => void;
  /** Archived items only. */
  restore?: (item: Item) => void;
  addSubIssue: (parent: ItemContent, child: { id: string } | { title: string }) => Promise<boolean>;
  removeSubIssue: (
    parent: ItemContent,
    child: { id: string; state: "OPEN" | "CLOSED" },
  ) => Promise<boolean>;
  addBlockedBy: (issue: ItemContent, blockerId: string) => Promise<boolean>;
  removeBlockedBy: (issue: ItemContent, blockerId: string) => Promise<boolean>;
  copyLink: (item: Item) => void;
  openFullPage: (item: Item) => void;
}

const NO_MEMBERSHIPS: ItemDetail["memberships"] = [];

export function ItemPanel({
  item,
  meta,
  schema,
  position,
  mode,
  wide = false,
  canEdit,
  actions,
  onPrev,
  onNext,
  onClose,
  titleRef,
}: {
  item: Item;
  meta: ProjectMeta;
  schema: ProjectSchema;
  position: { index: number; total: number } | null;
  /** page: the item's own page (full pane). peek: a preview beside the list. */
  mode: "page" | "peek";
  /** Page mode with room for a properties sidebar. */
  wide?: boolean;
  canEdit: boolean;
  actions: ItemPanelActions;
  onPrev: () => void;
  onNext: () => void;
  onClose: () => void;
  titleRef: React.RefObject<HTMLHeadingElement | null>;
}) {
  const c = item.content;
  const page = mode === "page";
  const restricted = c.type === "Redacted";
  const detail = useItemDetail(restricted ? null : c.id);
  const id = itemIdentifier(c, meta.owner.login);
  const body = useRef<HTMLDivElement>(null);
  // j/k swaps instantly and resets scroll (§11).
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset per item.
  useEffect(() => {
    body.current?.scrollTo({ top: 0 });
  }, [item.id]);

  const controls = (
    <div className="ml-auto flex shrink-0 items-center gap-0.5">
      {position && (
        <>
          <span className="mr-1 text-caption tabular-nums text-(--color-fg-faint) @max-[420px]/panel:hidden">
            {position.index + 1} of {position.total}
          </span>
          <PanelNav label="Previous item" kbd="K" onClick={onPrev} disabled={position.index <= 0}>
            <ChevronUp />
          </PanelNav>
          <PanelNav
            label="Next item"
            kbd="J"
            onClick={onNext}
            disabled={position.index >= position.total - 1}
          >
            <ChevronDown />
          </PanelNav>
        </>
      )}
      {!page && (
        <PanelNav label="Open as a page" kbd="↵" onClick={() => actions.openFullPage(item)}>
          <Maximize2 />
        </PanelNav>
      )}
      <ItemMenu item={item} id={id} canEdit={canEdit} actions={actions} />
      <PanelNav label={page ? "Back to the view" : "Close"} kbd="Esc" onClick={onClose}>
        <X />
      </PanelNav>
    </div>
  );
  const properties = (
    <ItemProperties
      key={`properties-${item.id}`}
      item={item}
      meta={meta}
      schema={schema}
      memberships={detail.data?.memberships ?? NO_MEMBERSHIPS}
      canEdit={canEdit}
      actions={actions}
    />
  );
  const title = !restricted && (
    <div className="flex flex-col gap-1.5">
      {detail.data?.parent && (
        <ParentLink parent={detail.data.parent} home={c.repository?.nameWithOwner} />
      )}
      <EditableTitle
        key={item.id}
        titleRef={titleRef}
        title={c.title}
        compact={!page}
        editable={canEdit && c.viewerCanUpdate}
        onSave={(next) => actions.updateContent(c, { title: next })}
      />
    </div>
  );
  const main = restricted ? (
    <EmptyState
      icon={Lock}
      title="You can't see this item"
      description="It's in a repository your account has no access to."
    />
  ) : (
    <ItemBody
      key={`body-${item.id}`}
      item={item}
      meta={meta}
      detail={detail}
      editable={canEdit && c.viewerCanUpdate}
      actions={actions}
    />
  );

  const header = (
    <div className="flex h-10 shrink-0 items-center gap-2">
      <ItemIdentity content={c} id={id} />
      {!(page && wide) && controls}
    </div>
  );

  return (
    <section
      aria-label={`${id ? `${id} ` : ""}${c.title}`}
      className="@container/panel flex h-full min-h-0 flex-col bg-background"
      data-item-panel
    >
      {page ? (
        <div className="flex min-h-0 flex-1">
          <div ref={body} className="min-w-0 flex-1 overflow-y-auto">
            <div
              className={cn(
                "mx-auto flex w-full max-w-[820px] min-w-0 flex-col pb-20",
                wide ? "px-12 pt-6" : "px-4 pt-1 @[640px]/page:px-8",
              )}
            >
              {header}
              <div className="flex min-w-0 flex-col gap-6">
                {title}
                {!wide && (
                  <NarrowProperties item={item} schema={schema}>
                    {properties}
                  </NarrowProperties>
                )}
                {main}
              </div>
            </div>
          </div>
          {wide && (
            <aside
              aria-label="Properties"
              className="flex w-[320px] shrink-0 flex-col border-l border-(--color-island-edge)"
            >
              <div className="flex h-10 shrink-0 items-center pr-2 pl-4">{controls}</div>
              <div className="min-h-0 flex-1 overflow-y-auto px-5 pt-1 pb-10">{properties}</div>
            </aside>
          )}
        </div>
      ) : (
        <>
          <div className="pr-2 pl-5">{header}</div>
          <div ref={body} className="min-h-0 flex-1 overflow-y-auto">
            <div className="flex min-w-0 flex-col gap-5 px-5 pt-1 pb-12">
              {title}
              {properties}
              {main}
            </div>
          </div>
        </>
      )}
    </section>
  );
}

/** Where the item lives and the state it's in; opens its own page. */
function ItemIdentity({ content: c, id }: { content: ItemContent; id: string }) {
  if (c.type === "DraftIssue" || c.type === "Redacted")
    return (
      <span className="flex min-w-0 items-center gap-1.5 text-caption text-muted-foreground">
        {c.type === "DraftIssue" ? (
          <FileText aria-hidden className="size-3.5 text-(--color-fg-faint)" />
        ) : (
          <Lock aria-hidden className="size-3.5 text-(--color-fg-faint)" />
        )}
        {c.type === "DraftIssue" ? "Draft" : "Restricted item"}
      </span>
    );
  if (!c.repository || c.number == null) return null;
  const { owner, name } = c.repository;
  const [repo, number] = id.split("#");
  const className =
    "group/id flex min-w-0 items-center gap-1.5 rounded-sm text-caption text-muted-foreground outline-none transition-colors duration-120 hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring";
  const children = (
    <>
      <RepoMark repo={c.repository.nameWithOwner} size="sm" />
      <span className="flex min-w-0 font-mono underline-offset-2 group-hover/id:underline">
        <span className="truncate">{repo}</span>
        <span className="shrink-0">#{number}</span>
      </span>
      {c.type === "PullRequest" ? (
        <PrStateIcon
          size={4}
          state={
            c.state === "MERGED"
              ? "merged"
              : c.state === "CLOSED"
                ? "closed"
                : c.isDraftPr
                  ? "draft"
                  : "open"
          }
        />
      ) : (
        <IssueStateIcon
          state={c.state === "OPEN" ? "open" : "closed"}
          reason={c.stateReason}
          className="shrink-0"
        />
      )}
    </>
  );
  return c.type === "PullRequest" ? (
    <Link
      to="/$owner/$repo/pull/$number"
      params={{ owner, repo: name, number: c.number }}
      className={className}
    >
      {children}
    </Link>
  ) : (
    <Link
      to="/$owner/$repo/issues/$number"
      params={{ owner, repo: name, number: String(c.number) } as never}
      className={className}
    >
      {children}
    </Link>
  );
}

function ItemMenu({
  item,
  id,
  canEdit,
  actions,
}: {
  item: Item;
  id: string;
  canEdit: boolean;
  actions: ItemPanelActions;
}) {
  const c = item.content;
  const changesState = canEdit && c.type === "Issue" && c.viewerCanUpdate;
  return (
    <DropdownMenu>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon-sm" aria-label="Item actions">
              <MoreHorizontal />
            </Button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent>Item actions</TooltipContent>
      </Tooltip>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuItem onSelect={() => actions.copyLink(item)}>
          <Link2 />
          Copy link
        </DropdownMenuItem>
        {c.number != null && (
          <DropdownMenuItem onSelect={() => void copyText(id, "ID")}>
            <Hash />
            Copy ID
          </DropdownMenuItem>
        )}
        {c.url && (
          <DropdownMenuItem asChild>
            <a href={c.url} target="_blank" rel="noreferrer">
              <ExternalLink />
              Open on GitHub
            </a>
          </DropdownMenuItem>
        )}
        {changesState && (
          <>
            <DropdownMenuSeparator />
            {c.state === "OPEN" ? (
              <>
                <DropdownMenuItem
                  onSelect={() =>
                    void actions.updateContent(c, { state: "closed", stateReason: "completed" })
                  }
                >
                  <CheckCircle2 />
                  Close as completed
                </DropdownMenuItem>
                <DropdownMenuItem
                  onSelect={() =>
                    void actions.updateContent(c, { state: "closed", stateReason: "not_planned" })
                  }
                >
                  <Ban />
                  Close as not planned
                </DropdownMenuItem>
              </>
            ) : (
              <DropdownMenuItem
                onSelect={() =>
                  void actions.updateContent(c, { state: "open", stateReason: "reopened" })
                }
              >
                <CircleDot />
                Reopen issue
              </DropdownMenuItem>
            )}
          </>
        )}
        {canEdit && (
          <>
            <DropdownMenuSeparator />
            {actions.move && (
              <>
                <DropdownMenuItem onSelect={() => actions.move?.(item, "top")}>
                  <ArrowUpToLine />
                  Move to top
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => actions.move?.(item, "bottom")}>
                  <ArrowDownToLine />
                  Move to bottom
                </DropdownMenuItem>
              </>
            )}
            {actions.restore ? (
              <DropdownMenuItem onSelect={() => actions.restore?.(item)}>
                <ArchiveRestore />
                Restore
              </DropdownMenuItem>
            ) : (
              <DropdownMenuItem onSelect={() => actions.archive(item)}>
                <Archive />
                Archive
              </DropdownMenuItem>
            )}
            <DropdownMenuItem variant="destructive" onSelect={() => actions.remove(item)}>
              <Trash2 />
              {c.type === "DraftIssue" ? "Delete draft" : "Remove from project"}
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Everything under the title. Keyed by item, so editors never carry over. */
function ItemBody({
  item,
  meta,
  detail,
  editable,
  actions,
}: {
  item: Item;
  meta: ProjectMeta;
  detail: ReturnType<typeof useItemDetail>;
  editable: boolean;
  actions: ItemPanelActions;
}) {
  const c = item.content;
  const data = detail.data;
  const editor = useDescriptionEditor(c, data?.body);
  const issue = c.type === "Issue";
  const taken = useMemo(
    () =>
      new Set(
        [c.id, data?.parent?.id, ...(data?.subIssues ?? []), ...(data?.blockedBy ?? [])].flatMap(
          (x) => (typeof x === "string" ? x : (x?.id ?? [])),
        ),
      ),
    [c.id, data],
  );

  if (detail.isError && !data)
    return (
      <div role="alert" className="flex items-center gap-3 text-ui text-muted-foreground">
        <p className="min-w-0 flex-1">Couldn't load the description. {explain(detail.error)}</p>
        <Button variant="secondary" size="sm" onClick={() => void detail.refetch()}>
          Try again
        </Button>
      </div>
    );

  const subIssuePicker = (trigger: ReactNode) => (
    <IssuePicker
      scopeRepo={c.repository?.nameWithOwner}
      allowCreate
      label="Add sub-issue"
      exclude={taken}
      onPick={(pick) => void actions.addSubIssue(c, pick)}
      trigger={trigger}
    />
  );
  const blockerPicker = (trigger: ReactNode) => (
    <IssuePicker
      scopeRepo={c.repository?.nameWithOwner}
      label="Add blocker"
      exclude={taken}
      onPick={(pick) => "id" in pick && void actions.addBlockedBy(c, pick.id)}
      trigger={trigger}
    />
  );
  const empty = editable && data && (
    <section aria-label="Add to this item" className="-mx-2 flex flex-wrap gap-0.5">
      {!data.body.trim() && !editor.editing && (
        <AddButton icon={Text} onClick={editor.start}>
          Add description
        </AddButton>
      )}
      {issue &&
        !data.subIssues.length &&
        subIssuePicker(<AddButton icon={ListTree}>Add sub-issue</AddButton>)}
      {issue &&
        !data.blockedBy.length &&
        blockerPicker(<AddButton icon={Ban}>Add blocker</AddButton>)}
      {c.type === "DraftIssue" && (
        <ConvertDraft meta={meta} onConvert={(repoId) => void actions.convertDraft(item, repoId)} />
      )}
    </section>
  );

  return (
    <>
      <Description
        content={c}
        body={data?.body}
        loading={!data}
        editable={editable}
        editor={editor}
        onSave={(next) => actions.updateContent(c, { body: next })}
      />
      {data && issue && (
        <>
          <SubIssues
            content={c}
            detail={data}
            action={editable && subIssuePicker(<TipTrigger label="Add sub-issue" />)}
            onRemove={editable ? (child) => void actions.removeSubIssue(c, child) : undefined}
          />
          <Dependencies
            content={c}
            detail={data}
            action={editable && blockerPicker(<TipTrigger label="Add blocker" />)}
            onRemoveBlocker={
              editable ? (blocker) => void actions.removeBlockedBy(c, blocker.id) : undefined
            }
          />
          <PullRequests content={c} detail={data} />
        </>
      )}
      {empty}
      {!data ? null : !editable && !data.body.trim() ? (
        <p className="text-ui text-(--color-fg-faint)">No description</p>
      ) : null}
      {(issue || c.type === "PullRequest") && c.repository && (
        <DeferredActivity>
          <IssueActivity content={c} onStateChange={(patch) => actions.updateContent(c, patch)} />
        </DeferredActivity>
      )}
    </>
  );
}

/** An icon-only "+" that a picker opens from. */
function TipTrigger({ label, ...props }: { label: string } & React.ComponentProps<typeof Button>) {
  return <TipButton icon={Plus} label={label} {...props} />;
}

/**
 * A narrow item page: the key values on one quiet line under the title, with
 * every property one tap away, so the description stays on the first screen.
 */
function NarrowProperties({
  item,
  schema,
  children,
}: {
  item: Item;
  schema: ProjectSchema;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const set = schema.custom.filter((f) => valueText(schema, f, item.values[f.id]));
  const people = item.content.assignees;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-caption">
        {!open &&
          set.slice(0, 5).map((f) => (
            <span key={f.id} className="inline-flex h-6 min-w-0 items-center gap-1">
              <FieldText field={f} item={item} schema={schema} />
            </span>
          ))}
        {!open && people.length > 0 && (
          <span className="inline-flex h-6 items-center -space-x-1.5">
            {people.slice(0, 3).map((a) => (
              <Avatar
                key={a.login}
                login={a.login}
                avatarUrl={a.avatarUrl}
                size="sm"
                className="ring-2 ring-background"
              />
            ))}
          </span>
        )}
        <Button
          variant="ghost"
          size="xs"
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
          className={cn("text-muted-foreground", (open || !set.length) && "-ml-2")}
        >
          {open ? "Hide properties" : "All properties"}
          <ChevronDown
            data-icon="inline-end"
            className={cn("transition-transform duration-120", open && "rotate-180")}
          />
        </Button>
      </div>
      {open && children}
    </div>
  );
}

function PanelNav({
  label,
  kbd,
  onClick,
  disabled,
  children,
}: {
  label: string;
  kbd?: string;
  onClick: () => void;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={label}
          aria-keyshortcuts={kbd}
          onClick={onClick}
          disabled={disabled}
        >
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent>
        {label}
        {kbd && <Kbd>{kbd}</Kbd>}
      </TooltipContent>
    </Tooltip>
  );
}

/** After the panel's enter, so a heavy thread never lands mid-animation. */
function DeferredActivity({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => setReady(true), DURATION.base);
    return () => clearTimeout(id);
  }, []);
  if (ready) return children;
  return (
    <SkeletonGroup className="flex flex-col gap-2" label="Loading the comments">
      <Skeleton className="h-4 w-24" />
      <Skeleton className="h-20 w-full" />
    </SkeletonGroup>
  );
}

function ConvertDraft({
  meta,
  onConvert,
}: {
  meta: ProjectMeta;
  onConvert: (repositoryId: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const repos = useViewerRepos(open);
  const items: PickerItem[] = useMemo(
    () => [
      ...meta.linkedRepositories.map((r) => ({
        id: r.id,
        label: r.nameWithOwner,
        group: "Linked to this project",
      })),
      ...(repos.data ?? [])
        .filter((r) => !meta.linkedRepositories.some((l) => l.id === r.id))
        .map((r) => ({ id: r.id, label: r.nameWithOwner, group: "Your repositories" })),
    ],
    [meta.linkedRepositories, repos.data],
  );
  return (
    <SidebarPicker
      title="Convert to an issue in"
      ariaLabel="Convert to issue"
      placeholder="Find a repository"
      items={items}
      selectedIds={NONE}
      open={open}
      onOpenChange={setOpen}
      loading={repos.isPending && !meta.linkedRepositories.length}
      emptyText={
        repos.isError
          ? `Couldn't load your repositories. ${explain(repos.error)}`
          : "No matching repositories"
      }
      closeOnSelect
      align="start"
      onToggle={onConvert}
      trigger={<AddButton icon={CircleDot}>Convert to issue</AddButton>}
    />
  );
}
const NONE: ReadonlySet<string> = new Set();
