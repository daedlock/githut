import { Trash2 } from "lucide-react";
import { memo, useMemo } from "react";
import { toast } from "sonner";
import type { DiffReviewHooks, FileReview } from "@/app/components/code/DiffView";
import { GithubMarkdown } from "@/app/components/GithubMarkdown";
import { Badge } from "@/app/components/ui/badge";
import { CommentCardDisplay } from "@/app/components/ui/CommentCard";
import { DropdownMenuItem } from "@/app/components/ui/dropdown-menu";
import { InlineComposer } from "@/app/features/pulls/components/InlineComposer";
import { InlineThread } from "@/app/features/pulls/components/InlineThread";
import {
  type ActiveComposer,
  composerSlot,
  type PendingComment,
  useReviewStore,
} from "@/app/features/pulls/stores/review";
import { draftKey, draftPage, useDraftsStore } from "@/app/stores/drafts";
import { fileLines, useReviewPage } from "./context";
import { insertSuggestion } from "./suggestions";
import {
  type DiffSide,
  describeLines,
  type LineAnchor,
  lineKey,
  linesInAnchor,
  placeThreads,
  type ReviewThread,
} from "./threads";

/**
 * Threads, pending comments and comment boxes on the diff. The diff asks for
 * one set of hooks per file; everything that changes comes through the page
 * context and the review store, so the hooks themselves never do.
 */

type Composer = NonNullable<ActiveComposer>;

/**
 * Every box opened since load, by draft key. A box left open with text in it
 * is known only by its draft, which holds its last line but not its first.
 */
const opened = new Map<string, Composer>();

function useFilePending(path: string): PendingComment[] {
  const { owner, repo, number } = useReviewPage();
  const all = useReviewStore((s) => s.pendingByPr[draftPage(owner, repo, number)]);
  return useMemo(() => (all ?? []).filter((c) => c.path === path), [all, path]);
}

/** Boxes on a file: the open one, and any other still holding text. */
function useFileComposers(path: string): Composer[] {
  const { owner, repo, number } = useReviewPage();
  const page = draftPage(owner, repo, number);
  const active = useReviewStore((s) => {
    const c = s.composerByPr[page];
    return c?.path === path ? c : null;
  });
  const prefix = draftKey(page, `inline:${path}:`);
  // A string, so typing in a box doesn't redraw the diff around it.
  const slots = useDraftsStore((s) =>
    Object.keys(s.drafts)
      .filter((k) => k.startsWith(prefix))
      .sort()
      .join("\n"),
  );
  return useMemo(() => {
    const bySlot = new Map<string, Composer>();
    for (const key of slots ? slots.split("\n") : []) {
      const [side, line] = key.slice(prefix.length).split(":");
      const fallback: Composer =
        side === "FILE"
          ? { path, side: "RIGHT", line: 0, subjectType: "file" }
          : { path, side: side as DiffSide, line: Number(line) };
      bySlot.set(key, opened.get(key) ?? fallback);
    }
    if (active) bySlot.set(draftKey(page, composerSlot(active)), active);
    return [...bySlot.values()];
  }, [slots, prefix, active, page, path]);
}

const NO_THREADS: ReviewThread[] = [];

/** Whether something anchored to these lines can sit under them. */
function onLine(
  c: { side: DiffSide; line: number; subjectType?: string; stale?: boolean; commitId?: string },
  shown: ReadonlyMap<string, number>,
  sides: { LEFT: boolean; RIGHT: boolean },
  headSha: string,
): boolean {
  return (
    c.subjectType !== "file" &&
    !c.stale &&
    // Its line numbers belong to an older head until they are carried over.
    (c.commitId == null || c.commitId === headSha) &&
    sides[c.side] &&
    shown.has(lineKey(c.side, c.line))
  );
}

function useFileReview(path: string, shown: ReadonlyMap<string, number>): FileReview {
  const { threads, sides, commenting, file, pr, owner, repo, number } = useReviewPage();
  const pending = useFilePending(path);
  const composers = useFileComposers(path);
  const active = useReviewStore((s) => s.composerByPr[draftPage(owner, repo, number)]);
  const head = pr.head.sha;
  const lines = useMemo(() => {
    const out = new Set(placeThreads(threads.get(path) ?? [], shown, sides).byLine.keys());
    for (const c of [...pending, ...composers])
      if (onLine(c, shown, sides, head)) out.add(lineKey(c.side, c.line));
    return out;
  }, [threads, path, shown, sides, pending, composers, head]);
  const allowed = commenting ? fileLines(file(path)).lines : null;
  return useMemo(
    () => ({
      lines,
      highlight:
        active?.path === path && onLine(active, shown, sides, head) ? (active as LineAnchor) : null,
      canComment: allowed
        ? (side, line) => sides[side] && allowed.has(lineKey(side, line))
        : undefined,
    }),
    [lines, active, path, allowed, sides, shown, head],
  );
}

const LineSection = memo(function LineSection({
  path,
  side,
  line,
}: {
  path: string;
  side: DiffSide;
  line: number;
}) {
  const { threads, pr } = useReviewPage();
  const here = (c: PendingComment | Composer) =>
    c.side === side &&
    c.line === line &&
    c.subjectType !== "file" &&
    !("stale" in c && c.stale) &&
    (c.commitId == null || c.commitId === pr.head.sha);
  const pending = useFilePending(path).filter(here);
  const composers = useFileComposers(path).filter(here);
  const list = (threads.get(path) ?? NO_THREADS).filter(
    (t) => t.anchor.kind === "line" && t.anchor.side === side && t.anchor.line === line,
  );
  return (
    <>
      {list.map((t) => (
        <Thread key={t.root.id} thread={t} />
      ))}
      {pending.map((c) => (
        <PendingCard key={c.id} comment={c} />
      ))}
      {composers.map((c) => (
        <Composer key={composerSlot(c)} composer={c} />
      ))}
    </>
  );
});

/** Top of the file: what is about the whole file, or about lines not shown. */
const FileSection = memo(function FileSection({
  path,
  shown,
}: {
  path: string;
  shown: ReadonlyMap<string, number>;
}) {
  const { threads, sides, pr } = useReviewPage();
  const list = threads.get(path) ?? NO_THREADS;
  const { onFile } = useMemo(() => placeThreads(list, shown, sides), [list, shown, sides]);
  const loose = (c: Parameters<typeof onLine>[0]) => !onLine(c, shown, sides, pr.head.sha);
  const pending = useFilePending(path).filter(loose);
  const composers = useFileComposers(path).filter(loose);
  if (onFile.length + pending.length + composers.length === 0) return null;
  return (
    <div className="flex flex-col divide-y divide-border border-b border-border">
      {onFile.map((t) => (
        <Thread key={t.root.id} thread={t} detached />
      ))}
      {pending.map((c) => (
        <PendingCard key={c.id} comment={c} detached />
      ))}
      {composers.map((c) => (
        <Composer key={composerSlot(c)} composer={c} />
      ))}
    </div>
  );
});

function Thread({ thread, detached }: { thread: ReviewThread; detached?: boolean }) {
  const { owner, repo, number } = useReviewPage();
  return (
    <InlineThread owner={owner} repo={repo} number={number} thread={thread} detached={detached} />
  );
}

export function PendingCard({
  comment,
  detached = false,
}: {
  comment: PendingComment;
  detached?: boolean;
}) {
  const { owner, repo, number, me } = useReviewPage();
  const { updatePending, removePending, addPending } = useReviewStore.getState();
  const isFile = comment.subjectType === "file";
  const range = comment.startLine != null && comment.startLine !== comment.line;
  const place = isFile
    ? "On the whole file"
    : comment.stale
      ? `Was on ${describeLines(comment)}, which changed since. It will be posted on the file.`
      : detached || range
        ? `On ${describeLines(comment)}`
        : null;

  function remove() {
    removePending(owner, repo, number, comment.id);
    const { id: _id, ...rest } = comment;
    toast("Pending comment deleted", {
      action: { label: "Undo", onClick: () => addPending(owner, repo, number, rest) },
    });
  }

  return (
    <div
      data-review-thread={comment.id}
      tabIndex={-1}
      className="diff-line-comment diff-thread py-3 pr-4 pl-4 outline-none focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-inset"
    >
      <div className="max-w-2xl">
        {place && <p className="mb-2 text-caption text-muted-foreground">{place}</p>}
        {comment.stale && comment.excerpt && (
          <pre className="mb-3 overflow-x-auto rounded-lg border border-border bg-[var(--color-code-bg)] px-3 py-1 font-mono text-code">
            {comment.excerpt}
          </pre>
        )}
        <CommentCardDisplay
          inline
          login={me?.login ?? "You"}
          avatarUrl={me?.avatar_url}
          actions={
            <Badge variant="outline" title="Only you can see this until you submit the review">
              Pending
            </Badge>
          }
          canEdit
          rawBody={comment.body}
          onSave={(body) => updatePending(owner, repo, number, comment.id, body)}
          menuItems={
            <DropdownMenuItem variant="destructive" onSelect={remove}>
              <Trash2 />
              Delete
            </DropdownMenuItem>
          }
          repoOwner={owner}
          repoName={repo}
        >
          <div className="readme-prose max-w-none [overflow-wrap:anywhere]">
            <GithubMarkdown repoContext={{ owner, repo }}>{comment.body}</GithubMarkdown>
          </div>
        </CommentCardDisplay>
      </div>
    </div>
  );
}

function Composer({ composer }: { composer: Composer }) {
  const { owner, repo, number, me, pr, file } = useReviewPage();
  const page = draftPage(owner, repo, number);
  const slot = composerSlot(composer);
  const key = draftKey(page, slot);
  const isFile = composer.subjectType === "file";
  const lines = isFile ? [] : linesInAnchor(fileLines(file(composer.path)).hunks, composer);

  function close() {
    const active = useReviewStore.getState().composerByPr[page];
    if (active && draftKey(page, composerSlot(active)) === key)
      useReviewStore.getState().closeComposer(owner, repo, number);
    opened.delete(key);
  }

  return (
    <InlineComposer
      login={me?.login ?? "ghost"}
      avatarUrl={me?.avatar_url}
      owner={owner}
      repo={repo}
      target={isFile ? "this file" : describeLines(composer)}
      onSuggest={
        // A suggestion replaces lines of the new file, so it needs some.
        composer.side === "RIGHT" && composer.startSide !== "LEFT" && lines.length > 0
          ? () => {
              const { drafts, setDraft } = useDraftsStore.getState();
              setDraft(key, insertSuggestion(drafts[key]?.body ?? "", lines));
            }
          : undefined
      }
      onSubmit={(body) => {
        useReviewStore.getState().addPending(owner, repo, number, {
          path: composer.path,
          side: composer.side,
          line: composer.line,
          startLine: composer.startLine,
          startSide: composer.startSide,
          subjectType: composer.subjectType,
          commitId: composer.commitId ?? pr.head.sha,
          baseSha: composer.baseSha ?? pr.base.sha,
          excerpt: lines.length ? lines.join("\n") : undefined,
          body,
        });
        close();
      }}
      onCancel={close}
      draftKey={key}
    />
  );
}

/** The diff's hooks for one file. Make them once per file and keep them. */
export function createFileReview({
  owner,
  repo,
  number,
  path,
  headSha,
  baseSha,
  commenting,
}: {
  owner: string;
  repo: string;
  number: number;
  path: string;
  /** The head the line numbers belong to, read when a box opens. */
  headSha: () => string;
  /** The base branch's tip, for the lines on the old side. */
  baseSha: () => string;
  commenting: boolean;
}): DiffReviewHooks {
  const page = draftPage(owner, repo, number);
  function open(composer: Composer) {
    opened.set(draftKey(page, composerSlot(composer)), composer);
    const store = useReviewStore.getState();
    store.startReview(owner, repo, number);
    store.openComposer(owner, repo, number, composer);
  }
  return {
    useFile: (shown) => useFileReview(path, shown),
    LineSection: (props) => <LineSection path={path} {...props} />,
    FileSection: (props) => <FileSection path={path} {...props} />,
    ...(commenting && {
      onAddComment: (anchor, options) => {
        const next: Composer = { path, ...anchor, commitId: headSha(), baseSha: baseSha() };
        const active = useReviewStore.getState().composerByPr[page];
        if (options?.extend && active?.path === path) {
          // The same comment on more lines: its text moves with it.
          const from = draftKey(page, composerSlot(active));
          const to = draftKey(page, composerSlot(next));
          const { drafts, setDraft, clearDraft } = useDraftsStore.getState();
          const text = drafts[from]?.body;
          if (from !== to && text && !drafts[to]) {
            setDraft(to, text);
            clearDraft(from);
          }
        }
        open(next);
      },
      onCommentFile: () =>
        open({
          path,
          side: "RIGHT",
          line: 0,
          subjectType: "file",
          commitId: headSha(),
          baseSha: baseSha(),
        }),
    }),
  };
}
