/**
 * What an issue is connected to: its parent, sub-issues, dependencies and pull
 * requests. Every one opens in GitHut, with the usual open-to-side modifiers.
 */
import { Link } from "@tanstack/react-router";
import { Plus, X } from "lucide-react";
import { type ReactNode, useMemo, useState } from "react";
import { Avatar } from "@/app/components/ui/avatar";
import { IssueStateIcon } from "@/app/features/issues/components/IssueStateIcon";
import { PrStateIcon } from "@/app/features/pulls/components/PrStatePill";
import { type PickerItem, SidebarPicker } from "@/app/features/pulls/components/SidebarPicker";
import { TipButton } from "@/app/features/pulls/components/TipButton";
import type { SearchHit } from "../data/api";
import { explain } from "../data/errors";
import { useIssueSearch } from "../data/queries";
import type { ItemContent, ItemDetail, Person, RelatedIssue } from "../data/types";
import { useDebounced } from "./ContentPicker";

/** `#12` beside its own repository, `repo#12` within the owner, `owner/repo#12` beyond. */
export function relatedId(repository: string, number: number, home: string | undefined) {
  if (repository.toLowerCase() === home?.toLowerCase()) return `#${number}`;
  const [owner, name] = repository.split("/");
  return owner?.toLowerCase() === home?.split("/")[0]?.toLowerCase()
    ? `${name}#${number}`
    : `${repository}#${number}`;
}

const prState = (pr: { state: "OPEN" | "CLOSED" | "MERGED"; isDraft: boolean }) =>
  pr.state === "MERGED"
    ? "merged"
    : pr.state === "CLOSED"
      ? "closed"
      : pr.isDraft
        ? "draft"
        : "open";

function RelatedRow({
  kind,
  repository,
  number,
  title,
  home,
  icon,
  people = [],
  remove,
}: {
  kind: "issue" | "pull";
  repository: string;
  number: number;
  title: string;
  home: string | undefined;
  icon: ReactNode;
  people?: Person[];
  remove?: { label: string; run: () => void };
}) {
  const [owner = "", repo = ""] = repository.split("/");
  const link = {
    className:
      "flex min-w-0 flex-1 items-center gap-2 self-stretch rounded-md px-2 outline-none focus-visible:ring-1 focus-visible:ring-ring",
    children: (
      <>
        <span className="inline-flex size-4 shrink-0 items-center justify-center">{icon}</span>
        <span className="shrink-0 font-mono text-caption text-muted-foreground">
          {relatedId(repository, number, home)}
        </span>
        <span className="min-w-0 flex-1 truncate text-ui text-foreground">{title}</span>
        {people[0] && <Avatar login={people[0].login} avatarUrl={people[0].avatarUrl} size="sm" />}
      </>
    ),
  };
  return (
    <li className="group/rel -mx-2 flex h-8 items-center rounded-md transition-colors duration-120 hover:bg-muted">
      {kind === "pull" ? (
        <Link to="/$owner/$repo/pull/$number" params={{ owner, repo, number }} {...link} />
      ) : (
        <Link
          to="/$owner/$repo/issues/$number"
          params={{ owner, repo, number: String(number) } as never}
          {...link}
        />
      )}
      {remove && (
        <TipButton
          icon={X}
          label={remove.label}
          onClick={remove.run}
          className="mr-1 opacity-0 transition-opacity duration-120 group-hover/rel:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100"
        />
      )}
    </li>
  );
}

function Section({
  title,
  count,
  action,
  children,
}: {
  title: string;
  count?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section aria-label={title} className="flex flex-col gap-1">
      <div className="flex h-6 items-center gap-2">
        <h3 className="text-ui font-medium text-foreground">{title}</h3>
        {count}
        {action && <span className="ml-auto">{action}</span>}
      </div>
      <ul className="flex flex-col">{children}</ul>
    </section>
  );
}

export function ParentLink({ parent, home }: { parent: RelatedIssue; home: string | undefined }) {
  const [owner = "", repo = ""] = parent.repository.split("/");
  return (
    <p className="flex min-w-0 items-center gap-1.5 text-caption text-muted-foreground">
      <span className="shrink-0">Sub-issue of</span>
      <Link
        to="/$owner/$repo/issues/$number"
        params={{ owner, repo, number: String(parent.number) } as never}
        className="flex min-w-0 items-center gap-1.5 rounded-sm underline-offset-2 outline-none hover:text-foreground hover:underline focus-visible:ring-1 focus-visible:ring-ring"
      >
        <span className="shrink-0 font-mono">
          {relatedId(parent.repository, parent.number, home)}
        </span>
        <span className="truncate">{parent.title}</span>
      </Link>
    </p>
  );
}

/** Search for an issue to connect, or name a new one. */
export function IssuePicker({
  scopeRepo,
  allowCreate = false,
  label,
  exclude,
  onPick,
  trigger,
}: {
  scopeRepo: string | undefined;
  allowCreate?: boolean;
  label: string;
  /** Issues that can't be picked: this one, and those already connected. */
  exclude: ReadonlySet<string>;
  onPick: (pick: { id: string } | { title: string }) => void;
  trigger: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const q = query.trim();
  // GitHub allows 30 searches a minute.
  const settled = useDebounced(q, 250);
  const number = /^#?(\d+)$/.exec(settled)?.[1];
  const search = useIssueSearch(
    settled
      ? `${scopeRepo ? `repo:${scopeRepo} ` : ""}is:issue ${number ?? `${settled} in:title`}`
      : "",
    open,
  );
  const items: PickerItem[] = useMemo(() => {
    const list: PickerItem[] = (search.data ?? [])
      .filter((h): h is SearchHit => h.type === "Issue" && !exclude.has(h.id))
      .map((h) => ({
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
        group: "New issue",
      });
    return list;
  }, [search.data, allowCreate, q, exclude]);
  return (
    <SidebarPicker
      title={label}
      ariaLabel={label}
      placeholder={allowCreate ? "Search, or type a new title" : "Search issues"}
      items={items}
      selectedIds={NONE}
      loading={!!q && (q !== settled || (search.isFetching && !search.data))}
      emptyText={
        !q
          ? "Type to search issues"
          : search.isError
            ? `Search failed. ${explain(search.error)}`
            : "No matching issues"
      }
      open={open}
      onOpenChange={setOpen}
      onQueryChange={setQuery}
      closeOnSelect
      align="start"
      onToggle={(id) => onPick(id.startsWith("new:") ? { title: id.slice(4) } : { id })}
      trigger={trigger}
    />
  );
}
const NONE: ReadonlySet<string> = new Set();

export function SubIssues({
  content,
  detail,
  action,
  onRemove,
}: {
  content: ItemContent;
  detail: ItemDetail;
  action?: ReactNode;
  onRemove?: (child: ItemDetail["subIssues"][number]) => void;
}) {
  const subs = detail.subIssues;
  if (!subs.length) return null;
  const done = subs.filter((s) => s.state === "CLOSED").length;
  return (
    <Section
      title="Sub-issues"
      count={
        <span className="flex items-center gap-2 text-caption tabular-nums text-muted-foreground">
          {done} of {subs.length}
          <span className="h-1 w-16 overflow-hidden rounded-full bg-accent" aria-hidden>
            <span
              className="block h-full origin-left rounded-full bg-(--color-success) transition-transform duration-160 ease-snappy motion-reduce:transition-none"
              style={{ transform: `scaleX(${done / subs.length})` }}
            />
          </span>
        </span>
      }
      action={action}
    >
      {subs.map((s) => (
        <RelatedRow
          key={s.id}
          kind="issue"
          repository={s.repository}
          number={s.number}
          title={s.title}
          home={content.repository?.nameWithOwner}
          people={s.assignees}
          icon={
            <IssueStateIcon
              state={s.state === "OPEN" ? "open" : "closed"}
              reason={s.stateReason}
              className="size-3.5"
            />
          }
          remove={onRemove && { label: "Remove from sub-issues", run: () => onRemove(s) }}
        />
      ))}
    </Section>
  );
}

export function Dependencies({
  content,
  detail,
  action,
  onRemoveBlocker,
}: {
  content: ItemContent;
  detail: ItemDetail;
  action?: ReactNode;
  onRemoveBlocker?: (blocker: RelatedIssue) => void;
}) {
  const row = (r: RelatedIssue, remove?: { label: string; run: () => void }) => (
    <RelatedRow
      key={r.id}
      kind="issue"
      repository={r.repository}
      number={r.number}
      title={r.title}
      home={content.repository?.nameWithOwner}
      icon={<IssueStateIcon state={r.state === "OPEN" ? "open" : "closed"} className="size-3.5" />}
      remove={remove}
    />
  );
  return (
    <>
      {detail.blockedBy.length > 0 && (
        <Section title="Blocked by" action={action}>
          {detail.blockedBy.map((r) =>
            row(r, onRemoveBlocker && { label: "Remove blocker", run: () => onRemoveBlocker(r) }),
          )}
        </Section>
      )}
      {detail.blocking.length > 0 && (
        <Section title="Blocking">{detail.blocking.map((r) => row(r))}</Section>
      )}
    </>
  );
}

export function PullRequests({ content, detail }: { content: ItemContent; detail: ItemDetail }) {
  if (!detail.linkedPrs.length) return null;
  return (
    <Section title="Pull requests">
      {detail.linkedPrs.map((pr) => (
        <RelatedRow
          key={pr.id}
          kind="pull"
          repository={pr.repository}
          number={pr.number}
          title={pr.title}
          home={content.repository?.nameWithOwner}
          icon={<PrStateIcon size={4} state={prState(pr)} />}
        />
      ))}
    </Section>
  );
}
