import { Link } from "@tanstack/react-router";
import {
  Ban,
  Copy,
  GitCommit,
  Link2,
  ListTree,
  Lock,
  LockOpen,
  type LucideIcon,
  MessageSquareX,
  Milestone,
  MoveRight,
  Pencil,
  Pin,
  PinOff,
  Shapes,
  SquareKanban,
  Tag,
  Unlink,
  User,
} from "lucide-react";
import { Fragment, type ReactNode } from "react";
import { Avatar } from "@/app/components/ui/avatar";
import { ProfileLink } from "@/app/components/user/ProfileLink";
import { IssueStateIcon } from "@/app/features/issues/components/IssueStateIcon";
import { LabelPill } from "@/app/features/issues/components/LabelPill";
import { RelatedItemIcon, RelatedItemLink } from "@/app/features/issues/components/RelatedItemLink";
import { reasonLabel } from "@/app/features/issues/meta";
import type { EventRow, IssueEvent, Relation } from "@/app/features/issues/timeline";
import { formatFullDate, formatRelativeTime } from "@/app/lib/time";

type Of<T extends IssueEvent["type"]> = Extract<IssueEvent, { type: T }>;
type Context = { owner: string; repo: string; actor: string | null };

/** The rest of a sentence that starts with a name; `list` goes below it. */
type Told = { icon: ReactNode; text: ReactNode; list?: ReactNode[] };

const icon = (Icon: LucideIcon) => <Icon className="size-3 text-(--color-fg-faint)" aria-hidden />;

const Strong = ({ children }: { children: ReactNode }) => (
  <span className="font-medium text-foreground">{children}</span>
);

/** "a", "a and b", "a, b and c" */
function sentence(parts: ReactNode[]): ReactNode {
  return parts.map((part, i) => (
    // Parts never move within a sentence.
    // biome-ignore lint/suspicious/noArrayIndexKey: see above.
    <Fragment key={i}>
      {i > 0 && (i === parts.length - 1 ? " and " : ", ")}
      {part}
    </Fragment>
  ));
}

function CommitLink({ sha, url }: { sha: string; url: string }) {
  const [, owner = "", repo = "", , full = sha] = new URL(url).pathname.split("/");
  return (
    <Link
      to="/$owner/$repo/commit/$sha"
      params={{ owner, repo, sha: full }}
      className="rounded-sm font-mono text-foreground underline-offset-2 outline-none hover:underline focus-visible:ring-1 focus-visible:ring-ring"
    >
      {sha}
    </Link>
  );
}

const RELATION: Record<Relation, { added: string; removed: string; icon: LucideIcon }> = {
  "sub-issue": { added: "added a sub-issue", removed: "removed a sub-issue", icon: ListTree },
  parent: { added: "added a parent issue", removed: "removed the parent issue", icon: ListTree },
  "blocked-by": {
    added: "marked this as blocked by",
    removed: "marked this as no longer blocked by",
    icon: Ban,
  },
  blocking: {
    added: "marked this as blocking",
    removed: "marked this as no longer blocking",
    icon: Ban,
  },
};
const RELATION_MANY: Record<Relation, string> = {
  "sub-issue": "sub-issues",
  parent: "parent issues",
  "blocked-by": "issues as blocking this",
  blocking: "issues as blocked by this",
};

function split<T extends { added: boolean }>(events: T[]) {
  return [events.filter((e) => e.added), events.filter((e) => !e.added)] as const;
}

function tell(row: EventRow, { owner, repo, actor }: Context): Told {
  const [first] = row.events;
  const run = row.events;
  const link = (item: Of<"referenced">["source"]) => (
    <RelatedItemLink item={item} owner={owner} repo={repo} />
  );
  const line = (item: Of<"referenced">["source"]) => (
    <span key={item.id} className="flex items-start gap-1.5">
      <RelatedItemIcon item={item} className="mt-px size-3.5" />
      <span className="min-w-0">{link(item)}</span>
    </span>
  );

  switch (first.type) {
    case "label": {
      const [added, removed] = split(run as Of<"label">[]);
      const pills = (events: Of<"label">[]) =>
        events.map((e) => (
          <Fragment key={e.id}>
            {" "}
            <LabelPill label={e.label} size="xs" className="inline-block align-middle" />
          </Fragment>
        ));
      return {
        icon: icon(Tag),
        text: (
          <>
            {added.length > 0 && <>added{pills(added)}</>}
            {added.length > 0 && removed.length > 0 && " and "}
            {removed.length > 0 && <>removed{pills(removed)}</>}
          </>
        ),
      };
    }
    case "assign": {
      const [added, removed] = split(run as Of<"assign">[]);
      const people = (events: Of<"assign">[]) =>
        sentence(
          events.map((e) =>
            e.login === actor ? (
              "themselves"
            ) : (
              <ProfileLink key={e.id} login={e.login} className="font-medium text-foreground" />
            ),
          ),
        );
      return {
        icon: icon(User),
        text: (
          <>
            {added.length > 0 && <>assigned {people(added)}</>}
            {added.length > 0 && removed.length > 0 && " and "}
            {removed.length > 0 && <>unassigned {people(removed)}</>}
          </>
        ),
      };
    }
    case "milestone":
      return {
        icon: icon(Milestone),
        text: first.added ? (
          <>
            added this to the <Strong>{first.title}</Strong> milestone
          </>
        ) : (
          <>
            removed this from the <Strong>{first.title}</Strong> milestone
          </>
        ),
      };
    case "issue-type":
      return {
        icon: icon(Shapes),
        text: !first.to ? (
          <>
            removed the <Strong>{first.from}</Strong> type
          </>
        ) : first.from ? (
          <>
            changed the type from {first.from} to <Strong>{first.to}</Strong>
          </>
        ) : (
          <>
            set the type to <Strong>{first.to}</Strong>
          </>
        ),
      };
    case "closed": {
      const reason = first.reason?.toLowerCase();
      return {
        icon: (
          <IssueStateIcon
            state="closed"
            reason={reason}
            className="size-3 text-(--color-pr-merged)"
          />
        ),
        text: (
          <>
            closed this as{" "}
            {reason === "not_planned"
              ? "not planned"
              : reason === "duplicate"
                ? "a duplicate"
                : "completed"}
            {first.duplicateOf && <> of {link(first.duplicateOf)}</>}
            {first.by && <> in {link(first.by)}</>}
            {first.commit && (
              <>
                {" "}
                in <CommitLink {...first.commit} />
              </>
            )}
          </>
        ),
      };
    }
    case "reopened":
      return { icon: <IssueStateIcon state="open" className="size-3" />, text: "reopened this" };
    case "renamed":
      return {
        icon: icon(Pencil),
        text: (
          <>
            changed the title from <span className="line-through">{first.from}</span> to{" "}
            <Strong>{first.to}</Strong>
          </>
        ),
      };
    case "referenced": {
      const events = run as Of<"referenced">[];
      const sources = [...new Map(events.map((e) => [e.source.id, e.source])).values()];
      const closes = events.every((e) => e.willClose);
      if (sources.length > 1)
        return {
          icon: icon(Link2),
          text: closes ? "linked pull requests that close this" : "mentioned this in",
          list: sources.map(line),
        };
      return {
        icon: icon(Link2),
        text: (
          <>
            {closes ? "linked a pull request that closes this:" : "mentioned this in"}{" "}
            {link(first.source)}
          </>
        ),
      };
    }
    case "commit": {
      const commits = run as Of<"commit">[];
      const told = (e: Of<"commit">) => (
        <span key={e.id} className="[overflow-wrap:anywhere]">
          <CommitLink sha={e.sha} url={e.url} /> {e.message}
        </span>
      );
      return commits.length > 1
        ? {
            icon: icon(GitCommit),
            text: `mentioned this in ${commits.length} commits`,
            list: commits.map(told),
          }
        : { icon: icon(GitCommit), text: <>mentioned this in commit {told(first)}</> };
    }
    case "linked":
      return {
        icon: icon(first.added ? Link2 : Unlink),
        text: (
          <>
            {first.added ? "linked" : "unlinked"} {link(first.source)}
          </>
        ),
      };
    case "duplicate":
      return {
        icon: icon(Copy),
        text: (
          <>
            {first.added ? "marked this as a duplicate" : "unmarked this as a duplicate"}
            {first.of && <> of {link(first.of)}</>}
          </>
        ),
      };
    case "locked":
      return {
        icon: icon(Lock),
        text: `locked the conversation${first.reason ? ` as ${reasonLabel(first.reason)}` : ""}`,
      };
    case "unlocked":
      return { icon: icon(LockOpen), text: "unlocked the conversation" };
    case "pinned":
      return {
        icon: icon(first.added ? Pin : PinOff),
        text: `${first.added ? "pinned" : "unpinned"} ${first.what === "comment" ? "a comment" : "this issue"}`,
      };
    case "transferred":
      return {
        icon: icon(MoveRight),
        text: first.from ? (
          <>
            transferred this from <Strong>{first.from}</Strong>
          </>
        ) : (
          "transferred this from another repository"
        ),
      };
    case "relation": {
      const words = RELATION[first.relation];
      const items = (run as Of<"relation">[]).map((e) => e.item);
      if (items.length > 1)
        return {
          icon: icon(words.icon),
          text: `${first.added ? "added" : "removed"} ${items.length} ${RELATION_MANY[first.relation]}`,
          list: items.map(line),
        };
      return {
        icon: icon(words.icon),
        text: (
          <>
            {first.added ? words.added : words.removed} {link(first.item)}
          </>
        ),
      };
    }
    case "project":
    case "project-status":
      return {
        icon: icon(SquareKanban),
        text: sentence(
          (run as Of<"project" | "project-status">[]).map((e) =>
            e.type === "project" ? (
              <>
                {e.added ? "added this to" : "removed this from"} <Strong>{e.project}</Strong>
              </>
            ) : e.to ? (
              <>
                moved this {e.from && `from ${e.from} `}to <Strong>{e.to}</Strong> in {e.project}
              </>
            ) : (
              <>cleared the status in {e.project}</>
            ),
          ),
        ),
      };
    case "discussion":
      return {
        icon: icon(MessageSquareX),
        text: first.url ? (
          <>
            converted this into{" "}
            <a
              href={first.url}
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium text-foreground underline-offset-2 hover:underline"
            >
              a discussion
            </a>
          </>
        ) : (
          "converted this into a discussion"
        ),
      };
    case "comment-deleted":
      return {
        icon: icon(MessageSquareX),
        text:
          first.login && first.login !== actor ? (
            <>
              deleted a comment from{" "}
              <ProfileLink login={first.login} className="font-medium text-foreground" />
            </>
          ) : (
            "deleted their comment"
          ),
      };
  }
}

/** One quiet line between comments: who did what, and when. */
export function IssueEventRow({
  row,
  owner,
  repo,
}: {
  row: EventRow;
  owner: string;
  repo: string;
}) {
  const told = tell(row, { owner, repo, actor: row.actor?.login ?? null });
  return (
    <div className="relative flex gap-2.5 px-4 py-1">
      <div className="relative z-10 flex size-6 shrink-0 items-center justify-center rounded-full bg-muted ring-2 ring-background">
        {told.icon}
      </div>
      <div className="min-w-0 flex-1 pt-0.5 text-caption leading-relaxed text-muted-foreground [overflow-wrap:anywhere]">
        {row.actor ? (
          <>
            <Avatar
              login={row.actor.login}
              avatarUrl={row.actor.avatarUrl}
              size="xs"
              className="mr-1.5 inline-flex align-[-3px]"
            />
            <ProfileLink login={row.actor.login} className="font-medium text-foreground" />
          </>
        ) : (
          <span className="font-medium text-foreground">ghost</span>
        )}{" "}
        {told.text}{" "}
        <time
          dateTime={row.at}
          title={formatFullDate(row.at)}
          className="whitespace-nowrap text-(--color-fg-faint)"
        >
          · {formatRelativeTime(row.at)}
        </time>
        {told.list && <div className="mt-1 flex flex-col gap-1">{told.list}</div>}
      </div>
    </div>
  );
}
