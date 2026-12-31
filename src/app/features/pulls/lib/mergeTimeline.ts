import type { ReviewThread } from "@/app/features/pulls/review/threads";
import type { IssueCommentOnPr, Review, TimelineEvent } from "@/app/features/pulls/schemas";

// ─── Merged-timeline feed ──────────────────────────────────────────────────
//
// GitHub's conversation view interleaves three data sources:
//   1) Timeline events (assignments, label changes, refs, etc.) from
//      /issues/{n}/timeline
//   2) Issue comments (free-form markdown) from /issues/{n}/comments
//   3) Reviews (approve / request-changes / commented) from
//      /pulls/{n}/reviews — fetched separately because the timeline's
//      "reviewed" event uses event-level ids that don't always match the
//      review's own id, and PENDING reviews never surface in the timeline.
//
// We drop "commented" and "reviewed" entries from the timeline (they're
// duplicates of /comments and /reviews respectively) and inject the
// authoritative records from those endpoints instead.

// GitHub hides these from the conversation too.
const NOISE = new Set(["commented", "reviewed", "mentioned", "subscribed", "unsubscribed"]);

type TimelineCommit = {
  sha: string;
  commit: {
    author: { name?: string; date: string };
    committer?: { date: string };
    message: string;
  };
  author: { login: string; avatar_url: string; html_url?: string } | null;
};

export type TimelineEventFeedItem = {
  kind: "event";
  at: string;
  /** Who wrote a commit whose email belongs to no GitHub account. */
  authorName?: string;
} & TimelineEvent;
export type CommitGroupItem = { kind: "commitGroup"; at: string; commits: TimelineEventFeedItem[] };

export type FeedItem =
  | TimelineEventFeedItem
  | ({ kind: "comment"; at: string } & IssueCommentOnPr)
  | { kind: "review"; at: string; review: Review }
  | { kind: "thread"; at: string; thread: ReviewThread }
  | CommitGroupItem;

function eventKey(event: TimelineEvent): string | null {
  if (event.event === "committed") {
    const sha = event.sha ?? event.commit_id;
    return sha ? `committed:${sha}` : null;
  }
  if (event.event === "referenced" || event.event === "cross-referenced") {
    const issue = event.source?.issue;
    const ref = issue?.html_url ?? issue?.number ?? event.commit_id;
    return ref ? `reference:${ref}` : null;
  }
  return event.id != null ? `${event.event}:${event.id}` : null;
}

function commitToEvent(commit: TimelineCommit): TimelineEvent & { created_at: string } {
  return {
    event: "committed",
    // A rebase keeps the author date, which can be older than the pull request.
    created_at: commit.commit.committer?.date ?? commit.commit.author.date,
    sha: commit.sha,
    commit_id: commit.sha,
    message: commit.commit.message,
    actor: commit.author
      ? {
          login: commit.author.login,
          avatar_url: commit.author.avatar_url,
          html_url: commit.author.html_url,
        }
      : undefined,
  };
}

export function mergeTimeline(
  events: TimelineEvent[],
  comments: IssueCommentOnPr[],
  reviews: Review[] = [],
  commits: TimelineCommit[] = [],
  threads: ReviewThread[] = [],
): FeedItem[] {
  const out: FeedItem[] = [];
  const seenEvents = new Set<string>();

  // Merging also closes; one row says both.
  const mergedAt = events.find((e) => e.event === "merged")?.created_at;

  for (const e of events) {
    // The commits endpoint has the author; the timeline's own entry has only a name.
    if (NOISE.has(e.event) || e.event === "committed") continue;
    const at = e.created_at ?? e.submitted_at ?? "";
    if (e.event === "closed" && mergedAt && isWithin(at, mergedAt, 5_000)) continue;
    if (!at) continue;
    const key = eventKey(e);
    if (key && seenEvents.has(key)) continue;
    if (key) seenEvents.add(key);
    out.push({ kind: "event", at, ...e });
  }

  for (const commit of commits) {
    const event = commitToEvent(commit);
    const key = eventKey(event);
    if (key && seenEvents.has(key)) continue;
    if (key) seenEvents.add(key);
    out.push({
      kind: "event",
      at: event.created_at,
      authorName: commit.commit.author.name,
      ...event,
    });
  }

  for (const c of comments) {
    out.push({ kind: "comment", at: c.created_at, ...c });
  }

  for (const r of reviews) {
    // Skip pending drafts (only visible to author until submitted).
    if (r.state === "PENDING") continue;
    const at = r.submitted_at ?? "";
    if (!at) continue;
    out.push({ kind: "review", at, review: r });
  }

  for (const thread of threads) out.push({ kind: "thread", at: thread.root.created_at, thread });

  out.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
  return groupConsecutiveCommits(out);
}

function isWithin(a: string, b: string, ms: number): boolean {
  return Math.abs(Date.parse(a) - Date.parse(b)) <= ms;
}

function isCommitEvent(item: FeedItem): item is TimelineEventFeedItem {
  return item.kind === "event" && item.event === "committed";
}

function groupConsecutiveCommits(items: FeedItem[]): FeedItem[] {
  const grouped: FeedItem[] = [];
  let i = 0;

  while (i < items.length) {
    const item = items[i];
    if (!item || !isCommitEvent(item)) {
      if (item) grouped.push(item);
      i++;
      continue;
    }

    const commits: TimelineEventFeedItem[] = [];
    while (i < items.length && isCommitEvent(items[i]!)) {
      commits.push(items[i]! as TimelineEventFeedItem);
      i++;
    }

    if (commits.length === 1) {
      grouped.push(commits[0]!);
    } else {
      grouped.push({ kind: "commitGroup", at: commits[0]!.at, commits });
    }
  }

  return grouped;
}

/** Each review's threads, by review id. `loose` belong to a review GitHub no longer lists. */
export function threadsByReview(threads: ReviewThread[], reviews: Review[]) {
  const known = new Set(reviews.map((review) => review.id));
  const byReview = new Map<number, ReviewThread[]>();
  const loose: ReviewThread[] = [];
  for (const thread of threads) {
    const id = thread.root.pull_request_review_id;
    if (id == null || !known.has(id)) loose.push(thread);
    else byReview.set(id, [...(byReview.get(id) ?? []), thread]);
  }
  return { byReview, loose };
}

/** A comment-only review whose replies already show under their own threads. */
export function isReplyOnlyReview(review: Review, threads: number): boolean {
  return review.state === "COMMENTED" && !review.body?.trim() && threads === 0;
}
