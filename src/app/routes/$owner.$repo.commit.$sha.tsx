import { createFileRoute, Link } from "@tanstack/react-router";
import { FileText, FolderGit2 } from "lucide-react";
import { useMemo } from "react";
import {
  ChangeStatsBadge,
  DiffLayout,
  type DiffLayoutFile,
  type FileStatus,
} from "@/app/components/code";
import { DiffLayoutSkeleton } from "@/app/components/code/DiffLayoutSkeleton";
import { GithubMarkdown } from "@/app/components/GithubMarkdown";
import { EmptyState, ErrorState } from "@/app/components/PageState";
import { CheckMark, VerifiedMark } from "@/app/components/repo/CommitBadges";
import { CommitComments } from "@/app/components/repo/CommitComments";
import { Avatar } from "@/app/components/ui/avatar";
import { Badge } from "@/app/components/ui/badge";
import { Button } from "@/app/components/ui/button";
import { Container } from "@/app/components/ui/Container";
import { ShaChip } from "@/app/components/ui/ShaChip";
import { Skeleton, SkeletonGroup } from "@/app/components/ui/skeleton";
import { ProfileLink } from "@/app/components/user/ProfileLink";
import { useCommitBranches, useCommitPulls } from "@/app/hooks/useCommitContext";
import { useRepo } from "@/app/hooks/useRepo";
import {
  type CommitDetail,
  type CommitFile,
  repoCommitQueryOptions,
  useRepoCommit,
} from "@/app/hooks/useRepoCommit";
import { useCommitChecks } from "@/app/hooks/useRepoCommits";
import { detectLang } from "@/app/lib/detectLang";
import { errorStatus } from "@/app/lib/github/errors";
import { formatFullDate, formatRelativeTime } from "@/app/lib/time";

export const Route = createFileRoute("/$owner/$repo/commit/$sha")({
  // Fire-and-forget prefetch — component handles its own pending state.
  loader: ({ context, params }) => {
    void context.queryClient.prefetchQuery(
      repoCommitQueryOptions(params.owner, params.repo, params.sha),
    );
  },
  component: CommitDetailPage,
});

function CommitDetailPage() {
  const { owner, repo, sha } = Route.useParams();
  const { data: commit, isPending, error, refetch } = useRepoCommit(owner, repo, sha);

  const diffFiles = useMemo<DiffLayoutFile[]>(() => {
    if (!commit) return [];
    return commit.files.map((f) => ({
      filename: f.filename,
      previousFilename: f.previous_filename,
      status: normalizeStatus(f.status),
      additions: f.additions,
      deletions: f.deletions,
      patch: f.patch ?? null,
      lang: detectLang(f.filename),
    }));
  }, [commit]);

  if (error && !commit) {
    // GitHub answers 422 for a name that can't be a commit.
    const missing = [404, 422].includes(errorStatus(error) ?? 0);
    return (
      <Container className="py-6">
        {missing ? (
          <EmptyState
            icon={FileText}
            title="No such commit"
            description={`${sha.slice(0, 40)} isn't in ${owner}/${repo}. It may have been removed by a force push.`}
            action={
              <Button asChild size="sm" variant="secondary">
                <Link to="/$owner/$repo/commits" params={{ owner, repo }}>
                  All commits
                </Link>
              </Button>
            }
            className="py-16"
          />
        ) : (
          <ErrorState
            title="Couldn't load this commit"
            error={error}
            onRetry={() => void refetch()}
            className="py-16"
          />
        )}
      </Container>
    );
  }

  return (
    <div className="flex w-full flex-col">
      <header className="w-full border-b border-border">
        <Container className="py-6">
          {commit ? (
            <CommitHeader commit={commit} owner={owner} repo={repo} />
          ) : (
            <CommitHeaderSkeleton />
          )}
        </Container>
      </header>

      {isPending && <DiffLayoutSkeleton />}

      {commit?.filesTruncated && (
        <Container className="pt-4">
          <p className="text-ui text-muted-foreground">
            GitHub lists the first 3,000 files of a commit. This one changed more; check it out to
            see the rest.
          </p>
        </Container>
      )}
      {commit && diffFiles.length > 0 && (
        <DiffLayout
          files={diffFiles}
          initialSidebarOpen={diffFiles.length > 1}
          owner={owner}
          repo={repo}
          headRef={commit.sha}
          baseRef={commit.parents[0]?.sha}
          headSha={commit.sha}
          baseSha={commit.parents[0]?.sha}
        />
      )}
      {commit && diffFiles.length === 0 && (
        <EmptyState
          icon={FileText}
          title="No files changed"
          description={
            commit.parents.length > 1
              ? "This merge brought in its parents as they were."
              : "This commit is empty."
          }
          className="py-12"
        />
      )}

      {commit && (
        <Container className="border-t border-border py-8">
          <CommitComments owner={owner} repo={repo} sha={commit.sha} />
        </Container>
      )}
    </div>
  );
}

// ─── Header ─────────────────────────────────────────────────────────────────

function CommitHeader({
  commit,
  owner,
  repo,
}: {
  commit: CommitDetail;
  owner: string;
  repo: string;
}) {
  const { title, paragraphs, trailers } = parseCommitMessage(commit.commit.message);
  const defaultBranch = useRepo(owner, repo).data?.default_branch;
  const checks = useCommitChecks(owner, repo, [commit.sha])[commit.sha];
  const { data: pulls } = useCommitPulls(owner, repo, commit.sha);
  const { data: branches } = useCommitBranches(owner, repo, commit.sha, defaultBranch);
  const author = commit.commit.author;
  const committer = commit.commit.committer;
  const committerName = commit.committer?.login ?? committer.name;
  // Web edits and merges are committed by GitHub itself; that isn't a second person.
  const otherCommitter =
    committerName !== (commit.author?.login ?? author.name) && committerName !== "web-flow";
  const additions =
    commit.stats?.additions ?? commit.files.reduce((sum, file) => sum + file.additions, 0);
  const deletions =
    commit.stats?.deletions ?? commit.files.reduce((sum, file) => sum + file.deletions, 0);

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h1 className="min-w-0 flex-1 basis-72 text-heading font-semibold leading-tight break-words">
          {title}
        </h1>
        <Button asChild size="sm" variant="secondary">
          <Link to="/$owner/$repo/code" params={{ owner, repo }} search={{ branch: commit.sha }}>
            <FolderGit2 data-icon="inline-start" />
            Browse files
          </Link>
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-ui text-muted-foreground">
        <span className="flex min-w-0 items-center gap-2">
          <Avatar
            login={commit.author?.login ?? author.name}
            avatarUrl={commit.author?.avatar_url}
            size="sm"
          />
          <Person login={commit.author?.login} name={author.name} />
          <span title={formatFullDate(author.date)}>
            committed {formatRelativeTime(author.date)}
          </span>
        </span>
        {otherCommitter && (
          <span>
            applied by <Person login={commit.committer?.login} name={committer.name} />{" "}
            <span title={formatFullDate(committer.date)}>{formatRelativeTime(committer.date)}</span>
          </span>
        )}
        {commit.commit.verification?.verified && <VerifiedMark withLabel />}
        {checks && (
          <Link
            to="/$owner/$repo/actions"
            params={{ owner, repo }}
            className="rounded-sm outline-none hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring"
          >
            <CheckMark state={checks} withLabel />
          </Link>
        )}
      </div>

      {(paragraphs.length > 0 || trailers.length > 0) && (
        <div className="flex max-w-[82ch] flex-col gap-3 text-body text-muted-foreground">
          {paragraphs.length > 0 && (
            <GithubMarkdown repoContext={{ owner, repo }}>{paragraphs.join("\n\n")}</GithubMarkdown>
          )}
          {trailers.length > 0 && (
            <dl className="flex flex-col gap-1.5 border-l-2 border-border pl-3">
              {trailers.map((trailer, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: labels repeat, and the order never changes.
                <div key={`${trailer.label}${i}`} className="flex flex-wrap gap-x-2 text-caption">
                  <dt>{trailer.label}</dt>
                  <dd className="min-w-0 break-words text-foreground">{trailer.value}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-ui text-muted-foreground">
        <ShaChip sha={commit.sha} variant="compact" />
        {commit.parents.length > 0 && (
          <span className="flex flex-wrap items-center gap-2">
            {commit.parents.length > 1 ? `${commit.parents.length} parents` : "Parent"}
            {commit.parents.map((parent) => (
              <Link
                key={parent.sha}
                to="/$owner/$repo/commit/$sha"
                params={{ owner, repo, sha: parent.sha }}
                className="rounded-sm font-mono text-caption text-foreground underline-offset-2 outline-none hover:underline focus-visible:ring-1 focus-visible:ring-ring"
              >
                {parent.sha.slice(0, 7)}
              </Link>
            ))}
          </span>
        )}
        <span className="flex items-center gap-2">
          <span className="tabular-nums">
            {commit.files.length.toLocaleString()}
            {commit.filesTruncated && "+"} {commit.files.length === 1 ? "file" : "files"}
          </span>
          <ChangeStatsBadge additions={additions} deletions={deletions} />
        </span>
        {branches && defaultBranch && (
          <span className="flex min-w-0 flex-wrap items-center gap-1.5">
            {branches.onDefault ? "In" : `Not in ${defaultBranch}`}
            {[
              ...(branches.onDefault ? [defaultBranch] : []),
              ...branches.heads.filter((name) => name !== defaultBranch),
            ].map((name) => (
              <Badge key={name} asChild variant="outline" className="max-w-full font-mono">
                <Link
                  to="/$owner/$repo/code"
                  params={{ owner, repo }}
                  search={{ branch: name === defaultBranch ? undefined : name }}
                >
                  <span className="truncate">{name}</span>
                </Link>
              </Badge>
            ))}
          </span>
        )}
      </div>
      {!!pulls?.length && (
        <ul className="flex flex-col gap-1 text-ui">
          {pulls.map((pull) => {
            const [pullOwner = owner, pullRepo = repo] = pull.base.repo.full_name.split("/");
            return (
              <li key={`${pull.base.repo.full_name}#${pull.number}`} className="flex min-w-0 gap-2">
                <span className="shrink-0 text-muted-foreground">
                  {pull.merged_at ? "Merged in" : "Part of"}
                </span>
                <Link
                  to="/$owner/$repo/pull/$number"
                  params={{ owner: pullOwner, repo: pullRepo, number: pull.number }}
                  className="min-w-0 truncate rounded-sm underline-offset-2 outline-none hover:underline focus-visible:ring-1 focus-visible:ring-ring"
                >
                  <span className="font-mono text-caption text-muted-foreground">
                    #{pull.number}
                  </span>{" "}
                  {pull.title}
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function Person({ login, name }: { login: string | undefined; name: string }) {
  return login ? (
    <ProfileLink login={login} className="font-medium text-foreground">
      {login}
    </ProfileLink>
  ) : (
    <span className="font-medium text-foreground">{name}</span>
  );
}

// GitHub's file status includes "unchanged" and "changed" values FileDiff's
// status variants don't render distinctly — map both onto "modified" so the
// badge still makes sense. Everything else passes through.
function normalizeStatus(status: CommitFile["status"]): FileStatus {
  if (status === "unchanged" || status === "changed") return "modified";
  return status;
}

function CommitHeaderSkeleton() {
  return (
    <SkeletonGroup label="Loading commit" className="flex flex-col gap-2">
      <Skeleton className="h-5 w-2/3" />
      <div className="flex items-center gap-3">
        <Skeleton className="size-4 rounded-full" />
        <Skeleton className="h-3.5 w-48" />
      </div>
    </SkeletonGroup>
  );
}

export function splitMessage(message: string): { title: string; body: string } {
  const trimmed = message.trim();
  const splitIdx = trimmed.indexOf("\n\n");
  if (splitIdx === -1) return { title: trimmed, body: "" };
  return {
    title: trimmed.slice(0, splitIdx).trim(),
    body: trimmed.slice(splitIdx + 2).trim(),
  };
}

type CommitTrailer = { label: string; value: string };

export function parseCommitMessage(message: string): {
  title: string;
  paragraphs: string[];
  trailers: CommitTrailer[];
} {
  const { title, body } = splitMessage(message);
  if (!body) return { title, paragraphs: [], trailers: [] };

  const blocks = body
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter(Boolean);
  const trailerPattern = /^([A-Za-z][A-Za-z-]+):\s+(.+)$/;
  const trailerBlock = blocks.at(-1);
  const trailerLines = trailerBlock?.split("\n") ?? [];
  const parsedTrailers = trailerLines.map((line) => line.match(trailerPattern));
  const hasTrailerBlock = parsedTrailers.length > 0 && parsedTrailers.every(Boolean);

  const trailers: CommitTrailer[] = hasTrailerBlock
    ? parsedTrailers.map((match) => ({ label: `${match![1]}:`, value: match![2]! }))
    : [];
  const bodyBlocks = hasTrailerBlock ? blocks.slice(0, -1) : blocks;
  const paragraphs = bodyBlocks.map(normalizeCommitParagraph);

  return { title, paragraphs, trailers };
}

function normalizeCommitParagraph(paragraph: string): string {
  const lines = paragraph.split("\n").map((line) => line.trimEnd());
  const preservesLineBreaks = lines.some((line) => /^\s*(?:[-*+] |\d+[.)] )/.test(line));
  return preservesLineBreaks ? lines.join("\n") : lines.map((line) => line.trim()).join(" ");
}
