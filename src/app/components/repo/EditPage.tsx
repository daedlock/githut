import { Link, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, FileX2, GitFork, Lock } from "lucide-react";
import { type ReactNode, useState } from "react";
import { EmptyState, ErrorState } from "@/app/components/PageState";
import { editProblem } from "@/app/components/repo/editorText";
import { FileEditor } from "@/app/components/repo/FileEditor";
import { FileUploader } from "@/app/components/repo/FileUploader";
import { ForkDialog } from "@/app/components/repo/ForkDialog";
import { Button } from "@/app/components/ui/button";
import { Container } from "@/app/components/ui/Container";
import { Skeleton, SkeletonGroup } from "@/app/components/ui/skeleton";
import { useRepo } from "@/app/hooks/useRepo";
import { useRepoFile } from "@/app/hooks/useRepoFile";
import { useMyForks } from "@/app/hooks/useRepoFork";
import { useIsBranch, useRefCounts } from "@/app/hooks/useRepoRefs";
import { errorStatus } from "@/app/lib/github/errors";

type EditPageProps = {
  owner: string;
  repo: string;
  path?: string;
  branch?: string;
  action?: "new" | "upload";
};

const TITLE = { new: "New file", upload: "Upload files", edit: "Edit file" };

export function EditPage({ owner, repo, path = "", branch: asked, action }: EditPageProps) {
  const repoQuery = useRepo(owner, repo);
  const data = repoQuery.data;
  const branch = asked ?? data?.default_branch;
  const canPush = !!data?.permissions?.push;
  const counts = useRefCounts(owner, repo);
  // A first commit gives the repository a branch while its page is still
  // finishing up, so a page that began empty stays that way until it is left.
  const target = `${owner}/${repo}@${branch}`;
  const [emptyTarget, setEmptyTarget] = useState<string>();
  if (counts.data?.branches === 0 && emptyTarget !== target) setEmptyTarget(target);
  const empty = emptyTarget === target;
  const isBranch = useIsBranch(owner, repo, branch);

  let body: ReactNode;
  if (repoQuery.isError && !data)
    body = (
      <ErrorState
        title={`Couldn't open ${owner}/${repo}`}
        error={repoQuery.error}
        onRetry={() => void repoQuery.refetch()}
        className="py-16"
      />
    );
  else if (!data || !branch) body = <EditSkeleton />;
  else if (data.archived)
    body = (
      <EmptyState
        icon={Lock}
        title="This repository is archived"
        description="Its files can be read but not changed."
        className="py-16"
      />
    );
  else if (!canPush)
    body = (
      <EditInFork
        owner={owner}
        repo={repo}
        defaultBranch={data.default_branch}
        search={{ path: path || undefined, action }}
        branch={asked}
      />
    );
  else if (counts.isError || isBranch.isError)
    body = (
      <ErrorState
        title={`Couldn't check ${branch}`}
        error={counts.error ?? isBranch.error}
        onRetry={() => {
          void counts.refetch();
          void isBranch.refetch();
        }}
        className="py-16"
      />
    );
  else if (counts.isPending || isBranch.isPending) body = <EditSkeleton />;
  else if (!empty && !isBranch.data)
    body = (
      <EmptyState
        icon={Lock}
        title={`${branch} isn't a branch`}
        description="Tags and single commits can't be changed. Edit the file on a branch instead."
        action={
          <Button asChild size="sm" variant="secondary">
            <Link
              to="/$owner/$repo/edit"
              params={{ owner, repo }}
              search={{ path: path || undefined, branch: data.default_branch, action }}
            >
              Use {data.default_branch}
            </Link>
          </Button>
        }
        className="py-16"
      />
    );
  else if (action === "upload")
    body = (
      <FileUploader owner={owner} repo={repo} branch={branch} directory={path} empty={empty} />
    );
  else if (action === "new")
    body = (
      <FileEditor
        owner={owner}
        repo={repo}
        branch={branch}
        directory={path}
        empty={empty}
        onReload={async () => {}}
      />
    );
  else body = <EditExisting owner={owner} repo={repo} branch={branch} path={path} />;

  return (
    <Container className="flex flex-col gap-4 py-6">
      <Button asChild size="sm" variant="ghost" className="-ml-2 self-start">
        <Link
          to="/$owner/$repo/code"
          params={{ owner, repo }}
          search={{
            branch: asked,
            path: path || undefined,
            view: path && !action ? "blob" : undefined,
          }}
        >
          <ArrowLeft data-icon="inline-start" />
          Code
        </Link>
      </Button>
      <h1 className="text-title font-medium">{TITLE[action ?? "edit"]}</h1>
      {body}
    </Container>
  );
}

function EditExisting({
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
  const file = useRepoFile(owner, repo, path, branch);
  if (file.data) {
    const problem = editProblem(file.data);
    if (problem)
      return (
        <EmptyState
          icon={FileX2}
          title="This file can't be edited here"
          description={problem}
          className="py-16"
        />
      );
    return (
      <FileEditor
        owner={owner}
        repo={repo}
        branch={branch}
        file={file.data}
        empty={false}
        onReload={() => file.refetch()}
      />
    );
  }
  if (!path || errorStatus(file.error) === 404)
    return (
      <EmptyState
        icon={FileX2}
        title={path ? "This file isn't on the branch" : "No file was chosen"}
        description={
          path
            ? `${path} doesn't exist on ${branch}. It may have been moved or deleted.`
            : undefined
        }
        className="py-16"
      />
    );
  if (file.isError)
    return (
      <ErrorState
        title="Couldn't load this file"
        error={file.error}
        onRetry={() => void file.refetch()}
        className="py-16"
      />
    );
  return <EditSkeleton />;
}

/** Without write access, the change is made in a copy and proposed from there. */
function EditInFork({
  owner,
  repo,
  defaultBranch,
  branch,
  search,
}: {
  owner: string;
  repo: string;
  defaultBranch: string;
  branch: string | undefined;
  search: { path?: string; action?: "new" | "upload" };
}) {
  const forks = useMyForks(owner, repo, true);
  const navigate = useNavigate();
  const [forking, setForking] = useState(false);
  const open = (fullName: string, forkBranch: string) => {
    const [forkOwner = "", forkRepo = ""] = fullName.split("/");
    void navigate({
      to: "/$owner/$repo/edit",
      params: { owner: forkOwner, repo: forkRepo },
      search: { ...search, branch: forkBranch },
    });
  };
  return (
    <>
      <EmptyState
        icon={GitFork}
        title={`You can't commit to ${owner}/${repo}`}
        description={
          branch && branch !== defaultBranch
            ? `Make the change in your fork, then open a pull request. The fork starts from ${defaultBranch}, not ${branch}.`
            : "Make the change in your fork, then open a pull request."
        }
        action={
          <div className="flex flex-wrap justify-center gap-2">
            {forks.data?.map((fork) => (
              <Button
                key={fork.fullName}
                size="sm"
                onClick={() => open(fork.fullName, fork.defaultBranch)}
              >
                Edit in {fork.fullName}
              </Button>
            ))}
            {!forks.isPending && !forks.data?.length && (
              <Button size="sm" onClick={() => setForking(true)}>
                <GitFork data-icon="inline-start" />
                Fork and edit
              </Button>
            )}
          </div>
        }
        className="py-16"
      />
      <ForkDialog
        open={forking}
        onOpenChange={setForking}
        owner={owner}
        repo={repo}
        defaultBranch={defaultBranch}
        onForked={(fork) => open(fork.full_name, fork.default_branch)}
      />
    </>
  );
}

function EditSkeleton() {
  return (
    <SkeletonGroup label="Loading file" className="flex flex-col gap-3">
      <Skeleton className="h-8 w-80 max-w-full" />
      <Skeleton className="h-[60vh] w-full" />
    </SkeletonGroup>
  );
}
