import { Link } from "@tanstack/react-router";
import {
  ArrowDown,
  ArrowUp,
  GitBranch,
  GitPullRequest,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { EmptyState, ErrorState } from "@/app/components/PageState";
import { CheckMark } from "@/app/components/repo/CommitBadges";
import { comparePath } from "@/app/components/repo/CommitDialog";
import { RefPicker } from "@/app/components/repo/RefPicker";
import { Badge } from "@/app/components/ui/badge";
import { Button } from "@/app/components/ui/button";
import { Container } from "@/app/components/ui/Container";
import { ConfirmDialog } from "@/app/components/ui/confirm-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/app/components/ui/dialog";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/app/components/ui/field";
import { Input } from "@/app/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/app/components/ui/input-group";
import { Skeleton, SkeletonGroup } from "@/app/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/app/components/ui/tabs";
import { useListNavigation } from "@/app/hooks/useListNavigation";
import { useMe } from "@/app/hooks/useMe";
import { useRepo } from "@/app/hooks/useRepo";
import {
  type BranchGroup,
  type BranchOverview,
  type Divergence,
  refNameProblem,
  selectBranches,
  useBranchPages,
  useCreateBranch,
  useDeleteRef,
  useDivergence,
} from "@/app/hooks/useRepoRefs";
import { useCanMutate } from "@/app/lib/connectivity";
import { describeError } from "@/app/lib/github/errors";
import { formatRelativeTime } from "@/app/lib/time";

const PAGE = 50;
/** Past this the counts would cost a request per 100 branches; a link to one still works. */
const MAX_LOADED = 3000;

const GROUPS: { id: BranchGroup; label: string }[] = [
  { id: "active", label: "Active" },
  { id: "yours", label: "Yours" },
  { id: "stale", label: "Stale" },
  { id: "all", label: "All" },
];

const EMPTY: Record<BranchGroup, string> = {
  yours: "None of the branches here has a last commit by you",
  active: "No branch has had a commit in the last three months",
  stale: "Every branch has had a commit in the last three months",
  all: "No branches yet",
};

export function BranchesPage({
  owner,
  repo,
  group,
  query,
  onChange,
}: {
  owner: string;
  repo: string;
  group: BranchGroup;
  query: string;
  onChange: (next: { group?: BranchGroup; q?: string }) => void;
}) {
  const { data: repoData } = useRepo(owner, repo);
  const { data: me } = useMe();
  const pages = useBranchPages(owner, repo);
  const { hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage } = pages;
  const branches = useMemo(() => pages.data?.pages.flatMap((p) => p.branches) ?? [], [pages.data]);
  const total = pages.data?.pages[0]?.total;
  const capped = branches.length >= MAX_LOADED;
  // GitHub lists branches by name only; ordering them by date needs them all.
  useEffect(() => {
    if (hasNextPage && !isFetchingNextPage && !isFetchNextPageError && !capped)
      void fetchNextPage();
  }, [hasNextPage, isFetchingNextPage, isFetchNextPageError, capped, fetchNextPage]);

  const [limit, setLimit] = useState(PAGE);
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState<BranchOverview | null>(null);
  const canPush = !!repoData?.permissions?.push && !repoData.archived;
  const { canMutate, reason } = useCanMutate();
  const defaultBranch = repoData?.default_branch;

  const selected = useMemo(
    () =>
      selectBranches(branches, group, {
        me: me?.login,
        defaultBranch,
        query,
        now: Date.now(),
      }),
    [branches, group, me?.login, defaultBranch, query],
  );
  const shown = selected.slice(0, limit);
  const main = pages.data?.pages[0]?.main;
  const divergence = useDivergence(
    owner,
    repo,
    defaultBranch,
    shown.filter((b) => b.name !== defaultBranch).map((b) => b.name),
  );
  const create = useCreateBranch(owner, repo);
  const remove = useDeleteRef(owner, repo, "branch");
  useListNavigation(!pages.isPending);

  async function deleteBranch(branch: BranchOverview) {
    await remove.mutateAsync(branch.name);
    toast.success(`Deleted ${branch.name}`, {
      duration: 15_000,
      action: {
        label: "Restore",
        onClick: () =>
          create.mutate(
            { name: branch.name, sha: branch.sha },
            {
              onSuccess: () => toast.success(`Restored ${branch.name}`),
              onError: (error) =>
                toast.error(`Couldn't restore ${branch.name}`, {
                  description: describeError(error),
                }),
            },
          ),
      },
    });
  }

  const row = (branch: BranchOverview) => (
    <BranchRow
      key={branch.name}
      owner={owner}
      repo={repo}
      branch={branch}
      defaultBranch={defaultBranch}
      divergence={divergence.data?.[branch.name]}
      onDelete={
        canPush && branch.name !== defaultBranch && !branch.isProtected
          ? () => setDeleting(branch)
          : undefined
      }
    />
  );

  return (
    <Container className="flex flex-col gap-4 py-6">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-title font-medium">Branches</h1>
        {total !== undefined && (
          <span className="font-mono text-caption text-muted-foreground tabular-nums">
            {total.toLocaleString()}
          </span>
        )}
        {canPush && (
          <Button
            size="sm"
            className="ml-auto"
            disabled={!canMutate}
            title={reason}
            onClick={() => setCreating(true)}
          >
            <Plus data-icon="inline-start" />
            New branch
          </Button>
        )}
      </div>

      {pages.isError && !pages.data ? (
        <ErrorState
          title="Couldn't load branches"
          error={pages.error}
          onRetry={() => void pages.refetch()}
          className="py-16"
        />
      ) : (
        <>
          {main && !query && group !== "all" && (
            <div className="rounded-md border border-border">{row(main)}</div>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <Tabs
              value={group}
              onValueChange={(next) => {
                setLimit(PAGE);
                onChange({ group: next as BranchGroup });
              }}
            >
              <TabsList>
                {GROUPS.map(({ id, label }) => (
                  <TabsTrigger key={id} value={id}>
                    {label}
                  </TabsTrigger>
                ))}
              </TabsList>
            </Tabs>
            <InputGroup className="h-8 min-w-0 flex-1 basis-48">
              <InputGroupAddon>
                <Search />
              </InputGroupAddon>
              <InputGroupInput
                type="search"
                value={query}
                onChange={(e) => {
                  setLimit(PAGE);
                  onChange({
                    q: e.target.value || undefined,
                    // Someone looking for a name doesn't know which group it is in.
                    ...(e.target.value && !query ? { group: "all" as const } : {}),
                  });
                }}
                placeholder="Find a branch"
                aria-label="Find a branch"
              />
            </InputGroup>
          </div>

          {pages.isPending ? (
            <BranchListSkeleton />
          ) : shown.length > 0 ? (
            <div className="divide-y divide-border rounded-md border border-border">
              {shown.map(row)}
            </div>
          ) : hasNextPage && !capped && !isFetchNextPageError ? (
            <BranchListSkeleton />
          ) : (
            <EmptyState
              icon={GitBranch}
              title={query ? `No branch matches "${query}"` : EMPTY[group]}
              className="py-16"
            />
          )}

          {isFetchNextPageError ? (
            <p className="flex flex-wrap items-center gap-2 text-ui text-muted-foreground">
              Loaded {branches.length.toLocaleString()} of {total?.toLocaleString()} branches, then
              a request failed.
              <Button size="xs" variant="secondary" onClick={() => void fetchNextPage()}>
                Try again
              </Button>
            </p>
          ) : capped && hasNextPage ? (
            <p className="text-ui text-muted-foreground">
              Showing the first {branches.length.toLocaleString()} of {total?.toLocaleString()}{" "}
              branches by name. The branch picker on the Code page searches all of them.
            </p>
          ) : (
            hasNextPage && (
              <p role="status" className="text-ui text-muted-foreground tabular-nums">
                Reading branches… {branches.length.toLocaleString()} of {total?.toLocaleString()}
              </p>
            )
          )}
          {selected.length > limit && (
            <Button
              size="sm"
              variant="secondary"
              className="self-center"
              onClick={() => setLimit(limit + PAGE)}
            >
              Show {Math.min(PAGE, selected.length - limit)} more
            </Button>
          )}
        </>
      )}

      {creating && (
        <NewBranchDialog
          owner={owner}
          repo={repo}
          defaultBranch={defaultBranch}
          onClose={() => setCreating(false)}
        />
      )}
      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(open) => !open && setDeleting(null)}
        title="Delete this branch?"
        description={
          <>
            <span className="font-mono text-caption break-all">{deleting?.name}</span> is removed
            from GitHub for everyone.
            {deleting?.pull?.state === "OPEN" &&
              ` Pull request #${deleting.pull.number} is open from it and will be closed.`}
            {!!deleting &&
              !!divergence.data?.[deleting.name]?.ahead &&
              deleting.pull?.state !== "MERGED" &&
              ` It has ${divergence.data[deleting.name]?.ahead} commits that aren't in ${defaultBranch}.`}{" "}
            You can restore it right after.
          </>
        }
        confirmLabel="Delete branch"
        destructive
        onConfirm={() => (deleting ? deleteBranch(deleting) : undefined)}
      />
    </Container>
  );
}

const PULL_LABEL = { OPEN: "Open", CLOSED: "Closed", MERGED: "Merged" };

function BranchRow({
  owner,
  repo,
  branch,
  defaultBranch,
  divergence,
  onDelete,
}: {
  owner: string;
  repo: string;
  branch: BranchOverview;
  defaultBranch: string | undefined;
  divergence: Divergence | undefined;
  onDelete: (() => void) | undefined;
}) {
  const isDefault = branch.name === defaultBranch;
  return (
    <div className="flex items-center gap-3 px-3 py-2.5 transition-colors hover:bg-muted">
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex min-w-0 items-center gap-2">
          <Link
            to="/$owner/$repo/code"
            params={{ owner, repo }}
            search={{ branch: isDefault ? undefined : branch.name }}
            data-keyboard-list-item
            title={branch.name}
            className="min-w-0 truncate rounded-sm font-mono text-ui outline-none hover:underline focus-visible:ring-1 focus-visible:ring-ring"
          >
            {branch.name}
          </Link>
          {isDefault && <Badge variant="secondary">Default</Badge>}
          {branch.isProtected && (
            <span title="Protected" className="shrink-0">
              <ShieldCheck className="size-3.5 text-muted-foreground" aria-label="Protected" />
            </span>
          )}
          <CheckMark state={branch.checks} />
        </div>
        <p className="flex min-w-0 gap-1.5 text-caption text-muted-foreground">
          {branch.date && (
            <span className="shrink-0">Updated {formatRelativeTime(branch.date)}</span>
          )}
          {branch.author && <span className="shrink-0">by {branch.author.name}</span>}
          <span className="hidden truncate @3xl/pane:inline">{branch.headline}</span>
        </p>
      </div>
      {!isDefault && divergence && (
        <span
          className="hidden shrink-0 font-mono text-caption text-muted-foreground tabular-nums @min-[560px]/pane:inline"
          title={`${divergence.behind} commits behind and ${divergence.ahead} ahead of ${defaultBranch}`}
        >
          <ArrowDown className="inline size-3" aria-label="Behind" />
          {divergence.behind.toLocaleString()}{" "}
          <ArrowUp className="ml-1 inline size-3" aria-label="Ahead" />
          {divergence.ahead.toLocaleString()}
        </span>
      )}
      {branch.pull && !isDefault ? (
        <Link
          to="/$owner/$repo/pull/$number"
          params={{ owner, repo, number: branch.pull.number }}
          title={branch.pull.title}
          className="flex shrink-0 items-center gap-1 rounded-sm text-caption text-muted-foreground outline-none hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring"
        >
          <GitPullRequest className="size-3.5" aria-hidden />
          <span className="font-mono">#{branch.pull.number}</span>
          <span className="hidden @min-[560px]/pane:inline">
            {branch.pull.state === "OPEN" && branch.pull.isDraft
              ? "Draft"
              : PULL_LABEL[branch.pull.state]}
          </span>
        </Link>
      ) : (
        !isDefault &&
        defaultBranch &&
        !!divergence?.ahead && (
          <Button
            asChild
            size="xs"
            variant="ghost"
            className="hidden @min-[560px]/pane:inline-flex"
          >
            <Link to={comparePath(owner, repo, branch.name, defaultBranch) as string}>
              Open pull request
            </Link>
          </Button>
        )
      )}
      {onDelete && (
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label={`Delete ${branch.name}`}
          title="Delete branch"
          onClick={onDelete}
        >
          <Trash2 />
        </Button>
      )}
    </div>
  );
}

function NewBranchDialog({
  owner,
  repo,
  defaultBranch,
  onClose,
}: {
  owner: string;
  repo: string;
  defaultBranch: string | undefined;
  onClose: () => void;
}) {
  const [name, setName] = useState("");
  const [from, setFrom] = useState<string>();
  const [touched, setTouched] = useState(false);
  const create = useCreateBranch(owner, repo);
  const problem = refNameProblem(name.trim());
  const base = from ?? defaultBranch;
  const { canMutate, reason } = useCanMutate();
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-[420px]">
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            setTouched(true);
            if (problem || !base) return;
            create.mutate(
              { name: name.trim(), from: base },
              {
                onSuccess: (created) => {
                  toast.success(`Created ${created}`);
                  onClose();
                },
              },
            );
          }}
        >
          <DialogHeader>
            <DialogTitle>New branch</DialogTitle>
            <DialogDescription>
              It starts where the branch or tag you pick is now.
            </DialogDescription>
          </DialogHeader>
          <FieldGroup>
            <Field data-invalid={touched && !!problem}>
              <FieldLabel htmlFor="new-branch-name">Name</FieldLabel>
              <Input
                id="new-branch-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                aria-invalid={touched && !!problem}
                autoFocus
                autoComplete="off"
                spellCheck={false}
                className="font-mono"
              />
              {touched && problem && <FieldError>{problem}</FieldError>}
            </Field>
            <Field>
              <FieldLabel>From</FieldLabel>
              <RefPicker
                owner={owner}
                repo={repo}
                value={base}
                defaultBranch={defaultBranch}
                onChange={setFrom}
                className="max-w-full self-start"
              />
            </Field>
            {create.isError && <FieldError>{describeError(create.error)}</FieldError>}
          </FieldGroup>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={create.isPending || !base || !canMutate} title={reason}>
              {create.isPending ? "Creating…" : "Create branch"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function BranchListSkeleton() {
  return (
    <SkeletonGroup
      label="Loading branches"
      className="divide-y divide-border rounded-md border border-border"
    >
      {[34, 46, 28, 52, 40, 31].map((width) => (
        <div key={width} className="flex flex-col gap-2 px-3 py-2.5">
          <Skeleton className="h-3.5" style={{ width: `${width}%` }} />
          <Skeleton className="h-3 w-40" />
        </div>
      ))}
    </SkeletonGroup>
  );
}
