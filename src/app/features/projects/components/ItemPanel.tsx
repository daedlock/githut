/**
 * An item, two ways (docs/design/projects.md §6). Opening it (click, ↵) gives
 * it its own page, Linear-style: a centred reading column with a properties
 * sidebar, the project as the way back. Space peeks instead: a one-column
 * preview over the list that keeps focus on the row. j/k walk items in both.
 */
import { Link } from "@tanstack/react-router";
import {
  Archive,
  ChevronDown,
  ChevronUp,
  CircleDot,
  Copy,
  ExternalLink,
  FileText,
  Flag,
  GitPullRequest,
  Lock,
  Maximize2,
  MoreHorizontal,
  Pencil,
  Plus,
  SquareKanban,
  Tag,
  Trash2,
  UserRound,
  X,
} from "lucide-react";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { GithubMarkdown } from "@/app/components/GithubMarkdown";
import { RepoMark } from "@/app/components/shell/RepoMark";
import { Avatar } from "@/app/components/ui/avatar";
import { Button } from "@/app/components/ui/button";
import { ComposeBox } from "@/app/components/ui/ComposeBox";
import { Card } from "@/app/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/app/components/ui/dropdown-menu";
import { Kbd } from "@/app/components/ui/kbd";
import { SectionEmpty, SectionHeader } from "@/app/components/ui/SectionHeader";
import { Skeleton, SkeletonGroup } from "@/app/components/ui/skeleton";
import { Textarea } from "@/app/components/ui/textarea";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/app/components/ui/tooltip";
import { IssueStateIcon } from "@/app/features/issues/components/IssueStateIcon";
import { LabelPill } from "@/app/features/issues/components/LabelPill";
import { PrStateIcon } from "@/app/features/pulls/components/PrStatePill";
import { type PickerItem, SidebarPicker } from "@/app/features/pulls/components/SidebarPicker";
import { cn } from "@/app/lib/cn";
import { DURATION } from "@/app/lib/motion";
import type { SearchHit } from "../data/api";
import { useIssueSearch, useItemDetail, useRepoPickers, useViewerRepos } from "../data/queries";
import type {
  Field,
  FieldValue,
  Item,
  ItemContent,
  ProjectMeta,
  RelatedIssue,
} from "../data/types";
import type { ProjectSchema } from "../model/schema";
import {
  DatePicker,
  fieldIcon,
  fmtDate,
  InlineValueInput,
  OptionGlyph,
  OptionPicker,
  valueText,
} from "./fields";
import { ItemStateGlyph, itemIdentifier, ProjectStatusIcon } from "./glyphs";
import { IssueActivity } from "./IssueActivity";
import { ProgressRing } from "./ItemRow";

export interface ItemPanelActions {
  setField: (items: Item[], field: Field, value: FieldValue | null) => void;
  updateContent: (
    content: ItemContent,
    patch: { title?: string; body?: string; state?: "open" | "closed" },
  ) => void;
  setAssignees: (content: ItemContent, next: { login: string; avatarUrl: string }[]) => void;
  setLabels: (content: ItemContent, next: ItemContent["labels"]) => void;
  setMilestone: (
    content: ItemContent,
    next: { id: string; title: string; dueOn: string | null; number: number } | null,
  ) => void;
  convertDraft: (item: Item, repositoryId: string) => void;
  archive: (item: Item) => void;
  remove: (item: Item) => void;
  move: (item: Item, where: "top" | "bottom") => void;
  /** Archived view only. */
  restore?: (item: Item) => void;
  addSubIssue: (parent: ItemContent, child: { id: string } | { title: string }) => void;
  removeSubIssue: (parent: ItemContent, childId: string) => void;
  addBlockedBy: (issue: ItemContent, blockerId: string) => void;
  removeBlockedBy: (issue: ItemContent, blockerId: string) => void;
  copyLink: (item: Item) => void;
  openFullPage: (item: Item) => void;
}

export function ItemPanel({
  item,
  meta,
  schema,
  allItems,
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
  allItems: Item[];
  position: { index: number; total: number } | null;
  /** page: the item's own page (full pane). peek: a preview over the list. */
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

  const titleNode = !restricted && (
    <EditableTitle
      key={item.id}
      titleRef={titleRef}
      title={c.title}
      closed={c.state === "CLOSED" || c.state === "MERGED"}
      compact={!page}
      editable={canEdit && c.viewerCanUpdate}
      onSave={(title) => actions.updateContent(c, { title })}
    />
  );
  const mainNode = (
    <>
      {restricted ? (
        <div className="py-16 text-center">
          <Lock className="mx-auto mb-3 size-5 text-(--color-fg-faint)" aria-hidden />
          <p className="text-body text-muted-foreground">You don't have access to this item.</p>
        </div>
      ) : (
        <>
          <Description
            key={`${item.id}-body`}
            content={c}
            body={detail.data?.body}
            loading={detail.isPending}
            editable={canEdit && c.viewerCanUpdate}
            onSave={(next) => actions.updateContent(c, { body: next })}
          />
          {c.type === "DraftIssue" && canEdit && (
            <ConvertDraft meta={meta} onConvert={(repoId) => actions.convertDraft(item, repoId)} />
          )}
          {c.type === "Issue" && (
            <>
              <SubIssues
                content={c}
                detail={detail.data}
                loading={detail.isPending}
                schema={schema}
                allItems={allItems}
                projectOwner={meta.owner.login}
                editable={canEdit && c.viewerCanUpdate}
                onAdd={(child) => actions.addSubIssue(c, child)}
                onRemove={(childId) => actions.removeSubIssue(c, childId)}
              />
              <Relationships
                content={c}
                blockedBy={detail.data?.blockedBy ?? []}
                blocking={detail.data?.blocking ?? []}
                editable={canEdit && c.viewerCanUpdate}
                onAdd={(blocker) => actions.addBlockedBy(c, blocker)}
                onRemove={(blocker) => actions.removeBlockedBy(c, blocker)}
              />
              {!!detail.data?.linkedPrs.length && (
                <section aria-label="Linked pull requests" className="flex flex-col gap-1">
                  <h3 className="mb-1 text-ui font-medium text-foreground">Linked pull requests</h3>
                  {detail.data.linkedPrs.map((pr) => (
                    <div
                      key={pr.id}
                      className="flex h-8 items-center gap-2 rounded-md px-2 hover:bg-muted"
                    >
                      <PrStateIcon
                        size={3}
                        state={
                          pr.state === "MERGED"
                            ? "merged"
                            : pr.state === "CLOSED"
                              ? "closed"
                              : pr.isDraft
                                ? "draft"
                                : "open"
                        }
                      />
                      <span className="font-mono text-caption text-muted-foreground">
                        {pr.repository.split("/")[1]}#{pr.number}
                      </span>
                      <span className="truncate text-ui">{pr.title}</span>
                    </div>
                  ))}
                </section>
              )}
            </>
          )}
          {(c.type === "Issue" || c.type === "PullRequest") && c.repository && (
            <DeferredActivity key={item.id}>
              <IssueActivity
                content={c}
                onStateChange={(state) => actions.updateContent(c, { state })}
              />
            </DeferredActivity>
          )}
        </>
      )}
    </>
  );
  const propsNode = (
    <>
      <Card variant="surface" className="flex flex-col gap-1 p-3">
        <SectionHeader icon={<SquareKanban className="size-3" />} title={meta.title} />
        <div className="mt-1 flex flex-col">
          {schema.custom.map((f) => (
            <PropertyRow key={f.id} label={f.name}>
              <FieldValueEditor
                field={f}
                item={item}
                schema={schema}
                editable={canEdit && !restricted}
                onChange={(v) => actions.setField([item], f, v)}
              />
            </PropertyRow>
          ))}
        </div>
      </Card>
      {(c.type === "Issue" || c.type === "PullRequest" || c.type === "DraftIssue") && (
        <ContentSection item={item} editable={canEdit && c.viewerCanUpdate} actions={actions} />
      )}
      {detail.data && detail.data.memberships.length > 0 && (
        <Card variant="surface" className="flex flex-col gap-2 p-3">
          <SectionHeader icon={<SquareKanban className="size-3" />} title="Projects" />
          {detail.data.memberships.map((m) => (
            <div key={m.itemId} className="flex h-7 items-center gap-2 text-ui">
              <Link
                to="/projects/$kind/$login/$number"
                params={{
                  kind: m.project.owner.__typename === "Organization" ? "orgs" : "users",
                  login: m.project.owner.login,
                  number: String(m.project.number),
                }}
                search={{ item: m.itemId } as never}
                className={cn(
                  "min-w-0 flex-1 truncate rounded-sm outline-none hover:underline focus-visible:ring-1 focus-visible:ring-foreground/15",
                  m.project.id === meta.id && "font-medium",
                )}
              >
                {m.project.title}
              </Link>
              {m.statusName && (
                <span className="flex shrink-0 items-center gap-1.5 text-caption text-muted-foreground">
                  {m.statusField && (
                    <ProjectStatusIcon
                      field={m.statusField}
                      optionId={m.statusOptionId ?? undefined}
                    />
                  )}
                  {m.statusName}
                </span>
              )}
            </div>
          ))}
        </Card>
      )}
    </>
  );

  return (
    <section
      aria-label={`${id ? `${id} ` : ""}${c.title}`}
      className="flex h-full min-h-0 flex-col bg-background"
      data-item-panel
    >
      <div
        className={cn(
          "flex h-10 shrink-0 items-center gap-1 pr-2",
          page ? "border-b border-(--color-island-edge) pl-3" : "pl-3",
        )}
      >
        {!page && c.repository && <RepoMark repo={c.repository.nameWithOwner} size="sm" />}
        {page ? null : c.url ? (
          <a
            href={c.url}
            target="_blank"
            rel="noreferrer"
            className="group/id flex min-w-0 items-center gap-1 rounded-sm px-1 font-mono text-caption text-muted-foreground outline-none hover:text-foreground focus-visible:ring-1 focus-visible:ring-foreground/15"
          >
            <span className="truncate">{id}</span>
            <ExternalLink
              aria-hidden
              className="size-3 opacity-0 transition-opacity duration-120 group-hover/id:opacity-100"
            />
          </a>
        ) : (
          <span className="flex items-center gap-1 px-1 text-caption text-muted-foreground">
            {c.type === "DraftIssue" && (
              <FileText aria-hidden className="size-3 text-(--color-fg-faint)" />
            )}
            {c.type === "DraftIssue" ? "Draft" : "Restricted item"}
          </span>
        )}
        {position && (
          <span className="ml-1 flex items-center">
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
            <span className="ml-1 text-caption tabular-nums text-muted-foreground">
              {position.index + 1} / {position.total}
            </span>
          </span>
        )}
        <div className="ml-auto flex items-center gap-0.5">
          {!page && (
            <PanelNav label="Open" kbd="↵" onClick={() => actions.openFullPage(item)}>
              <Maximize2 />
            </PanelNav>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-sm" aria-label="Item actions">
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52">
              <DropdownMenuItem onSelect={() => actions.copyLink(item)}>
                <Copy />
                Copy link
              </DropdownMenuItem>
              {id && c.type !== "DraftIssue" && (
                <DropdownMenuItem onSelect={() => void navigator.clipboard.writeText(id)}>
                  <Copy />
                  Copy ID
                </DropdownMenuItem>
              )}
              {c.url && (
                <DropdownMenuItem asChild>
                  <a href={c.url} target="_blank" rel="noreferrer">
                    <ExternalLink />
                    Open in GitHub
                  </a>
                </DropdownMenuItem>
              )}
              {actions.restore && (
                <DropdownMenuItem onSelect={() => actions.restore?.(item)}>
                  <Archive />
                  Restore
                </DropdownMenuItem>
              )}
              {canEdit && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onSelect={() => actions.move(item, "top")}>
                    Move to top
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => actions.move(item, "bottom")}>
                    Move to bottom
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onSelect={() => actions.archive(item)}>
                    <Archive />
                    Archive
                  </DropdownMenuItem>
                  <DropdownMenuItem variant="destructive" onSelect={() => actions.remove(item)}>
                    <Trash2 />
                    Remove from project
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
          <PanelNav label={page ? "Back to the view" : "Close"} kbd="Esc" onClick={onClose}>
            <X />
          </PanelNav>
        </div>
      </div>

      {page ? (
        // Full page: the issue reads in a centred column; properties keep a
        // sidebar of their own (beside it when there's room, above it when not).
        <div className="flex min-h-0 flex-1">
          <div ref={body} className="min-w-0 flex-1 overflow-y-auto">
            <div
              className={cn(
                "mx-auto flex w-full max-w-[860px] min-w-0 flex-col gap-6 pb-20",
                wide ? "px-12 pt-10" : "px-4 pt-6 @[640px]/page:px-8",
              )}
            >
              {titleNode}
              {!wide && (
                <NarrowProperties item={item} schema={schema}>
                  {propsNode}
                </NarrowProperties>
              )}
              {mainNode}
            </div>
          </div>
          {wide && (
            <aside
              aria-label="Properties"
              className="flex w-[320px] shrink-0 flex-col gap-3 overflow-y-auto border-l border-(--color-island-edge) p-4"
            >
              {propsNode}
            </aside>
          )}
        </div>
      ) : (
        // Peek: one column, properties first.
        <div ref={body} className="min-h-0 flex-1 overflow-y-auto">
          <div className="flex min-w-0 flex-col gap-5 px-5 pt-4 pb-12">
            {titleNode}
            <section aria-label="Properties" className="flex flex-col gap-3">
              {propsNode}
            </section>
            {mainNode}
          </div>
        </div>
      )}
    </section>
  );
}

/**
 * A narrow item page: the key values on one quiet line under the title (as
 * Linear's mobile issue view does), with every property one tap away, so the
 * description stays on the first screen.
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
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-caption text-muted-foreground">
        {set.slice(0, 5).map((f) => {
          const v = item.values[f.id];
          const Icon = fieldIcon(f);
          return (
            <span key={f.id} className="inline-flex h-6 items-center gap-1.5 tabular-nums">
              {f.dataType === "SINGLE_SELECT" ? (
                <OptionGlyph
                  schema={schema}
                  field={f}
                  optionId={v?.kind === "option" ? v.optionId : undefined}
                />
              ) : (
                <Icon aria-hidden className="size-3 text-(--color-fg-faint)" />
              )}
              <span className="text-foreground">{valueText(schema, f, v)}</span>
            </span>
          );
        })}
        {people.length > 0 && (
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
          className="text-muted-foreground"
        >
          {open ? "Hide properties" : "All properties"}
          <ChevronDown
            data-icon="inline-end"
            className={cn("transition-transform duration-120", open && "rotate-180")}
          />
        </Button>
      </div>
      {open && <div className="flex flex-col gap-3">{children}</div>}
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

/** Mount heavy content after the panel's enter frame (§11). */
function DeferredActivity({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  // After the panel's enter (160ms), so the heavy timeline never lands mid-animation.
  useEffect(() => {
    const id = setTimeout(() => setReady(true), DURATION.base);
    return () => clearTimeout(id);
  }, []);
  if (ready) return children;
  return (
    <SkeletonGroup className="flex flex-col gap-2" label="Loading">
      <Skeleton className="h-4 w-24" />
      <Skeleton className="h-20 w-full" />
    </SkeletonGroup>
  );
}

export function PropertyRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid min-h-8 grid-cols-[88px_1fr] items-center gap-1">
      <span className="truncate text-ui text-muted-foreground">{label}</span>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

function ValueButton({
  children,
  empty,
  disabled,
  ...rest
}: { children: ReactNode; empty?: boolean; disabled?: boolean } & React.ComponentProps<
  typeof Button
>) {
  return (
    <Button
      variant="ghost"
      size="sm"
      disabled={disabled}
      className={cn(
        "-mx-2 w-[calc(100%+1rem)] justify-start gap-1.5 px-2 text-ui disabled:opacity-100",
        empty ? "text-muted-foreground" : "text-foreground",
      )}
      {...rest}
    >
      {children}
    </Button>
  );
}

function FieldValueEditor({
  field,
  item,
  schema,
  editable,
  onChange,
}: {
  field: Field;
  item: Item;
  schema: ProjectSchema;
  editable: boolean;
  onChange: (value: FieldValue | null) => void;
}) {
  const value = item.values[field.id];
  const [editing, setEditing] = useState(false);
  const text = valueText(schema, field, value);
  const readOnly = !editable;
  const lock = readOnly ? (
    <Lock aria-hidden className="ml-auto size-3 text-(--color-fg-faint)" />
  ) : null;
  // The same kind glyph the list chips carry (single selects use their option glyph).
  const KindIcon = fieldIcon(field);
  const kindGlyph = <KindIcon aria-hidden className="size-3 shrink-0 text-(--color-fg-faint)" />;
  if (field.dataType === "SINGLE_SELECT" || field.dataType === "ITERATION") {
    const glyph =
      field.dataType === "SINGLE_SELECT" ? (
        <OptionGlyph
          schema={schema}
          field={field}
          optionId={value?.kind === "option" ? value.optionId : undefined}
        />
      ) : (
        kindGlyph
      );
    const button = (
      <ValueButton
        empty={!text}
        disabled={readOnly}
        aria-label={`${field.name}: ${text || "none"}`}
      >
        {glyph}
        <span className="truncate">{text || `Set ${field.name.toLowerCase()}`}</span>
        {lock}
      </ValueButton>
    );
    if (readOnly) return button;
    return (
      <OptionPicker
        schema={schema}
        field={field}
        value={value}
        onChange={onChange}
        trigger={button}
      />
    );
  }
  if (field.dataType === "DATE") {
    const button = (
      <ValueButton
        empty={!text}
        disabled={readOnly}
        aria-label={`${field.name}: ${text || "none"}`}
      >
        {kindGlyph}
        <span className="truncate tabular-nums">
          {value?.kind === "date" ? fmtDate(value.date, true) : `Set ${field.name.toLowerCase()}`}
        </span>
        {lock}
      </ValueButton>
    );
    if (readOnly) return button;
    return (
      <DatePicker
        label={field.name}
        value={value?.kind === "date" ? value.date : null}
        onChange={(d) => onChange(d ? { kind: "date", date: d } : null)}
        trigger={button}
      />
    );
  }
  if (editing)
    return (
      <InlineValueInput
        field={field}
        value={value}
        onCommit={onChange}
        onDone={() => setEditing(false)}
        className="h-7 text-ui"
      />
    );
  return (
    <ValueButton
      empty={!text}
      disabled={readOnly}
      onClick={() => setEditing(true)}
      aria-label={`${field.name}: ${text || "none"}`}
    >
      {kindGlyph}
      <span className="truncate tabular-nums">{text || `Set ${field.name.toLowerCase()}`}</span>
      {lock}
    </ValueButton>
  );
}

function ContentSection({
  item,
  editable,
  actions,
}: {
  item: Item;
  editable: boolean;
  actions: ItemPanelActions;
}) {
  const c = item.content;
  const repo = useRepoPickers(editable && c.repository ? c.repository.nameWithOwner : null);
  const isDraft = c.type === "DraftIssue";
  const peopleItems: PickerItem[] = useMemo(
    () =>
      (repo.data?.people ?? []).map((p) => ({
        id: p.login,
        label: p.login,
        icon: <Avatar login={p.login} avatarUrl={p.avatarUrl} size="sm" />,
      })),
    [repo.data],
  );
  const labelItems: PickerItem[] = useMemo(
    () => (repo.data?.labels ?? []).map((l) => ({ id: l.name, label: l.name, color: l.color })),
    [repo.data],
  );
  const milestoneItems: PickerItem[] = useMemo(
    () => (repo.data?.milestones ?? []).map((m) => ({ id: m.id, label: m.title })),
    [repo.data],
  );
  return (
    <Card variant="surface" className="flex flex-col gap-1 p-3">
      <SectionHeader
        icon={
          c.type === "PullRequest" ? (
            <GitPullRequest className="size-3" />
          ) : isDraft ? (
            <FileText className="size-3" />
          ) : (
            <CircleDot className="size-3" />
          )
        }
        title={c.type === "PullRequest" ? "Pull request" : isDraft ? "Draft" : "Issue"}
      />
      <div className="mt-1 flex flex-col">
        <PropertyRow label="Assignees">
          {editable && c.repository ? (
            <SidebarPicker
              title="Assign people"
              ariaLabel="Edit assignees"
              items={peopleItems}
              loading={repo.isPending}
              selectedIds={new Set(c.assignees.map((a) => a.login))}
              align="start"
              onToggle={(login, next) => {
                const person = repo.data?.people.find((p) => p.login === login);
                actions.setAssignees(
                  c,
                  next
                    ? [...c.assignees, { login, avatarUrl: person?.avatarUrl ?? "" }]
                    : c.assignees.filter((a) => a.login !== login),
                );
              }}
              trigger={<ValueButton empty={!c.assignees.length}>{assigneeSummary(c)}</ValueButton>}
            />
          ) : (
            <ValueButton empty={!c.assignees.length} disabled>
              {assigneeSummary(c)}
            </ValueButton>
          )}
        </PropertyRow>
        {!isDraft && (
          <>
            <PropertyRow label="Labels">
              {editable ? (
                <SidebarPicker
                  title="Apply labels"
                  ariaLabel="Edit labels"
                  items={labelItems}
                  loading={repo.isPending}
                  selectedIds={new Set(c.labels.map((l) => l.name))}
                  align="start"
                  onToggle={(name, next) => {
                    const label = repo.data?.labels.find((l) => l.name === name);
                    actions.setLabels(
                      c,
                      next && label
                        ? [...c.labels, label]
                        : c.labels.filter((l) => l.name !== name),
                    );
                  }}
                  trigger={<ValueButton empty={!c.labels.length}>{labelSummary(c)}</ValueButton>}
                />
              ) : (
                <ValueButton empty={!c.labels.length} disabled>
                  {labelSummary(c)}
                </ValueButton>
              )}
            </PropertyRow>
            <PropertyRow label="Milestone">
              {editable ? (
                <SidebarPicker
                  title="Set milestone"
                  ariaLabel="Edit milestone"
                  items={milestoneItems}
                  loading={repo.isPending}
                  selectedIds={new Set(c.milestone ? [c.milestone.id] : [])}
                  closeOnSelect
                  align="start"
                  onToggle={(id, next) => {
                    const m = repo.data?.milestones.find((x) => x.id === id);
                    actions.setMilestone(c, next && m ? m : null);
                  }}
                  trigger={
                    <ValueButton empty={!c.milestone}>
                      <Flag aria-hidden className="size-3 shrink-0 text-(--color-fg-faint)" />
                      <span className="truncate">{c.milestone?.title ?? "Set milestone"}</span>
                    </ValueButton>
                  }
                />
              ) : (
                <ValueButton empty={!c.milestone} disabled>
                  <Flag aria-hidden className="size-3 shrink-0 text-(--color-fg-faint)" />
                  <span className="truncate">{c.milestone?.title ?? "None"}</span>
                </ValueButton>
              )}
            </PropertyRow>
            <PropertyRow label="Repository">
              {c.repository && (
                <span className="flex min-w-0 items-center gap-1.5">
                  <RepoMark repo={c.repository.nameWithOwner} size="sm" />
                  <span className="truncate font-mono text-code text-muted-foreground">
                    {c.repository.nameWithOwner}
                  </span>
                </span>
              )}
            </PropertyRow>
          </>
        )}
      </div>
    </Card>
  );
}

function assigneeSummary(c: ItemContent) {
  if (!c.assignees.length)
    return (
      <>
        <UserRound className="size-3.5 text-(--color-fg-faint)" />
        Assign
      </>
    );
  return (
    <>
      <span className="flex -space-x-1.5">
        {c.assignees.slice(0, 3).map((a) => (
          <Avatar
            key={a.login}
            login={a.login}
            avatarUrl={a.avatarUrl}
            size="sm"
            className="ring-2 ring-muted"
          />
        ))}
      </span>
      <span className="truncate">{c.assignees.map((a) => a.login).join(", ")}</span>
    </>
  );
}

function labelSummary(c: ItemContent) {
  if (!c.labels.length)
    return (
      <>
        <Tag className="size-3.5 text-(--color-fg-faint)" />
        Add labels
      </>
    );
  return (
    <span className="flex min-w-0 flex-wrap gap-1 py-1">
      {c.labels.map((l) => (
        <LabelPill key={l.id} label={l} size="xs" />
      ))}
    </span>
  );
}

function EditableTitle({
  title,
  closed,
  compact,
  editable,
  onSave,
  titleRef,
}: {
  title: string;
  closed: boolean;
  compact: boolean;
  editable: boolean;
  onSave: (title: string) => void;
  titleRef: React.RefObject<HTMLHeadingElement | null>;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(title);
  const type = compact ? "text-title" : "text-heading";
  if (editing)
    return (
      <Textarea
        autoFocus
        aria-label="Title"
        value={draft}
        rows={1}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Enter") {
            e.preventDefault();
            const t = draft.trim();
            if (t && t !== title) onSave(t);
            setEditing(false);
          }
          if (e.key === "Escape") {
            setDraft(title);
            setEditing(false);
          }
        }}
        onBlur={() => {
          const t = draft.trim();
          if (t && t !== title) onSave(t);
          setEditing(false);
        }}
        className={cn(
          type,
          "min-h-0 resize-none border-0 bg-transparent px-0 py-0 font-[475] tracking-tight shadow-none [field-sizing:content] focus-visible:ring-0 dark:bg-transparent",
        )}
      />
    );
  return (
    <h2
      ref={titleRef}
      tabIndex={-1}
      onClick={() => {
        if (!editable) return;
        setDraft(title);
        setEditing(true);
      }}
      onKeyDown={(e) => {
        if (editable && e.key === "Enter") {
          e.preventDefault();
          setDraft(title);
          setEditing(true);
        }
      }}
      className={cn(
        type,
        "font-[475] tracking-tight outline-none",
        closed ? "text-muted-foreground" : "text-foreground",
        editable && "cursor-text rounded-md hover:bg-muted/60",
      )}
    >
      {title}
    </h2>
  );
}

function Description({
  content,
  body,
  loading,
  editable,
  onSave,
}: {
  content: ItemContent;
  body: string | undefined;
  loading: boolean;
  editable: boolean;
  onSave: (body: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const owner = content.repository?.owner ?? "";
  const repo = content.repository?.name ?? "";
  if (editing)
    return (
      <ComposeBox
        owner={owner}
        repo={repo}
        value={draft}
        onChange={setDraft}
        autoFocus
        rows={8}
        submitLabel="Save"
        onCancel={() => setEditing(false)}
        onSubmit={() => {
          onSave(draft);
          setEditing(false);
        }}
      />
    );
  return (
    <section aria-label="Description" className="group/desc relative">
      {loading ? (
        <SkeletonGroup className="flex flex-col gap-2" label="Loading">
          <Skeleton className="h-3.5 w-11/12" />
          <Skeleton className="h-3.5 w-9/12" />
          <Skeleton className="h-3.5 w-10/12" />
        </SkeletonGroup>
      ) : body?.trim() ? (
        <div className="readme-prose text-body [overflow-wrap:anywhere]">
          <GithubMarkdown repoContext={owner ? { owner, repo } : undefined}>{body}</GithubMarkdown>
        </div>
      ) : (
        <p className="text-body text-muted-foreground">No description.</p>
      )}
      {editable && !loading && (
        <span className="absolute -top-1 right-0 opacity-0 transition-opacity duration-120 group-hover/desc:opacity-100 focus-within:opacity-100 [@media(hover:none)]:opacity-100">
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label="Edit description"
            onClick={() => {
              setDraft(body ?? "");
              setEditing(true);
            }}
          >
            <Pencil />
          </Button>
        </span>
      )}
    </section>
  );
}

function ConvertDraft({
  meta,
  onConvert,
}: {
  meta: ProjectMeta;
  onConvert: (repositoryId: string) => void;
}) {
  const repos = useViewerRepos();
  const items: PickerItem[] = useMemo(
    () => [
      ...meta.linkedRepositories.map((r) => ({
        id: r.id,
        label: r.nameWithOwner,
        group: "Linked repositories",
      })),
      ...(repos.data ?? [])
        .filter((r) => !meta.linkedRepositories.some((l) => l.id === r.id))
        .slice(0, 40)
        .map((r) => ({ id: r.id, label: r.nameWithOwner, group: "Your repositories" })),
    ],
    [meta.linkedRepositories, repos.data],
  );
  return (
    <div className="flex items-center gap-3 rounded-lg bg-muted/60 p-3">
      <p className="flex-1 text-ui text-muted-foreground">
        Drafts live only in this project. Convert it to track it in a repository.
      </p>
      <SidebarPicker
        title="Convert to issue in"
        ariaLabel="Convert to issue"
        items={items}
        selectedIds={new Set()}
        loading={repos.isPending}
        closeOnSelect
        onToggle={(id) => onConvert(id)}
        trigger={
          <Button size="sm">
            Convert to issue
            <ChevronDown data-icon="inline-end" />
          </Button>
        }
      />
    </div>
  );
}

function IssuePickerPopover({
  scopeRepo,
  allowCreate,
  label,
  onPick,
}: {
  scopeRepo: string | undefined;
  allowCreate: boolean;
  label: string;
  onPick: (pick: { id: string } | { title: string }) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const q = query.trim();
  const search = useIssueSearch(
    q
      ? `${scopeRepo ? `repo:${scopeRepo} ` : ""}is:issue ${/^\d+$/.test(q.replace("#", "")) ? q.replace("#", "") : `${q} in:title`}`
      : "",
    open,
  );
  const items: PickerItem[] = useMemo(() => {
    const hits = (search.data ?? []).filter((h): h is SearchHit => h.type === "Issue");
    const list: PickerItem[] = hits.map((h) => ({
      id: h.id,
      label: `#${h.number} ${h.title}`,
      icon: (
        <IssueStateIcon
          state={h.state === "OPEN" ? "open" : "closed"}
          reason={h.stateReason}
          className="size-3.5"
        />
      ),
    }));
    if (allowCreate && q && !q.startsWith("#"))
      list.push({
        id: `new:${q}`,
        label: `Create “${q}”`,
        icon: <Plus className="size-3.5 text-(--color-fg-faint)" />,
        group: "New",
      });
    return list;
  }, [search.data, allowCreate, q]);
  return (
    <SidebarPicker
      title={label}
      ariaLabel={label}
      placeholder="Search or type a title…"
      items={items}
      selectedIds={new Set()}
      loading={search.isFetching && !search.data}
      emptyText={q ? "No matches" : "Type to search issues"}
      open={open}
      onOpenChange={setOpen}
      onQueryChange={setQuery}
      closeOnSelect
      align="end"
      onToggle={(id) => onPick(id.startsWith("new:") ? { title: id.slice(4) } : { id })}
      trigger={
        <Button variant="ghost" size="icon-xs" aria-label={label}>
          <Plus />
        </Button>
      }
    />
  );
}

function SubIssues({
  content,
  detail,
  loading,
  schema,
  allItems,
  projectOwner,
  editable,
  onAdd,
  onRemove,
}: {
  content: ItemContent;
  detail:
    | {
        subIssues: {
          id: string;
          number: number;
          title: string;
          state: "OPEN" | "CLOSED";
          stateReason: ItemContent["stateReason"];
          repository: string;
          assignees: { login: string; avatarUrl: string }[];
        }[];
      }
    | undefined;
  loading: boolean;
  schema: ProjectSchema;
  allItems: Item[];
  projectOwner: string;
  editable: boolean;
  onAdd: (child: { id: string } | { title: string }) => void;
  onRemove: (childId: string) => void;
}) {
  const subs = detail?.subIssues ?? [];
  const summary = content.subIssues;
  const done = subs.length
    ? subs.filter((s) => s.state === "CLOSED").length
    : (summary?.completed ?? 0);
  const total = subs.length || summary?.total || 0;
  const byContent = useMemo(() => new Map(allItems.map((i) => [i.content.id, i])), [allItems]);
  if (!total && !editable) return null;
  return (
    <section aria-label="Sub-issues" className="flex flex-col gap-1">
      <div className="mb-1 flex h-6 items-center gap-2">
        <h3 className="text-ui font-medium text-foreground">Sub-issues</h3>
        {total > 0 && (
          <>
            <span className="text-caption tabular-nums text-muted-foreground">
              {done}/{total}
            </span>
            <span className="h-1 w-24 overflow-hidden rounded-full bg-muted" aria-hidden>
              <span
                // Transform, not width: animates on the compositor.
                className="block h-full origin-left rounded-full bg-(--color-success) transition-transform duration-160 ease-snappy motion-reduce:transition-none"
                style={{ transform: `scaleX(${done / total})` }}
              />
            </span>
          </>
        )}
        {editable && (
          <span className="ml-auto">
            <IssuePickerPopover
              scopeRepo={content.repository?.nameWithOwner}
              allowCreate
              label="Add sub-issue"
              onPick={onAdd}
            />
          </span>
        )}
      </div>
      {loading && summary ? (
        <SkeletonGroup className="flex flex-col gap-1" label="Loading">
          {["a", "b", "c", "d"].slice(0, Math.min(summary.total, 4)).map((k) => (
            <Skeleton key={k} className="h-8 w-full rounded-md" />
          ))}
        </SkeletonGroup>
      ) : (
        subs.map((s) => {
          const member = byContent.get(s.id);
          const statusValue = member && schema.status ? member.values[schema.status.id] : undefined;
          return (
            <div
              key={s.id}
              className="group/sub flex h-8 items-center gap-2 rounded-md px-2 hover:bg-muted"
            >
              {member && schema.status ? (
                <ProjectStatusIcon
                  field={schema.status}
                  optionId={statusValue?.kind === "option" ? statusValue.optionId : undefined}
                />
              ) : (
                <IssueStateIcon
                  state={s.state === "OPEN" ? "open" : "closed"}
                  reason={s.stateReason}
                  className="size-3.5"
                />
              )}
              <span className="shrink-0 font-mono text-caption text-muted-foreground">
                {s.repository.split("/")[0]?.toLowerCase() === projectOwner.toLowerCase()
                  ? s.repository.split("/")[1]
                  : s.repository}
                #{s.number}
              </span>
              <span
                className={cn(
                  "min-w-0 flex-1 truncate text-ui",
                  s.state === "CLOSED" && "text-muted-foreground",
                )}
              >
                {s.title}
              </span>
              {s.assignees[0] && (
                <Avatar
                  login={s.assignees[0].login}
                  avatarUrl={s.assignees[0].avatarUrl}
                  size="sm"
                />
              )}
              {editable && (
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label={`Remove ${s.title} from sub-issues`}
                  className="opacity-0 transition-opacity duration-120 group-hover/sub:opacity-100 focus-visible:opacity-100"
                  onClick={() => onRemove(s.id)}
                >
                  <X />
                </Button>
              )}
            </div>
          );
        })
      )}
      {!loading && !subs.length && editable && <SectionEmpty>No sub-issues.</SectionEmpty>}
    </section>
  );
}

function Relationships({
  content,
  blockedBy,
  blocking,
  editable,
  onAdd,
  onRemove,
}: {
  content: ItemContent;
  blockedBy: RelatedIssue[];
  blocking: RelatedIssue[];
  editable: boolean;
  onAdd: (blockerId: string) => void;
  onRemove: (blockerId: string) => void;
}) {
  if (!blockedBy.length && !blocking.length && !editable) return null;
  const chip = (r: RelatedIssue, removable: boolean) => (
    <span
      key={r.id}
      className="group/rel inline-flex h-7 max-w-full items-center gap-1.5 rounded-md bg-muted/60 pr-1 pl-2 text-ui"
    >
      <IssueStateIcon state={r.state === "OPEN" ? "open" : "closed"} className="size-3.5" />
      <span className="shrink-0 font-mono text-caption text-muted-foreground">#{r.number}</span>
      <span className="truncate">{r.title}</span>
      {removable && (
        <Button
          variant="ghost"
          size="icon-xs"
          className="size-5"
          aria-label={`Remove blocker #${r.number}`}
          onClick={() => onRemove(r.id)}
        >
          <X />
        </Button>
      )}
    </span>
  );
  return (
    <section aria-label="Relationships" className="flex flex-col gap-2">
      <div className="flex h-6 items-center gap-2">
        <h3 className="text-ui font-medium text-foreground">Relationships</h3>
        {editable && (
          <span className="ml-auto">
            <IssuePickerPopover
              scopeRepo={content.repository?.nameWithOwner}
              allowCreate={false}
              label="Add blocked by"
              onPick={(p) => "id" in p && onAdd(p.id)}
            />
          </span>
        )}
      </div>
      {blockedBy.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <span className="text-caption text-muted-foreground">Blocked by</span>
          <div className="flex flex-wrap gap-1.5">{blockedBy.map((r) => chip(r, editable))}</div>
        </div>
      )}
      {blocking.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <span className="text-caption text-muted-foreground">Blocking</span>
          <div className="flex flex-wrap gap-1.5">{blocking.map((r) => chip(r, false))}</div>
        </div>
      )}
      {!blockedBy.length && !blocking.length && <SectionEmpty>No dependencies.</SectionEmpty>}
    </section>
  );
}

export { ItemStateGlyph, ProgressRing };
