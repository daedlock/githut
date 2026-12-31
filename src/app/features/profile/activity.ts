import {
  CircleCheck,
  CircleDot,
  GitCommitHorizontal,
  GitFork,
  GitMerge,
  GitPullRequest,
  GitPullRequestClosed,
  type LucideIcon,
  MessageSquare,
  Plus,
  Rocket,
  Star,
} from "lucide-react";
import type { GitHubEvent } from "./schemas";

export type ActivityItem = {
  id: string;
  icon: LucideIcon;
  tone: string;
  verb: string;
  /** What it happened to: `react#12`, a tag, or the repository. */
  target: string;
  title: string | null;
  repo: string;
  href: string;
  iso: string;
};

type Json = Record<string, unknown>;
const obj = (value: unknown): Json => (value && typeof value === "object" ? (value as Json) : {});
const str = (value: unknown): string | null => (typeof value === "string" && value ? value : null);
const num = (value: unknown): number | null => (typeof value === "number" ? value : null);
const encodePath = (path: string) => path.split("/").map(encodeURIComponent).join("/");

/** One line per event worth a line; the rest (deletions, wiki edits, …) is null. */
export function describeEvent(event: GitHubEvent): ActivityItem | null {
  if (!event.repo || !event.created_at) return null;
  const base = `/${event.repo.name}`;
  const name = event.repo.name.split("/")[1];
  if (!name) return null;
  const payload = obj(event.payload);
  const action = str(payload.action);
  const item = (
    icon: LucideIcon,
    tone: string,
    verb: string,
    path = "",
    target = name,
    title: string | null = null,
  ): ActivityItem => ({
    id: event.id,
    icon,
    tone,
    verb,
    target,
    title,
    repo: event.repo!.name,
    href: base + path,
    iso: event.created_at!,
  });
  const muted = "text-muted-foreground";

  switch (event.type) {
    case "PushEvent": {
      const head = str(payload.head);
      const branch = str(payload.ref)?.replace(/^refs\/heads\//, "") ?? null;
      return item(
        GitCommitHorizontal,
        muted,
        "Pushed to",
        head ? `/commit/${head}` : "/commits",
        name,
        branch,
      );
    }
    case "PullRequestEvent": {
      const pr = obj(payload.pull_request);
      const number = num(payload.number) ?? num(pr.number);
      if (!number) return null;
      const merged = action === "merged" || (action === "closed" && pr.merged === true);
      const about = [`/pull/${number}`, `${name}#${number}`, str(pr.title)] as const;
      if (merged) return item(GitMerge, "text-[var(--color-pr-merged)]", "Merged", ...about);
      if (action === "closed")
        return item(GitPullRequestClosed, "text-destructive", "Closed", ...about);
      if (action === "opened" || action === "reopened")
        return item(
          GitPullRequest,
          "text-[var(--color-success)]",
          action === "opened" ? "Opened" : "Reopened",
          ...about,
        );
      return null;
    }
    case "IssuesEvent": {
      const issue = obj(payload.issue);
      const number = num(issue.number);
      if (!number) return null;
      const about = [`/issues/${number}`, `${name}#${number}`, str(issue.title)] as const;
      if (action === "closed") return item(CircleCheck, muted, "Closed", ...about);
      if (action === "opened" || action === "reopened")
        return item(
          CircleDot,
          "text-[var(--color-success)]",
          action === "opened" ? "Opened" : "Reopened",
          ...about,
        );
      return null;
    }
    case "IssueCommentEvent": {
      const issue = obj(payload.issue);
      const number = num(issue.number);
      const comment = num(obj(payload.comment).id);
      if (!number) return null;
      return item(
        MessageSquare,
        muted,
        "Commented on",
        `/${issue.pull_request ? "pull" : "issues"}/${number}${comment ? `#issuecomment-${comment}` : ""}`,
        `${name}#${number}`,
        str(issue.title),
      );
    }
    case "PullRequestReviewEvent":
    case "PullRequestReviewCommentEvent": {
      const pr = obj(payload.pull_request);
      const number = num(pr.number);
      if (!number) return null;
      return item(
        MessageSquare,
        muted,
        "Reviewed",
        `/pull/${number}`,
        `${name}#${number}`,
        str(pr.title),
      );
    }
    case "CommitCommentEvent": {
      const sha = str(obj(payload.comment).commit_id);
      return sha
        ? item(MessageSquare, muted, "Commented on", `/commit/${sha}`, name, sha.slice(0, 7))
        : null;
    }
    case "ReleaseEvent": {
      const release = obj(payload.release);
      const tag = str(release.tag_name);
      return tag
        ? item(
            Rocket,
            muted,
            "Released",
            `/releases/tag/${encodeURIComponent(tag)}`,
            name,
            str(release.name) ?? tag,
          )
        : null;
    }
    case "CreateEvent": {
      const ref = str(payload.ref);
      const kind = str(payload.ref_type);
      if (kind === "branch" && ref)
        return item(Plus, muted, "Created a branch in", `/tree/${encodePath(ref)}`, name, ref);
      if (kind === "tag" && ref)
        return item(Plus, muted, "Tagged", `/releases/tag/${encodeURIComponent(ref)}`, name, ref);
      return item(Plus, muted, "Created");
    }
    case "ForkEvent":
      return item(GitFork, muted, "Forked");
    case "WatchEvent":
      return item(Star, muted, "Starred");
    default:
      return null;
  }
}

/** The latest lines. Several pushes or comments in a row on one thing are one line. */
export function latestActivity(events: GitHubEvent[], max: number): ActivityItem[] {
  const items: ActivityItem[] = [];
  for (const event of events) {
    if (items.length >= max) break;
    const item = describeEvent(event);
    const last = items.at(-1);
    if (!item) continue;
    if (
      last &&
      last.verb === item.verb &&
      last.target === item.target &&
      last.repo === item.repo &&
      last.title === item.title
    )
      continue;
    items.push(item);
  }
  return items;
}
