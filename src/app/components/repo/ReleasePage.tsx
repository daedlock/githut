import { Link, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, Pencil, Tag, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { EmptyState, ErrorState } from "@/app/components/PageState";
import { ReleaseCard, ReleaseSkeleton } from "@/app/components/repo/ReleaseCard";
import { Button } from "@/app/components/ui/button";
import { Container } from "@/app/components/ui/Container";
import { ConfirmDialog } from "@/app/components/ui/confirm-dialog";
import { useRepo } from "@/app/hooks/useRepo";
import { useDeleteRelease, useLatestRelease, useRelease } from "@/app/hooks/useRepoReleases";
import { errorStatus } from "@/app/lib/github/errors";

export function ReleasePage({
  owner,
  repo,
  tag,
  id,
}: {
  owner: string;
  repo: string;
  tag: string;
  id?: number;
}) {
  const release = useRelease(owner, repo, tag, id);
  const { data: latest } = useLatestRelease(owner, repo);
  const { data: repoData } = useRepo(owner, repo);
  const canPush = !!repoData?.permissions?.push && !repoData.archived;
  const remove = useDeleteRelease(owner, repo);
  const [deleting, setDeleting] = useState(false);
  const navigate = useNavigate();

  return (
    <Container className="flex flex-col gap-4 py-6">
      <div className="flex flex-wrap items-center gap-2">
        <Button asChild size="sm" variant="ghost" className="-ml-2">
          <Link to="/$owner/$repo/releases" params={{ owner, repo }}>
            <ArrowLeft data-icon="inline-start" />
            Releases
          </Link>
        </Button>
        {canPush && release.data && (
          <div className="ml-auto flex items-center gap-2">
            <Button asChild size="sm" variant="secondary">
              <Link
                to="/$owner/$repo/releases/edit/$tag"
                params={{ owner, repo, tag }}
                search={{ id: release.data.id }}
              >
                <Pencil data-icon="inline-start" />
                Edit
              </Link>
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setDeleting(true)}>
              <Trash2 data-icon="inline-start" />
              Delete
            </Button>
          </div>
        )}
      </div>
      {release.data ? (
        <ReleaseCard
          owner={owner}
          repo={repo}
          release={release.data}
          isLatest={release.data.id === latest?.id}
        />
      ) : release.isError ? (
        errorStatus(release.error) === 404 ? (
          <EmptyState
            icon={Tag}
            title={`No release for ${tag}`}
            description="It may have been deleted, or the tag never had one."
            action={
              <Button asChild size="sm" variant="secondary">
                <Link to="/$owner/$repo/code" params={{ owner, repo }} search={{ branch: tag }}>
                  Browse the code at this tag
                </Link>
              </Button>
            }
            className="py-16"
          />
        ) : (
          <ErrorState
            title="Couldn't load this release"
            error={release.error}
            onRetry={() => void release.refetch()}
            className="py-16"
          />
        )
      ) : (
        <ReleaseSkeleton />
      )}
      <ConfirmDialog
        open={deleting}
        onOpenChange={setDeleting}
        title={`Delete ${release.data?.name || tag}?`}
        description={
          release.data?.draft
            ? "The draft, its notes and its files are gone for good."
            : "The notes and files are gone for good. The tag stays."
        }
        confirmLabel="Delete release"
        destructive
        onConfirm={async () => {
          if (!release.data) return;
          await remove.mutateAsync(release.data.id);
          toast.success("Release deleted");
          void navigate({ to: "/$owner/$repo/releases", params: { owner, repo }, replace: true });
        }}
      />
    </Container>
  );
}
