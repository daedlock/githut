import { Link, useNavigate } from "@tanstack/react-router";
import {
  ArrowLeft,
  ArrowLeftRight,
  ChevronDown,
  FileDiff as FileDiffIcon,
  GitCompare,
  GitPullRequest,
} from "lucide-react";
import { type ReactNode, useMemo, useState } from "react";
import { DiffLayout, type DiffLayoutFile } from "@/app/components/code/DiffLayout";
import { EmptyState, ErrorState } from "@/app/components/PageState";
import { CommitRow } from "@/app/components/repo/CommitRow";
import { RefPicker } from "@/app/components/repo/RefPicker";
import { Button } from "@/app/components/ui/button";
import { CommentSkeleton } from "@/app/components/ui/CommentSkeleton";
import { Container } from "@/app/components/ui/Container";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/app/components/ui/dropdown-menu";
import { CreatePullForm } from "@/app/features/pulls/compare/CreatePullForm";
import {
  type BranchComparison,
  type HeadRepo,
  useBranchComparison,
  useCompareSetup,
  useOpenPullsFrom,
} from "@/app/features/pulls/compare/data";
import { TipButton } from "@/app/features/pulls/components/TipButton";
import {
  type CompareHead,
  formatCompareRange,
  formatHead,
  isCommit,
  parseCompareRange,
} from "@/app/features/pulls/lib/compareRange";
import { useRecentPush } from "@/app/features/pulls/recentPush";
import type { PrFile } from "@/app/features/pulls/schemas";
import { useRepo } from "@/app/hooks/useRepo";
import { useCommitChecks } from "@/app/hooks/useRepoCommits";
import { detectLang } from "@/app/lib/detectLang";
import { errorStatus } from "@/app/lib/github/errors";

type Where = { owner: string; repo: string };

/** GitHub's compare API lists no more files than this. */
const FILE_LIMIT = 300;
/** More commits than this push the diff out of reach. */
const COMMITS_SHOWN = 10;

/** Compare two branches and open a pull request from them. */
export function ComparePage({ owner, repo, range }: Where & { range: string }) {
  const navigate = useNavigate();
  const repoQuery = useRepo(owner, repo);
  const repository = repoQuery.data;
  const setup = useCompareSetup(owner, repo);

  const parsed = useMemo(() => parseCompareRange(range, owner), [range, owner]);
  const base = parsed.base ?? repository?.default_branch;
  const { head } = parsed;
  const comparison = useBranchComparison(owner, repo, base, head);

  const go = (nextBase: string, nextHead: CompareHead | undefined) =>
    void navigate({
      to: "/$owner/$repo/compare/$",
      params: { owner, repo, _splat: formatCompareRange(nextBase, nextHead) },
      replace: true,
    });

  const branches = !!base && !!head && !isCommit(base) && !isCommit(head.ref);
  const forks = setup.data?.forks ?? [];
  const headRepo = headRepository({ owner, repo }, head, forks);

  let content: ReactNode;
  if (repoQuery.isError && !base)
    content = (
      <ErrorState
        title="Couldn't load the repository"
        error={repoQuery.error}
        onRetry={() => void repoQuery.refetch()}
      />
    );
  else if (repository?.archived && !head)
    content = (
      <EmptyState
        icon={GitPullRequest}
        title="This repository is archived"
        description="It's read-only, so it can't take new pull requests."
      />
    );
  else if (!head) content = <ChooseHead owner={owner} repo={repo} base={base} />;
  else if (comparison.data)
    content = (
      <Compared
        owner={owner}
        repo={repo}
        base={base ?? ""}
        head={head}
        comparison={comparison.data}
        // An archived repository can still be compared.
        canCreate={branches && !repository?.archived}
        onSwap={head.owner ? undefined : () => go(head.ref, { ref: base ?? "" })}
      />
    );
  else if (comparison.isError)
    content = (
      <ErrorState
        title="Couldn't compare these"
        error={
          errorStatus(comparison.error) === 404
            ? new Error(
                `Either ${base} or ${formatHead(head)} doesn't exist, or they share no history. Choose another branch above.`,
              )
            : comparison.error
        }
        onRetry={() => void comparison.refetch()}
      />
    );
  else
    content = (
      <Container>
        <CommentSkeleton label="Comparing the branches" />
      </Container>
    );

  return (
    <div className="flex flex-col gap-6 pb-10">
      <Container className="flex flex-col gap-4 pt-5 @3xl/pane:pt-6">
        <Link
          to="/$owner/$repo/pulls"
          params={{ owner, repo }}
          className="inline-flex w-fit items-center gap-1.5 rounded-sm text-ui text-muted-foreground outline-none hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring"
        >
          <ArrowLeft className="size-3.5" aria-hidden />
          All pull requests
        </Link>
        <h1 className="text-heading font-[475] tracking-tight">
          {!head || branches ? "New pull request" : "Compare changes"}
        </h1>
        <div className="flex flex-wrap items-center gap-2 rounded-lg bg-muted p-2">
          <Side label="Merge into">
            <RefPicker
              owner={owner}
              repo={repo}
              value={base}
              defaultBranch={repository?.default_branch}
              kinds={["branch"]}
              onChange={(ref) => go(ref, head)}
              className="h-7"
            />
          </Side>
          <ArrowLeft
            className="size-4 shrink-0 text-muted-foreground @max-sm/pane:hidden"
            aria-hidden
          />
          <Side label="from">
            {(forks.length > 0 || head?.owner) && (
              <HeadRepoPicker
                here={{ owner, name: repo }}
                forks={forks}
                value={{ owner: headRepo.owner, name: headRepo.repo }}
                onChange={(next, isHere) =>
                  go(
                    base ?? "",
                    // Another repository's branches are other branches: start from its default.
                    isHere
                      ? undefined
                      : {
                          owner: next.owner,
                          repo: next.name === repo ? undefined : next.name,
                          ref: repository?.default_branch ?? "main",
                        },
                  )
                }
              />
            )}
            <RefPicker
              key={`${headRepo.owner}/${headRepo.repo}`}
              owner={headRepo.owner}
              repo={headRepo.repo}
              value={head?.ref}
              defaultBranch={undefined}
              kinds={["branch"]}
              onChange={(ref) => go(base ?? "", { ...head, ref })}
              className="h-7"
            />
          </Side>
          {head && base && !head.owner && (
            <TipButton
              icon={ArrowLeftRight}
              label="Swap the branches"
              onClick={() => go(head.ref, { ref: base })}
            />
          )}
        </div>
        {repository?.parent && (
          <p className="text-ui text-muted-foreground">
            This is a fork.{" "}
            <Link
              to="/$owner/$repo/compare/$"
              params={{
                owner: repository.parent.owner.login,
                repo: repository.parent.name,
                _splat: formatCompareRange(
                  repository.parent.default_branch,
                  head && !head.owner
                    ? {
                        owner,
                        repo: repository.parent.name === repo ? undefined : repo,
                        ref: head.ref,
                      }
                    : undefined,
                ),
              }}
              className="text-foreground underline-offset-2 hover:underline"
            >
              Open the pull request in {repository.parent.full_name} instead
            </Link>
          </p>
        )}
      </Container>
      {content}
    </div>
  );
}

/** Where the head branch lives. A renamed fork is only known by our own list. */
function headRepository(here: Where, head: CompareHead | undefined, forks: HeadRepo[]): Where {
  if (!head?.owner) return here;
  const fork = forks.find((f) => f.owner.toLowerCase() === head.owner?.toLowerCase());
  return { owner: head.owner, repo: head.repo ?? fork?.name ?? here.repo };
}

function Side({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      <span className="text-ui text-muted-foreground">{label}</span>
      {children}
    </div>
  );
}

function HeadRepoPicker({
  here,
  forks,
  value,
  onChange,
}: {
  here: HeadRepo;
  forks: HeadRepo[];
  value: HeadRepo;
  onChange: (next: HeadRepo, isHere: boolean) => void;
}) {
  const name = (r: HeadRepo) => `${r.owner}/${r.name}`;
  // One from a link needn't be a fork of yours.
  const options = [...new Map([here, ...forks, value].map((r) => [name(r).toLowerCase(), r]))];
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm" className="h-7 min-w-0 max-w-56 font-mono">
          <span className="truncate">{name(value)}</span>
          <ChevronDown data-icon="inline-end" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <DropdownMenuRadioGroup
          value={name(value).toLowerCase()}
          onValueChange={(key) => {
            const next = options.find(([k]) => k === key)?.[1];
            if (next) onChange(next, next === here || name(next) === name(here));
          }}
        >
          {options.map(([key, option]) => (
            <DropdownMenuRadioItem key={key} value={key} className="font-mono">
              {name(option)}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function ChooseHead({ owner, repo, base }: Where & { base: string | undefined }) {
  const push = useRecentPush(owner, repo, base).data;
  return (
    <EmptyState
      icon={GitCompare}
      title="Choose the branch to merge"
      description="Its commits and changes show here, ready for a pull request."
      action={
        push &&
        base && (
          <Button asChild variant="secondary" size="sm">
            <Link
              to="/$owner/$repo/compare/$"
              params={{ owner, repo, _splat: formatCompareRange(base, { ref: push.branch }) }}
              replace
            >
              Use <span className="font-mono">{push.branch}</span>, which you just pushed
            </Link>
          </Button>
        )
      }
    />
  );
}

function Compared({
  owner,
  repo,
  base,
  head,
  comparison,
  canCreate,
  onSwap,
}: Where & {
  base: string;
  head: CompareHead;
  comparison: BranchComparison;
  canCreate: boolean;
  onSwap: (() => void) | undefined;
}) {
  const setup = useCompareSetup(owner, repo);
  const open = useOpenPullsFrom(owner, repo, canCreate ? head : undefined);
  const existing = open.data?.find((pr) => pr.base.ref === base);
  const elsewhere = open.data?.filter((pr) => pr.base.ref !== base) ?? [];
  const { files, commits, total_commits: total } = comparison;
  const diffFiles = useMemo(() => files.map(toDiffLayoutFile), [files]);

  if (comparison.ahead_by === 0)
    return (
      <EmptyState
        icon={GitCompare}
        title="Nothing to merge"
        description={
          comparison.behind_by > 0
            ? `${shortRef(base)} already has every commit of ${shortRef(formatHead(head))}, and ${comparison.behind_by.toLocaleString()} more.`
            : `${shortRef(base)} and ${shortRef(formatHead(head))} are the same.`
        }
        action={
          comparison.behind_by > 0 &&
          onSwap && (
            <Button variant="secondary" size="sm" onClick={onSwap}>
              <ArrowLeftRight data-icon="inline-start" />
              Compare the other way
            </Button>
          )
        }
      />
    );

  return (
    <>
      <Container className="flex flex-col gap-6">
        {elsewhere.map((pr) => (
          <OpenPull
            key={pr.number}
            owner={owner}
            repo={repo}
            pr={pr}
            lead={`Already open into ${pr.base.ref}`}
          />
        ))}
        {existing ? (
          <OpenPull
            owner={owner}
            repo={repo}
            pr={existing}
            lead="This branch already has a pull request"
          />
        ) : (
          canCreate &&
          // Wait for the template and the check above: the form starts from them.
          (setup.isPending || open.isPending ? (
            <CommentSkeleton label="Preparing the pull request" />
          ) : (
            <>
              {setup.isError && (
                <p role="status" className="text-ui text-muted-foreground">
                  Couldn't load the pull request template.{" "}
                  <button
                    type="button"
                    onClick={() => void setup.refetch()}
                    className="rounded-sm text-foreground underline-offset-2 outline-none hover:underline focus-visible:ring-1 focus-visible:ring-ring"
                  >
                    Try again
                  </button>
                </p>
              )}
              <CreatePullForm
                key={formatCompareRange(base, head)}
                owner={owner}
                repo={repo}
                base={base}
                head={head}
                commits={commits}
                templates={setup.data?.templates ?? NO_TEMPLATES}
              />
            </>
          ))
        )}
        <Commits owner={owner} repo={repo} commits={commits} total={total} />
      </Container>
      {files.length > 0 ? (
        <DiffLayout
          files={diffFiles}
          initialSidebarOpen={files.length > 1}
          owner={owner}
          repo={repo}
          headRef={head.owner ? commits.at(-1)?.sha : head.ref}
          baseRef={base}
          headSha={commits.at(-1)?.sha}
          baseSha={comparison.merge_base_commit.sha}
          notice={
            files.length >= FILE_LIMIT && (
              <p className="rounded-lg bg-muted px-4 py-2.5 text-ui text-muted-foreground">
                Showing the first {FILE_LIMIT} files. GitHub doesn't list more when comparing
                branches; the pull request shows them all.
              </p>
            )
          }
        />
      ) : (
        <EmptyState
          icon={FileDiffIcon}
          title="No file changes"
          description="These commits cancel out or only record a merge."
        />
      )}
    </>
  );
}

const NO_TEMPLATES: never[] = [];
const shortRef = (ref: string) => (isCommit(ref) ? ref.slice(0, 7) : ref);

function OpenPull({
  owner,
  repo,
  pr,
  lead,
}: Where & { pr: { number: number; title: string }; lead: string }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-border px-4 py-3">
      <GitPullRequest className="size-4 shrink-0 text-(--color-success)" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="text-caption text-muted-foreground">{lead}</p>
        <p className="text-body font-[475] [overflow-wrap:anywhere]">
          {pr.title} <span className="font-mono text-muted-foreground">#{pr.number}</span>
        </p>
      </div>
      <Button asChild variant="outline" size="sm">
        <Link to="/$owner/$repo/pull/$number" params={{ owner, repo, number: pr.number }}>
          View pull request
        </Link>
      </Button>
    </div>
  );
}

function Commits({
  owner,
  repo,
  commits,
  total,
}: Where & { commits: BranchComparison["commits"]; total: number }) {
  const [all, setAll] = useState(false);
  const shown = useMemo(() => (all ? commits : commits.slice(0, COMMITS_SHOWN)), [all, commits]);
  const shas = useMemo(() => shown.map((commit) => commit.sha), [shown]);
  const checks = useCommitChecks(owner, repo, shas);
  return (
    <section aria-labelledby="compare-commits" className="flex flex-col gap-1">
      <h2 id="compare-commits" className="flex items-baseline gap-2 text-body font-medium">
        Commits
        <span className="text-caption font-normal tabular-nums text-muted-foreground">
          {total.toLocaleString()}
        </span>
      </h2>
      <div className="-mx-3 flex flex-col">
        {shown.map((commit) => (
          <CommitRow
            key={commit.sha}
            commit={commit}
            owner={owner}
            repo={repo}
            checks={checks[commit.sha]}
          />
        ))}
      </div>
      {!all && commits.length > shown.length && (
        <Button variant="ghost" size="sm" className="w-fit" onClick={() => setAll(true)}>
          Show {(commits.length - shown.length).toLocaleString()} more
        </Button>
      )}
      {all && total > commits.length && (
        <p className="text-caption text-muted-foreground">
          Showing the first {commits.length.toLocaleString()} of {total.toLocaleString()}.
        </p>
      )}
    </section>
  );
}

function toDiffLayoutFile(file: PrFile): DiffLayoutFile {
  const { filename, additions, deletions, patch, previous_filename, status } = file;
  return {
    filename,
    additions,
    deletions,
    patch,
    lang: detectLang(filename),
    previousFilename: previous_filename,
    status: status === "changed" || status === "unchanged" ? "modified" : status,
  };
}
