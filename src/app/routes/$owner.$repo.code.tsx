import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link, Navigate, useRouterState } from "@tanstack/react-router";
import { ChevronDown, FilePlus2, FileX, History, PanelLeft, Upload } from "lucide-react";
import { useState } from "react";
import { z } from "zod";
import { EmptyState, ErrorState } from "@/app/components/PageState";
import { type BlobMode, BlobViewer } from "@/app/components/repo/BlobViewer";
import { EmptyRepo } from "@/app/components/repo/EmptyRepo";
import { Breadcrumb, FileList } from "@/app/components/repo/FileList";
import { lineHash, parseLineHash } from "@/app/components/repo/lineHash";
import { ReadmeViewer } from "@/app/components/repo/ReadmeViewer";
import { RefPicker } from "@/app/components/repo/RefPicker";
import { RepoAbout } from "@/app/components/repo/RepoAbout";
import { RepoActions } from "@/app/components/repo/RepoActions";
import { RepoFileTree } from "@/app/components/repo/RepoFileTree";
import { ArchivedNotice, ForkNotice } from "@/app/components/repo/RepoNotices";
import { Button } from "@/app/components/ui/button";
import { Container } from "@/app/components/ui/Container";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/app/components/ui/dropdown-menu";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/app/components/ui/sheet";
import { Skeleton, SkeletonGroup } from "@/app/components/ui/skeleton";
import { useVisibleSignal } from "@/app/features/activity/visibleSignal";
import { useListNavigation } from "@/app/hooks/useListNavigation";
import { pathCommitQueryOptions, usePathCommit } from "@/app/hooks/usePathCommit";
import { repoQueryOptions, useRepo } from "@/app/hooks/useRepo";
import { useCommitCount } from "@/app/hooks/useRepoCommits";
import { repoContentsQueryOptions, useRepoContents } from "@/app/hooks/useRepoContents";
import { repoContributorsQueryOptions, useRepoContributors } from "@/app/hooks/useRepoContributors";
import { useRepoFile } from "@/app/hooks/useRepoFile";
import { repoLanguagesQueryOptions, useRepoLanguages } from "@/app/hooks/useRepoLanguages";
import { repoReadmeQueryOptions, useRepoReadme } from "@/app/hooks/useRepoReadme";
import { useIsBranch } from "@/app/hooks/useRepoRefs";
import { repoReleasesQueryOptions } from "@/app/hooks/useRepoReleases";
import { repoStarredQueryOptions } from "@/app/hooks/useRepoStarred";
import { track } from "@/app/lib/analytics";
import { fileHistorySearchSchema } from "@/app/lib/fileHistorySearch";
import { errorStatus } from "@/app/lib/github/errors";
import { useAuthStore } from "@/app/stores/auth";

const codeSearchSchema = z.object({
  path: z.string().optional(),
  view: z.enum(["tree", "blob"]).optional(),
  mode: z.enum(["preview", "source", "history", "blame"]).optional(),
  branch: z.string().optional(),
  q: z.string().optional(),
  ...fileHistorySearchSchema.shape,
});

const BLOB_SKELETON_WIDTHS = [
  "40%",
  "59%",
  "78%",
  "42%",
  "61%",
  "80%",
  "44%",
  "63%",
  "82%",
  "46%",
  "65%",
  "84%",
] as const;

export const Route = createFileRoute("/$owner/$repo/code")({
  validateSearch: codeSearchSchema,
  // Non-blocking prefetch for everything the code page renders. All fire
  // in parallel without awaiting — the component's own useRepo/useRepoX
  // hooks show skeletons on cold load. Branch-dependent queries
  // (pathCommit) are NOT pre-kicked here because we'd need the repo's
  // default_branch; the component fires those once repo data arrives.
  loader: ({ context, params }) => {
    const qc = context.queryClient;
    void qc.prefetchQuery(repoQueryOptions(params.owner, params.repo));
    void qc.prefetchQuery(repoLanguagesQueryOptions(params.owner, params.repo));
    void qc.prefetchQuery(repoReadmeQueryOptions(params.owner, params.repo));
    void qc.prefetchQuery(repoContentsQueryOptions(params.owner, params.repo, ""));
    void qc.prefetchQuery(repoReleasesQueryOptions(params.owner, params.repo));
    void qc.prefetchQuery(repoContributorsQueryOptions(params.owner, params.repo));
    void qc.prefetchQuery(repoStarredQueryOptions(params.owner, params.repo));
  },
  component: CodePage,
});

const TREE_KEY = "githut-code-tree";
const README = /^readme(\.|$)/i;

function readTreeOpen(): boolean {
  try {
    return localStorage.getItem(TREE_KEY) !== "0";
  } catch {
    return true;
  }
}

function CodePage() {
  const { owner, repo } = Route.useParams();
  const { path = "", view, mode, branch: searchBranch, q } = Route.useSearch();
  const hash = useRouterState({ select: (s) => s.location.hash });
  const navigate = Route.useNavigate();

  const repoQuery = useRepo(owner, repo);
  const repoData = repoQuery.data;
  const defaultBranch = repoData?.default_branch;
  const branch = searchBranch ?? defaultBranch;
  const dataRef = searchBranch || undefined;
  const branchReady = !!searchBranch || !!defaultBranch;
  const isBlob = view === "blob" && !!path;
  const token = useAuthStore((s) => s.token);
  // Root history is the branch head; a nested path's last commit is not.
  // At the root this shares the header's request and cache entry.
  const head = useQuery({
    ...pathCommitQueryOptions(owner, repo, "", dataRef),
    staleTime: 60_000,
    enabled: !!token && branchReady,
  });
  useVisibleSignal(
    "/" +
      owner +
      "/" +
      repo +
      "/code?branch=" +
      encodeURIComponent(JSON.stringify(searchBranch ?? "")),
    head.data?.sha,
    Date.parse(head.data?.date ?? "") || 0,
    head.dataUpdatedAt,
  );
  const named = useIsBranch(owner, repo, searchBranch);
  const onBranch = !!branch && !repoData?.archived && (searchBranch ? !!named.data : true);

  const contents = useRepoContents(owner, repo, path, dataRef, { enabled: branchReady && !isBlob });
  const { data: commit, isPending: commitPending } = usePathCommit(owner, repo, path, dataRef, {
    enabled: branchReady && !isBlob,
  });
  // GitHub answers for the root straight away; a folder is asked only when it has one.
  const hasReadme =
    !path || !!contents.data?.some((entry) => entry.type === "file" && README.test(entry.name));
  const readme = useRepoReadme(owner, repo, dataRef, {
    enabled: branchReady && !isBlob && hasReadme,
    dir: path,
  });
  const { data: languages, isPending: languagesPending } = useRepoLanguages(owner, repo);
  const { data: contributors, isPending: contributorsPending } = useRepoContributors(owner, repo);

  const [largePath, setLargePath] = useState<string>();
  const file = useRepoFile(owner, repo, path, dataRef, {
    enabled: branchReady && isBlob,
    large: largePath === path,
  });

  const [treeOpen, setTreeOpen] = useState(readTreeOpen);
  const [sheetOpen, setSheetOpen] = useState(false);
  function toggleTree() {
    setTreeOpen(!treeOpen);
    try {
      localStorage.setItem(TREE_KEY, treeOpen ? "0" : "1");
    } catch {
      // Private windows may refuse: the choice then lasts for this visit.
    }
  }

  useListNavigation(!isBlob);
  const commitCount = useCommitCount(owner, repo, path ? undefined : branch);

  if (repoQuery.isError && !repoData)
    return (
      <Container className="py-6">
        <ErrorState
          title={`Couldn't open ${owner}/${repo}`}
          error={repoQuery.error}
          onRetry={() => void repoQuery.refetch()}
          className="py-16"
        />
      </Container>
    );

  // A link that says "file" about a folder.
  if (isBlob && (file.error as { isDirectory?: boolean } | null)?.isDirectory)
    return (
      <Navigate
        to="/$owner/$repo/code"
        params={{ owner, repo }}
        search={{ path, branch: searchBranch }}
        replace
      />
    );

  // And one that says "folder" about a file: the contents API answers with the file itself.
  if (!isBlob && path && contents.data?.length === 1 && contents.data[0]?.path === path)
    return (
      <Navigate
        to="/$owner/$repo/code"
        params={{ owner, repo }}
        search={{ path, branch: searchBranch, view: "blob" }}
        hash={hash}
        replace
      />
    );

  // Listing the commits of a repository with none is a 409.
  const isEmpty = !path && !searchBranch && errorStatus(head.error) === 409;
  const atRoot = !path;

  const picker = (
    <RefPicker
      owner={owner}
      repo={repo}
      value={branch}
      defaultBranch={defaultBranch}
      onChange={(next) => {
        track("branch_changed", { surface: "code", default: next === defaultBranch });
        void navigate({
          search: (prev) => ({ ...prev, branch: next === defaultBranch ? undefined : next }),
        });
      }}
    />
  );
  const about = (
    <RepoAbout
      repo={repoData}
      languages={languages}
      languagesPending={languagesPending}
      contributors={contributors}
      contributorsPending={contributorsPending}
    />
  );
  const tree = (className: string, onNavigate?: () => void) => (
    <RepoFileTree
      owner={owner}
      repo={repo}
      refName={branch}
      branch={searchBranch}
      path={path}
      onNavigate={onNavigate}
      className={className}
    />
  );

  return (
    <Container className="py-6">
      <h1 className="sr-only">
        Code for {owner}/{repo}
      </h1>
      <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
        <SheetContent side="left" className="flex w-80 max-w-[85vw] flex-col gap-0 p-0">
          <SheetHeader>
            <SheetTitle>Files</SheetTitle>
            <SheetDescription className="sr-only">
              Every file in {owner}/{repo} at {branch}
            </SheetDescription>
          </SheetHeader>
          {sheetOpen && tree("flex-1 px-3 pb-3", () => setSheetOpen(false))}
        </SheetContent>
      </Sheet>

      <div className="flex flex-col items-start gap-6 @3xl/pane:flex-row">
        {isBlob && treeOpen && (
          <div className="hidden w-60 shrink-0 @3xl/pane:sticky @3xl/pane:top-6 @3xl/pane:block">
            {tree("h-[calc(100vh-10rem)]")}
          </div>
        )}

        <div className="flex w-full min-w-0 flex-1 flex-col gap-3">
          {atRoot && (
            <div className="flex flex-col gap-3 @3xl/pane:hidden">
              {repoData?.description && (
                <p className="text-ui break-words text-muted-foreground">{repoData.description}</p>
              )}
              <RepoActions owner={owner} repo={repo} data={repoData} branch={branch} />
            </div>
          )}
          {repoData?.archived && <ArchivedNotice />}
          {repoData?.parent && atRoot && !isEmpty && onBranch && branch && (
            <ForkNotice repo={repoData} branch={branch} />
          )}

          {!isEmpty && (
            <div className="flex flex-wrap items-center gap-2">
              {isBlob && (
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label="Files"
                  aria-pressed={treeOpen}
                  title={treeOpen ? "Hide files" : "Show files"}
                  onClick={toggleTree}
                  className="hidden @3xl/pane:inline-flex"
                >
                  <PanelLeft />
                </Button>
              )}
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label="Browse files"
                title="Browse files"
                onClick={() => setSheetOpen(true)}
                className={isBlob ? "@3xl/pane:hidden" : undefined}
              >
                <PanelLeft />
              </Button>
              {picker}
              <div className="order-last min-w-0 basis-full @min-[560px]/pane:order-none @min-[560px]/pane:flex-1 @min-[560px]/pane:basis-0">
                <Breadcrumb owner={owner} repo={repo} path={path} branch={searchBranch} />
              </div>
              <div className="ml-auto flex shrink-0 items-center gap-2">
                <Button asChild size="sm" variant="ghost">
                  <Link
                    to="/$owner/$repo/commits"
                    params={{ owner, repo }}
                    search={{ branch: searchBranch, path: path || undefined }}
                  >
                    <History data-icon="inline-start" />
                    {atRoot ? "Commits" : "History"}
                    {atRoot && commitCount.data !== undefined && (
                      <span className="font-mono text-caption text-muted-foreground tabular-nums">
                        {commitCount.data.toLocaleString()}
                      </span>
                    )}
                  </Link>
                </Button>
                {onBranch && !isBlob && branch && (
                  <AddFileMenu owner={owner} repo={repo} branch={branch} path={path} />
                )}
              </div>
            </div>
          )}

          {isEmpty && repoData ? (
            <EmptyRepo repo={repoData} />
          ) : isBlob ? (
            file.data ? (
              <BlobViewer
                key={file.data.path}
                file={file.data}
                owner={owner}
                repo={repo}
                ref={branch}
                onBranch={onBranch}
                headSha={head.data?.sha}
                mode={mode}
                activeLineRange={parseLineHash(hash)}
                searchQuery={q}
                onModeChange={(next: BlobMode) =>
                  void navigate({ search: (prev) => ({ ...prev, mode: next }), hash: true })
                }
                onLineRangeChange={(range) =>
                  void navigate({
                    search: (prev) => ({
                      ...prev,
                      // Lines are picked in the source; blame keeps its own numbers.
                      mode: prev.mode === "blame" ? "blame" : "source",
                    }),
                    hash: lineHash(range),
                    replace: true,
                    resetScroll: false,
                    hashScrollIntoView: false,
                  })
                }
                onLoadLarge={() => setLargePath(path)}
              />
            ) : file.isError ? (
              <MissingPath
                what="file"
                error={file.error}
                branch={branch}
                owner={owner}
                repo={repo}
                refName={searchBranch}
                onRetry={() => void file.refetch()}
              />
            ) : (
              <BlobSkeleton />
            )
          ) : contents.isError && !contents.data ? (
            <MissingPath
              what="folder"
              error={contents.error}
              branch={branch}
              owner={owner}
              repo={repo}
              refName={searchBranch}
              onRetry={() => void contents.refetch()}
            />
          ) : (
            <>
              <FileList
                owner={owner}
                repo={repo}
                refName={dataRef}
                entries={contents.data}
                isPending={contents.isPending}
                path={path}
                commit={commit}
                commitPending={commitPending}
              />
              {hasReadme && readme.isPending && (
                <SkeletonGroup
                  label="Loading README"
                  className="flex flex-col gap-3 rounded-md border border-border p-5"
                >
                  <Skeleton className="mb-2 h-6 w-48" />
                  {[80, 100, 72, 60].map((width) => (
                    <Skeleton key={width} className="h-4" style={{ width: `${width}%` }} />
                  ))}
                </SkeletonGroup>
              )}
              {hasReadme && readme.data && (
                <ReadmeViewer readme={readme.data} owner={owner} repo={repo} ref={branch} />
              )}
            </>
          )}
          {atRoot && <div className="@3xl/pane:hidden">{about}</div>}
        </div>

        {/* sidebar: sticky offset = container py-6 (24px), so the sidebar
            parks the same gap below the pane top as above the file list. */}
        {!isBlob && (
          <div className="hidden w-64 shrink-0 flex-col gap-3 @3xl/pane:sticky @3xl/pane:top-6 @3xl/pane:flex">
            <RepoActions owner={owner} repo={repo} data={repoData} branch={branch} />
            {about}
          </div>
        )}
      </div>
    </Container>
  );
}

function AddFileMenu({
  owner,
  repo,
  branch,
  path,
}: {
  owner: string;
  repo: string;
  branch: string;
  path: string;
}) {
  const dir = path || undefined;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="sm" variant="outline">
          Add file
          <ChevronDown data-icon="inline-end" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem asChild>
          <Link
            to="/$owner/$repo/edit"
            params={{ owner, repo }}
            search={{ branch, path: dir, action: "new" }}
          >
            <FilePlus2 />
            Create a file
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link
            to="/$owner/$repo/edit"
            params={{ owner, repo }}
            search={{ branch, path: dir, action: "upload" }}
          >
            <Upload />
            Upload files
          </Link>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** A path that isn't on this branch is an answer, not a failure. */
function MissingPath({
  what,
  error,
  branch,
  owner,
  repo,
  refName,
  onRetry,
}: {
  what: "file" | "folder";
  error: unknown;
  branch: string | undefined;
  owner: string;
  repo: string;
  refName: string | undefined;
  onRetry: () => void;
}) {
  if (errorStatus(error) !== 404)
    return (
      <ErrorState
        title={`Couldn't load this ${what}`}
        error={error}
        onRetry={onRetry}
        className="py-16"
      />
    );
  return (
    <EmptyState
      icon={FileX}
      title={`This ${what} isn't on ${branch}`}
      description="It may have been moved, renamed or deleted, or exist only on another branch."
      action={
        <Button asChild size="sm" variant="secondary">
          <Link to="/$owner/$repo/code" params={{ owner, repo }} search={{ branch: refName }}>
            Browse the repository
          </Link>
        </Button>
      }
      className="py-16"
    />
  );
}

function BlobSkeleton() {
  return (
    <SkeletonGroup label="Loading file" className="rounded-md border border-border overflow-hidden">
      <div className="h-10 bg-muted border-b border-border" />
      <div className="skeleton-fade p-4 flex flex-col gap-2">
        {BLOB_SKELETON_WIDTHS.map((width) => (
          <Skeleton key={width} className="h-4" style={{ width }} />
        ))}
      </div>
    </SkeletonGroup>
  );
}
