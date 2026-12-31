import { z } from "zod";
import { getGitHubClient } from "@/app/lib/github/client";

const NotificationSchema = z.object({
  id: z.string(),
  unread: z.boolean(),
  reason: z.string(),
  updated_at: z.string(),
  last_read_at: z.string().nullable(),
  subject: z.object({
    title: z.string(),
    type: z.string(),
    url: z.string().nullable(),
    latest_comment_url: z.string().nullable().optional(),
  }),
  repository: z.object({ full_name: z.string(), html_url: z.string() }),
});
export type Notification = z.infer<typeof NotificationSchema>;
export type NotificationPage = {
  items: Notification[];
  hasMore: boolean;
  pollInterval: number;
};
export type NotificationFeed = {
  items: Notification[];
  /** Pages loaded so far. Polling refreshes only the first; older ones load on request. */
  pages: number;
  hasMore: boolean;
  pollInterval: number;
  /** Threads this window removed since page 1 loaded; they shift later pages up. */
  removed?: number;
  /** When the last poll was asked for; local edits to the feed leave it alone. */
  fetchedAt?: number;
};

export const NOTIFICATIONS_PER_PAGE = 50;

/**
 * Reasons GitHub counts as "participating": you were involved directly, not
 * through a watch, a team or CI. Deriving this from `reason` keeps a poll to
 * one request instead of a second `participating=true` listing.
 */
const PARTICIPATING_REASONS = new Set([
  "approval_requested",
  "assign",
  "author",
  "comment",
  "invitation",
  "manual",
  "member_feature_requested",
  "mention",
  "review_requested",
  "security_advisory_credit",
  "state_change",
]);

export function isParticipating(item: Notification): boolean {
  return PARTICIPATING_REASONS.has(item.reason);
}

/**
 * One page of the Inbox, read threads included. Page 1 is what polling asks
 * for; the client sends it conditionally (If-None-Match / If-Modified-Since),
 * so an unchanged Inbox costs one free 304.
 */
export async function fetchNotificationPage(
  page: number,
  signal?: AbortSignal,
): Promise<NotificationPage> {
  const response = await getGitHubClient().request("GET /notifications", {
    all: true,
    per_page: NOTIFICATIONS_PER_PAGE,
    page,
    request: { signal },
  });
  const seconds = Number(response.headers["x-poll-interval"]);
  return {
    items: z.array(NotificationSchema).parse(response.data),
    hasMore: !!response.headers.link?.includes('rel="next"'),
    pollInterval: Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : 60_000,
  };
}

/**
 * Fold a fresh first page into what's loaded. Older pages stay, minus any
 * thread the new page now holds; threads newer than the page's oldest row
 * but missing from it were removed (Done elsewhere), so they go too.
 */
export function mergeFirstPage(
  first: NotificationPage,
  previous?: NotificationFeed,
): NotificationFeed {
  const fresh = { ...first, pages: 1 };
  if (!previous || previous.pages <= 1 || !first.hasMore) return fresh;
  const ids = new Set(first.items.map((item) => item.id));
  const oldest = first.items.at(-1)?.updated_at ?? "";
  const tail = previous.items.filter((item) => !ids.has(item.id) && item.updated_at <= oldest);
  return {
    items: [...first.items, ...tail],
    pages: previous.pages,
    hasMore: previous.hasMore,
    pollInterval: first.pollInterval,
    ...(previous.removed ? { removed: previous.removed } : {}),
  };
}

/**
 * The page that holds the first thread we don't have. Every 50 threads marked
 * Done pull the rest of the list up by one page, so asking for `pages + 1`
 * would skip some; asking a page early only repeats rows appendPage drops.
 */
export function nextNotificationPage(feed: NotificationFeed): number {
  return Math.max(1, feed.pages + 1 - Math.ceil((feed.removed ?? 0) / NOTIFICATIONS_PER_PAGE));
}

/** Append the next page; threads shift between pages as they update, so dedupe. */
export function appendPage(feed: NotificationFeed, next: NotificationPage): NotificationFeed {
  const ids = new Set(feed.items.map((item) => item.id));
  return {
    ...feed,
    items: [...feed.items, ...next.items.filter((item) => !ids.has(item.id))],
    pages: feed.pages + 1,
    hasMore: next.hasMore,
  };
}

/** Only supported app routes are internal; all other subjects stay on GitHub. */
export function notificationHref(item: Notification): string | null {
  if (!item.subject.url) return null;
  let url: URL;
  try {
    url = new URL(item.subject.url);
  } catch {
    return null;
  }
  if (url.origin !== "https://api.github.com") return null;
  const match = /^\/repos\/([^/]+)\/([^/]+)\/(issues|pulls|commits)\/([^/]+)$/.exec(url.pathname);
  if (!match) return null;
  const [, owner, repo, kind, id] = match;
  return `/${owner}/${repo}/${kind === "pulls" ? "pull" : kind === "commits" ? "commit" : "issues"}/${id}`;
}

/** `#issuecomment-1` for the newest comment, so opening a thread lands on what's new. */
export function latestCommentHash(item: Notification): string {
  const match = /\/(issues|pulls)?\/?comments\/(\d+)$/.exec(item.subject.latest_comment_url ?? "");
  if (!match) return "";
  const prefix =
    match[1] === "issues"
      ? "issuecomment-"
      : match[1] === "pulls"
        ? "discussion_r"
        : "commitcomment-";
  return `#${prefix}${match[2]}`;
}

/** "CI workflow run failed for main branch", as GitHub titles CI notifications. */
export function parseCheckSuiteTitle(
  title: string,
): { workflow: string; outcome: string; branch: string } | null {
  const match = /^(.+) workflow run,?(?: Attempt #\d+)? (.+?) for (.+) branch$/i.exec(title);
  return match ? { workflow: match[1]!, outcome: match[2]!, branch: match[3]! } : null;
}

/** The issue, pull request or discussion number, when the subject has one. */
export function notificationNumber(item: Notification): number | null {
  const match = /\/(?:issues|pulls|discussions)\/(\d+)$/.exec(item.subject.url ?? "");
  return match ? Number(match[1]) : null;
}

/** REST release id. GitHub links releases by id, but pages go by tag. */
export function notificationReleaseId(item: Notification): string | null {
  return /\/releases\/(\d+)$/.exec(item.subject.url ?? "")?.[1] ?? null;
}

/**
 * Where a row goes. `internal` pages open in GitHut; the rest (discussions,
 * security alerts, invitations) have no page here and open on github.com.
 */
export function notificationTarget(
  item: Notification,
  releaseTag?: string,
): { href: string; internal: boolean } {
  const page = notificationHref(item);
  if (page) return { href: page + latestCommentHash(item), internal: true };
  const repo = item.repository.full_name;
  if (item.subject.type === "Release")
    return {
      href: releaseTag
        ? `/${repo}/releases/tag/${encodeURIComponent(releaseTag)}`
        : `/${repo}/releases`,
      internal: true,
    };
  if (item.subject.type === "CheckSuite" || item.subject.type === "WorkflowRun") {
    const branch = parseCheckSuiteTitle(item.subject.title)?.branch;
    return {
      href: `/${repo}/actions${branch ? `?${new URLSearchParams({ branch })}` : ""}`,
      internal: true,
    };
  }
  return { href: notificationGitHubHref(item), internal: false };
}

const GITHUB_PAGES: Record<string, string> = {
  RepositoryAdvisory: "security/advisories",
  RepositoryVulnerabilityAlert: "security/dependabot",
  RepositoryDependabotAlertsThread: "security/dependabot",
  RepositoryInvitation: "invitations",
  CheckSuite: "actions",
  WorkflowRun: "actions",
  Release: "releases",
  Discussion: "discussions",
};

export function notificationGitHubHref(item: Notification): string {
  const href = notificationHref(item);
  if (href) return `https://github.com${href}${latestCommentHash(item)}`;
  const repo = item.repository.full_name;
  if (item.subject.type === "Discussion" && notificationNumber(item) != null)
    return `https://github.com/${repo}/discussions/${notificationNumber(item)}`;
  const page = GITHUB_PAGES[item.subject.type];
  if (page) return `https://github.com/${repo}/${page}`;
  // The filtered GitHub Inbox can open notification kinds this client cannot render.
  return `https://github.com/notifications?query=${encodeURIComponent(`repo:${repo}`)}`;
}

export function notificationPageKey(href: string): string {
  const pathname = href.split(/[?#]/)[0] ?? href;
  return pathname
    .replace(/\/(pr|review)\/(\d+)(?:\/.*)?$/, "/pull/$2")
    .replace(/\/(pull|issues)\/(\d+)(?:\/.*)?$/, "/$1/$2")
    .toLowerCase();
}
