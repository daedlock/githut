import { Link, useRouterState } from "@tanstack/react-router";
import { CheckCircle2, FileDiff, GitCommit, MessageSquare } from "lucide-react";
import { ChangeStatsBadge } from "@/app/components/code";
import { SubTabs } from "@/app/components/ui/SubTabs";

export type PrSubTabsProps = {
  owner: string;
  repo: string;
  number: number;
  counts: {
    conversation?: number;
    commits?: number;
    checks?: number;
    files?: number;
  };
  changeStats?: {
    additions: number;
    deletions: number;
  };
};

export type PrSubTabKey = "conversation" | "commits" | "checks" | "files";

export function getActivePrSubTab(
  pathname: string,
  owner: string,
  repo: string,
  number: number,
): PrSubTabKey | null {
  const base = `/${owner}/${repo}/pull/${number}`;
  if (pathname === `${base}/commits` || pathname.startsWith(`${base}/commits/`)) return "commits";
  if (pathname === `${base}/checks` || pathname.startsWith(`${base}/checks/`)) return "checks";
  const review = `/${owner}/${repo}/pr/${number}`;
  if (pathname === review || pathname.startsWith(`${review}/`)) return "files";
  if (pathname === base || pathname === `${base}/`) return "conversation";
  return null;
}

export function PrSubTabs({ owner, repo, number, counts, changeStats }: PrSubTabsProps) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const base = `/${owner}/${repo}/pull/${number}`;
  const activeTab = getActivePrSubTab(pathname, owner, repo, number);

  const tabs = [
    {
      key: "conversation" as const,
      to: `${base}`,
      label: "Conversation",
      icon: MessageSquare,
      count: counts.conversation,
    },
    {
      key: "commits" as const,
      to: `${base}/commits`,
      label: "Commits",
      icon: GitCommit,
      count: counts.commits,
    },
    {
      key: "checks" as const,
      to: `${base}/checks`,
      label: "Checks",
      icon: CheckCircle2,
      count: counts.checks,
    },
    {
      key: "files" as const,
      to: `/${owner}/${repo}/pr/${number}`,
      label: "Files changed",
      icon: FileDiff,
      count: counts.files,
    },
  ];

  return (
    <SubTabs
      label="Pull request sections"
      tabs={tabs.map((t) => ({
        key: t.key,
        label: t.label,
        icon: t.icon,
        count: t.count,
        active: activeTab === t.key,
        link: (children, className) => (
          <Link
            to={t.to}
            className={className}
            aria-current={activeTab === t.key ? "page" : undefined}
          >
            {children}
          </Link>
        ),
      }))}
      end={
        changeStats ? (
          <span className="hidden @3xl/pane:flex">
            <ChangeStatsBadge additions={changeStats.additions} deletions={changeStats.deletions} />
          </span>
        ) : undefined
      }
    />
  );
}
