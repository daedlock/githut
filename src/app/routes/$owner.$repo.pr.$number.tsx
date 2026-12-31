import { useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { FileDiff as FileDiffIcon } from "lucide-react";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { z } from "zod";
import {
  DiffLayout,
  type DiffLayoutFile,
  type DiffLayoutHandle,
  type DiffReviewHooks,
  type FileStatus,
} from "@/app/components/code";
import { DiffLayoutSkeleton } from "@/app/components/code/DiffLayoutSkeleton";
import { EmptyState, ErrorState } from "@/app/components/PageState";
import { Button } from "@/app/components/ui/button";
import { InlineThread } from "@/app/features/pulls/components/InlineThread";
import {
  DiscardReviewDialog,
  PrReviewPopover,
} from "@/app/features/pulls/components/PrReviewDialog";
import { PrShellHeader } from "@/app/features/pulls/components/PrShellHeader";
import {
  prDetailQueryOptions,
  prFilesQueryOptions,
  prReviewCommentsQueryOptions,
  pullsKeys,
  useFullPr,
  usePrFiles,
  usePrReviewComments,
  usePrReviews,
  useThreadResolution,
} from "@/app/features/pulls/hooks";
import { useSuggestionBatch, useSuggestionBatchStore } from "@/app/features/pulls/review/batch";
import { CommentNav, threadStops } from "@/app/features/pulls/review/CommentNav";
import {
  type ReviewPage as Page,
  ReviewPageProvider,
  useReviewPage,
} from "@/app/features/pulls/review/context";
import {
  COMPARE_FILE_LIMIT,
  type CommitRange,
  formatRange,
  parseRange,
  useCompareFiles,
  useMergeBase,
  useSetFileViewed,
  useThreadMeta,
  useViewedFiles,
} from "@/app/features/pulls/review/data";
import { createFileReview, PendingCard } from "@/app/features/pulls/review/fileReview";
import { RangePicker } from "@/app/features/pulls/review/RangePicker";
import { CommitSuggestionsDialog } from "@/app/features/pulls/review/SuggestionBlock";
import { countComments, groupThreads } from "@/app/features/pulls/review/threads";
import { useRemapPending } from "@/app/features/pulls/review/useRemapPending";
import type { PrFile, PullRequest } from "@/app/features/pulls/schemas";
import { usePendingComments, useReviewHasDraft } from "@/app/features/pulls/stores/review";
import { useMe } from "@/app/hooks/useMe";
import { detectLang } from "@/app/lib/detectLang";
import { describeError } from "@/app/lib/github/errors";
import { draftPage } from "@/app/stores/drafts";

// ─── Files tab ─────────────────────────────────────────────────────────────
//
// The pull request's diff and the review on it. The shell header scrolls away
// and leaves the top to the diff's own toolbar. `range` narrows the diff to
// some of the commits.

export const Route = createFileRoute("/$owner/$repo/pr/$number")({
  parseParams: (raw) => ({ number: Number(raw.number) }),
  validateSearch: z.object({ range: z.string().optional().catch(undefined) }),
  loader: ({ context, params }) => {
    const { owner, repo, number } = params;
    if (!Number.isFinite(number)) return;
    const qc = context.queryClient;
    void qc.prefetchQuery(prDetailQueryOptions(owner, repo, number));
    void qc.prefetchQuery(prFilesQueryOptions(owner, repo, number));
    void qc.prefetchQuery(prReviewCommentsQueryOptions(owner, repo, number));
  },
  component: FilesPage,
});

function FilesPage() {
  const { owner, repo, number } = Route.useParams();
  const valid = Number.isSafeInteger(number) && number > 0;
  const prQuery = useFullPr(owner, repo, number);
  const pr = prQuery.data;

  if (!valid || (prQuery.isError && !pr))
    return (
      <ErrorState
        title={valid ? `Couldn't load pull request #${number}` : "That isn't a pull request number"}
        error={valid ? prQuery.error : undefined}
        onRetry={valid ? () => void prQuery.refetch() : undefined}
        className="py-20"
      />
    );
  return (
    <div className="flex min-h-full flex-col bg-background">
      {/* A box of its own, so the shell's sticky tabs leave with it. */}
      <div>
        <PrShellHeader owner={owner} repo={repo} number={number} />
      </div>
      {pr ? (
        // A move to another pull request must not carry this one's state along.
        <Review key={`${owner}/${repo}/${number}`} owner={owner} repo={repo} pr={pr} />
      ) : (
        <DiffLayoutSkeleton review sidebar />
      )}
    </div>
  );
}

function Review({ owner, repo, pr }: { owner: string; repo: string; pr: PullRequest }) {
  const { number } = pr;
  const head = pr.head.sha;
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const queryClient = useQueryClient();
  const container = useRef<HTMLDivElement>(null);
  const layout = useRef<DiffLayoutHandle>(null);

  const range = useMemo(() => parseRange(search.range), [search.range]);
  const setRange = useCallback(
    (next: CommitRange | null) =>
      void navigate({ search: next ? { range: formatRange(next) } : {}, resetScroll: false }),
    [navigate],
  );

  const me = useMe().data;
  const filesQuery = usePrFiles(owner, repo, number);
  const comparison = useCompareFiles(owner, repo, range);
  const mergeBase = useMergeBase(owner, repo, pr.base.sha, head).data;
  const comments = usePrReviewComments(owner, repo, number);
  const meta = useThreadMeta(owner, repo, number).data;
  const resolution = useThreadResolution(owner, repo, number).data;
  const reviews = usePrReviews(owner, repo, number).data;
  const viewedQuery = useViewedFiles(owner, repo, number);
  const setViewed = useSetFileViewed(owner, repo, number, pr.node_id).mutate;
  const pending = usePendingComments(owner, repo, number);
  const remap = useRemapPending(owner, repo, number, head, pr.base.sha);

  // A push: the diff and the lines threads sit on are those of the old head,
  // and picked suggestions no longer apply to anything known.
  const seenHead = useRef(head);
  useEffect(() => {
    if (seenHead.current === head) return;
    seenHead.current = head;
    for (const queryKey of [
      pullsKeys.files(owner, repo, number),
      pullsKeys.commits(owner, repo, number),
      pullsKeys.reviewComments(owner, repo, number),
      pullsKeys.threadResolution(owner, repo, number),
    ])
      void queryClient.invalidateQueries({ queryKey });
    const batch = useSuggestionBatchStore.getState();
    if (batch.byPr[draftPage(owner, repo, number)]?.length) {
      batch.clear(owner, repo, number);
      toast.info("The branch has new commits", {
        description: "The suggestions you picked were cleared. Pick them again to commit them.",
      });
    }
  }, [head, owner, repo, number, queryClient]);

  const allFiles = filesQuery.data;
  const source = range ? comparison : filesQuery;
  const shown = range ? comparison.data?.files : allFiles;
  const diffFiles = useMemo(() => (shown ?? []).map(toDiffLayoutFile), [shown]);
  const byPath = useMemo(() => new Map((allFiles ?? []).map((f) => [f.filename, f])), [allFiles]);
  const threads = useMemo(() => groupThreads(comments.data ?? [], meta), [comments.data, meta]);
  const commentCounts = useMemo(() => countComments(threads, pending), [threads, pending]);

  const rightSide = !range || range.head === head;
  const leftSide = !range || (!!mergeBase && comparison.data?.mergeBase === mergeBase);
  const sides = useMemo(() => ({ LEFT: leftSide, RIGHT: rightSide }), [leftSide, rightSide]);
  const open = pr.state === "open" && !pr.merged;
  const commenting = open && rightSide;
  const file = useCallback((path: string) => byPath.get(path), [byPath]);
  const page = useMemo<Page>(
    () => ({ owner, repo, number, pr, me, open, commenting, threads, sides, file }),
    [owner, repo, number, pr, me, open, commenting, threads, sides, file],
  );

  const headSha = useRef(head);
  headSha.current = head;
  const baseSha = useRef(pr.base.sha);
  baseSha.current = pr.base.sha;
  // One set of hooks per file for as long as the page takes comments or not:
  // the diff mounts them as components, so a new set would drop open editors.
  const getReviewHooks = useMemo(() => {
    const made = new Map<string, DiffReviewHooks>();
    return (path: string) => {
      let hooks = made.get(path);
      if (!hooks) {
        hooks = createFileReview({
          owner,
          repo,
          number,
          path,
          headSha: () => headSha.current,
          baseSha: () => baseSha.current,
          commenting,
        });
        made.set(path, hooks);
      }
      return hooks;
    };
  }, [owner, repo, number, commenting]);
  const onViewedChange = useCallback(
    (path: string, viewed: boolean) => setViewed({ path, viewed }),
    [setViewed],
  );

  const reviewedSha = useMemo(
    () =>
      reviews
        ?.filter((r) => r.user?.login === me?.login && r.submitted_at && r.commit_id)
        .sort((a, b) => a.submitted_at!.localeCompare(b.submitted_at!))
        .at(-1)?.commit_id ?? undefined,
    [reviews, me?.login],
  );

  const stops = useMemo(
    () =>
      threadStops(
        diffFiles.map((f) => f.filename),
        threads,
        pending,
        (id) => resolution?.get(id)?.isResolved ?? false,
      ),
    [diffFiles, threads, pending, resolution],
  );

  if (source.isError && !shown)
    return (
      <ErrorState
        title={range ? "Couldn't compare these commits" : "Couldn't load the changed files"}
        error={source.error}
        onRetry={() => void source.refetch()}
        action={
          range && (
            <Button size="sm" variant="secondary" onClick={() => setRange(null)}>
              Show all changes
            </Button>
          )
        }
        className="py-20"
      />
    );
  if (!shown || !allFiles) return <DiffLayoutSkeleton review sidebar={pr.changed_files > 1} />;

  const sameRepo = pr.head.repo?.full_name.toLowerCase() === `${owner}/${repo}`.toLowerCase();
  const shownHead = range?.head ?? head;
  // The old side of the diff is where the branch left the base, not its tip.
  const shownBase = (range ? comparison.data?.mergeBase : mergeBase) ?? pr.base.sha;
  const inDiff = new Set(shown.map((f) => f.filename));
  const orphans = pending.filter((c) => !byPath.has(c.path));

  return (
    <ReviewPageProvider value={page}>
      <div ref={container} className="flex-1">
        <DiffLayout
          ref={layout}
          files={diffFiles}
          initialSidebarOpen={diffFiles.length > 1}
          owner={owner}
          repo={repo}
          headRef={sameRepo && !range ? pr.head.ref : shownHead}
          baseRef={pr.base.ref}
          headSha={shownHead}
          baseSha={shownBase}
          getReviewHooks={getReviewHooks}
          // Viewed is about a file's whole change, not a part of it.
          viewed={range ? undefined : viewedQuery.data}
          onViewedChange={onViewedChange}
          commentCounts={commentCounts}
          scope={
            <RangePicker
              owner={owner}
              repo={repo}
              number={number}
              range={range}
              reviewedSha={reviewedSha}
              headSha={head}
              onChange={setRange}
            />
          }
          notice={
            <>
              <Notices
                pr={pr}
                shown={shown}
                range={range}
                rewritten={!!comparison.data?.rewritten}
                readOnly={open && !commenting}
                onShowAll={() => setRange(null)}
              />
              {comments.isError && !comments.data && (
                <Notice action="Try again" onAction={() => void comments.refetch()} alert>
                  Couldn't load the review comments. {describeError(comments.error)}
                </Notice>
              )}
              {!range && viewedQuery.isError && !viewedQuery.data && (
                <Notice action="Try again" onAction={() => void viewedQuery.refetch()}>
                  Couldn't load which files you have viewed. {describeError(viewedQuery.error)}
                </Notice>
              )}
              <CommentsElsewhere inDiff={inDiff} inPr={(path) => byPath.has(path)} />
            </>
          }
          empty={
            <EmptyState
              icon={FileDiffIcon}
              title="No changes"
              description={
                range
                  ? "These commits leave every file as it was."
                  : `${pr.head.ref} has nothing that ${pr.base.ref} doesn't.`
              }
              action={
                range && (
                  <Button size="sm" variant="secondary" onClick={() => setRange(null)}>
                    Show all changes
                  </Button>
                )
              }
            />
          }
          reviewActions={
            <>
              <CommentNav
                stops={stops}
                container={container}
                reveal={(path) => layout.current?.reveal(path)}
              />
              {open && <BatchCommit />}
              {open ? (
                <PrReviewPopover
                  owner={owner}
                  repo={repo}
                  number={number}
                  pr={pr}
                  isAuthor={!!me && pr.user?.login === me.login}
                  pendingComments={pending}
                  orphans={orphans}
                  remap={remap}
                />
              ) : (
                <LeftoverReview />
              )}
            </>
          }
        />
      </div>
    </ReviewPageProvider>
  );
}

/** Suggestions picked across the diff, committed together. */
function BatchCommit() {
  const { owner, repo, number } = useReviewPage();
  const batch = useSuggestionBatch(owner, repo, number);
  const [open, setOpen] = useState(false);
  // The dialog outlives the batch, which a push clears.
  if (batch.length === 0 && !open) return null;
  return (
    <>
      <Button size="xs" variant="outline" className="shrink-0" onClick={() => setOpen(true)}>
        Commit {batch.length}
        <span className="hidden @md/pane:inline">
          {batch.length === 1 ? "suggestion" : "suggestions"}
        </span>
      </Button>
      {open && (
        <CommitSuggestionsDialog
          suggestions={batch}
          onClose={() => setOpen(false)}
          onCommitted={() => useSuggestionBatchStore.getState().clear(owner, repo, number)}
        />
      )}
    </>
  );
}

/** A review left unsubmitted when the pull request closed can only be dropped. */
function LeftoverReview() {
  const { owner, repo, number } = useReviewPage();
  const pending = usePendingComments(owner, repo, number);
  const hasDraft = useReviewHasDraft(owner, repo, number);
  const [open, setOpen] = useState(false);
  if (!hasDraft) return null;
  return (
    <>
      <Button size="xs" variant="ghost" className="shrink-0" onClick={() => setOpen(true)}>
        Discard review…
      </Button>
      <DiscardReviewDialog
        owner={owner}
        repo={repo}
        number={number}
        pending={pending.length}
        open={open}
        onOpenChange={setOpen}
      />
    </>
  );
}

/** What the diff on screen leaves out, and why. */
function Notices({
  pr,
  shown,
  range,
  rewritten,
  readOnly,
  onShowAll,
}: {
  pr: PullRequest;
  shown: PrFile[];
  range: CommitRange | null;
  rewritten: boolean;
  readOnly: boolean;
  onShowAll: () => void;
}) {
  const missing = shown.filter((f) => !f.patch && f.changes > 0).length;
  const capped = range ? shown.length >= COMPARE_FILE_LIMIT : pr.changed_files > shown.length;
  const n = (v: number) => v.toLocaleString("en-US");
  return (
    <>
      {rewritten && (
        <Notice>
          The branch was rebased or reset, so this can include changes that came from{" "}
          <span className="font-mono">{pr.base.ref}</span>.
        </Notice>
      )}
      {readOnly && (
        <Notice action="Show all changes" onAction={onShowAll}>
          You can comment only on a range that ends at the latest commit.
        </Notice>
      )}
      {capped && (
        <Notice>
          {range
            ? `GitHub lists at most ${COMPARE_FILE_LIMIT} files for a range of commits. There may be more.`
            : `Showing ${n(shown.length)} of ${n(pr.changed_files)} files. GitHub lists no more than that.`}
        </Notice>
      )}
      {missing > 0 && (
        <Notice>
          {missing === 1
            ? "GitHub left out the diff of 1 large file. You can load it in its place below."
            : `GitHub left out the diffs of ${n(missing)} large files. You can load each one in its place below.`}
        </Notice>
      )}
    </>
  );
}

function Notice({
  children,
  action,
  onAction,
  alert,
}: {
  children: ReactNode;
  action?: string;
  onAction?: () => void;
  alert?: boolean;
}) {
  return (
    <div
      role={alert ? "alert" : undefined}
      className="flex items-center justify-between gap-3 rounded-lg border border-border px-3 py-2 text-ui text-muted-foreground"
    >
      <p className="min-w-0">{children}</p>
      {action && (
        <Button size="xs" variant="outline" className="shrink-0" onClick={onAction}>
          {action}
        </Button>
      )}
    </div>
  );
}

/** Threads and pending comments on files the diff on screen doesn't have. */
function CommentsElsewhere({
  inDiff,
  inPr,
}: {
  inDiff: ReadonlySet<string>;
  inPr: (path: string) => boolean;
}) {
  const { owner, repo, number, threads } = useReviewPage();
  const pending = usePendingComments(owner, repo, number);
  const paths = [
    ...new Set([...threads.keys(), ...pending.map((c) => c.path)].filter((p) => !inDiff.has(p))),
  ].sort();
  if (paths.length === 0) return null;
  const narrowed = paths.some(inPr);
  return (
    <section className="@container/file overflow-clip rounded-lg border border-border">
      <h2 className="flex h-10 items-center border-b border-border px-3 text-ui font-medium">
        {narrowed
          ? "Comments on files outside this diff"
          : "Comments on files that left this pull request"}
      </h2>
      {paths.map((path) => (
        <div key={path} className="border-b border-border last:border-b-0">
          <h3 className="truncate px-4 pt-3 font-mono text-code" title={path}>
            {path}
          </h3>
          <div className="flex flex-col divide-y divide-border">
            {threads.get(path)?.map((t) => (
              <InlineThread
                key={t.root.id}
                owner={owner}
                repo={repo}
                number={number}
                thread={t}
                detached
              />
            ))}
            {pending
              .filter((c) => c.path === path)
              .map((c) => (
                <PendingCard key={c.id} comment={c} detached />
              ))}
          </div>
        </div>
      ))}
    </section>
  );
}

function toDiffLayoutFile(f: PrFile): DiffLayoutFile {
  return {
    filename: f.filename,
    previousFilename: f.previous_filename,
    status: normalizeStatus(f.status),
    additions: f.additions,
    deletions: f.deletions,
    patch: f.patch ?? null,
    lang: detectLang(f.filename),
  };
}

function normalizeStatus(status: PrFile["status"]): FileStatus {
  switch (status) {
    case "added":
    case "removed":
    case "modified":
    case "renamed":
    case "copied":
      return status;
    default:
      return "modified";
  }
}
