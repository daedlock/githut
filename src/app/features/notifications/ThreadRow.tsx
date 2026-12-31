import { Link } from "@tanstack/react-router";
import {
  Bell,
  CheckCircle2,
  CircleCheck,
  CircleDot,
  CircleX,
  GitCommitHorizontal,
  GitPullRequest,
  type LucideIcon,
  Mail,
  MessageCircleQuestion,
  MessagesSquare,
  ShieldAlert,
  Tag,
} from "lucide-react";
import type { ReactNode } from "react";
import { RepoMark } from "@/app/components/shell/RepoMark";
import { IssueStateIcon } from "@/app/features/issues/components/IssueStateIcon";
import { PrStateIcon } from "@/app/features/pulls/components/PrStatePill";
import { cn } from "@/app/lib/cn";
import { formatRelativeTime } from "@/app/lib/time";
import {
  type Notification,
  notificationNumber,
  notificationTarget,
  parseCheckSuiteTitle,
} from "./api";
import { reasonLabel } from "./filters";
import { type SubjectInfo, useSubjectInfo } from "./subjects";

const SUBJECT_ICONS: Record<string, { icon: LucideIcon; label: string }> = {
  PullRequest: { icon: GitPullRequest, label: "Pull request" },
  Issue: { icon: CircleDot, label: "Issue" },
  Release: { icon: Tag, label: "Release" },
  Discussion: { icon: MessagesSquare, label: "Discussion" },
  Commit: { icon: GitCommitHorizontal, label: "Commit" },
  CheckSuite: { icon: CheckCircle2, label: "CI run" },
  WorkflowRun: { icon: CheckCircle2, label: "CI run" },
  RepositoryInvitation: { icon: Mail, label: "Invitation" },
  RepositoryAdvisory: { icon: ShieldAlert, label: "Security advisory" },
  RepositoryVulnerabilityAlert: { icon: ShieldAlert, label: "Security alert" },
  RepositoryDependabotAlertsThread: { icon: ShieldAlert, label: "Dependabot alert" },
};

function SubjectIcon({ item, info }: { item: Notification; info: SubjectInfo | null | undefined }) {
  if (info?.kind === "pull") return <PrStateIcon state={info.state} />;
  if (info?.kind === "issue") return <IssueStateIcon state={info.state} reason={info.reason} />;
  if (info?.kind === "discussion" && info.state !== "open") {
    const answered = info.state === "answered";
    const Icon = answered ? MessageCircleQuestion : MessagesSquare;
    return (
      <Icon
        aria-label={answered ? "Answered discussion" : "Closed discussion"}
        className={cn("size-4", answered ? "text-(--color-success)" : "text-(--color-fg-faint)")}
      />
    );
  }
  const outcome = parseCheckSuiteTitle(item.subject.title)?.outcome;
  if (outcome?.startsWith("failed"))
    return <CircleX aria-label="CI run failed" className="size-4 text-destructive" />;
  if (outcome?.startsWith("succeeded"))
    return <CircleCheck aria-label="CI run succeeded" className="size-4 text-(--color-success)" />;
  const { icon: Icon, label } = SUBJECT_ICONS[item.subject.type] ?? {
    icon: Bell,
    label: item.subject.type,
  };
  return <Icon aria-label={label} className="size-4 text-muted-foreground" />;
}

/**
 * One notification: what it is and its state, the title, then where it's from.
 * Why you got it and when sit in their own columns on wide panes, and give way
 * to the row's actions on hover or focus; narrow panes fold them into the
 * second line.
 */
export function ThreadRow({
  item,
  unread = false,
  note,
  time = item.updated_at,
  actions,
  onOpen,
  className,
}: {
  item: Notification;
  unread?: boolean;
  /** Extra state for the second line, e.g. "Unread on this device". */
  note?: ReactNode;
  time?: string;
  actions: ReactNode;
  onOpen: () => void;
  className?: string;
}) {
  const info = useSubjectInfo(item);
  const target = notificationTarget(item, info?.kind === "release" ? info.tag : undefined);
  const number = notificationNumber(item);
  const reason = reasonLabel(item.reason);
  const when = <time dateTime={time}>{formatRelativeTime(time)}</time>;
  const content = (
    <>
      <span className="mt-0.5 shrink-0">
        <SubjectIcon item={item} info={info} />
      </span>
      <span className="min-w-0 flex-1">
        <span
          className={cn(
            "line-clamp-2 text-body @3xl/pane:line-clamp-1",
            unread ? "font-[475] text-foreground" : "text-muted-foreground",
          )}
        >
          {item.subject.title}
        </span>
        <span className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-ui text-muted-foreground">
          <span className="flex min-w-0 items-center gap-1.5">
            <RepoMark repo={item.repository.full_name} />
            <span className="truncate font-mono">
              {item.repository.full_name}
              {number != null && `#${number}`}
            </span>
          </span>
          <span className="@3xl/pane:hidden">{reason}</span>
          <span className="@3xl/pane:hidden">{when}</span>
          {note}
        </span>
      </span>
      <span
        className={cn(
          "hidden w-72 shrink-0 items-center justify-end gap-4 pt-0.5 text-ui text-muted-foreground @3xl/pane:flex",
          "group-focus-within/bulk:invisible group-hover/bulk:invisible [@media(hover:none)]:pr-9",
        )}
      >
        <span className="truncate">{reason}</span>
        <span className="w-20 shrink-0 text-right tabular-nums">{when}</span>
      </span>
    </>
  );
  const linkProps = {
    "data-keyboard-list-item": true,
    onClick: onOpen,
    className:
      "flex min-w-0 flex-1 items-start gap-3 rounded-lg py-2.5 pr-3 outline-none focus-visible:ring-1 focus-visible:ring-ring [@media(hover:none)]:pr-10 @3xl/pane:pr-4",
  };
  return (
    <div className={cn("group/bulk relative flex items-center rounded-lg", className)}>
      {target.internal ? (
        <InternalLink href={target.href} {...linkProps}>
          {content}
        </InternalLink>
      ) : (
        <a href={target.href} target="_blank" rel="noreferrer" {...linkProps}>
          {content}
        </a>
      )}
      <div
        className={cn(
          "absolute top-1/2 right-2 z-20 flex -translate-y-1/2 items-center gap-0.5 rounded-lg",
          // Over the title on narrow panes, so it carries the row's surface.
          "bg-muted group-data-selected/bulk:bg-accent",
          "opacity-0 group-focus-within/bulk:opacity-100 group-hover/bulk:opacity-100 has-data-[state=open]:opacity-100",
          "[@media(hover:none)]:bg-transparent [@media(hover:none)]:opacity-100",
        )}
      >
        {actions}
      </div>
    </div>
  );
}

/** A `<Link>` from a finished href: the router wants its search and hash apart. */
function InternalLink({
  href,
  children,
  ...props
}: {
  href: string;
  children: ReactNode;
  onClick: () => void;
  className: string;
}) {
  const url = new URL(href, "https://githut.invalid");
  return (
    <Link
      to={url.pathname}
      search={Object.fromEntries(url.searchParams) as never}
      hash={url.hash.slice(1) || undefined}
      {...props}
    >
      {children}
    </Link>
  );
}
