import { Link } from "@tanstack/react-router";
import { FileArchive, Plus, Search, Tag, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { EmptyState, ErrorState } from "@/app/components/PageState";
import { LoadMore } from "@/app/components/repo/LoadMore";
import { Button } from "@/app/components/ui/button";
import { Container } from "@/app/components/ui/Container";
import { ConfirmDialog } from "@/app/components/ui/confirm-dialog";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/app/components/ui/input-group";
import { ShaChip } from "@/app/components/ui/ShaChip";
import { Skeleton, SkeletonGroup } from "@/app/components/ui/skeleton";
import { useDebouncedValue } from "@/app/hooks/useDebouncedValue";
import { useListNavigation } from "@/app/hooks/useListNavigation";
import { useRepo } from "@/app/hooks/useRepo";
import { type TagOverview, useDeleteRef, useTagPages } from "@/app/hooks/useRepoRefs";
import { formatFullDate, formatRelativeTime } from "@/app/lib/time";

export function TagsPage({ owner, repo }: { owner: string; repo: string }) {
  const [query, setQuery] = useState("");
  const tags = useTagPages(owner, repo, useDebouncedValue(query.trim(), 200));
  const { data: repoData } = useRepo(owner, repo);
  const canPush = !!repoData?.permissions?.push && !repoData.archived;
  const [deleting, setDeleting] = useState<TagOverview | null>(null);
  const remove = useDeleteRef(owner, repo, "tag");
  const all = tags.data?.pages.flatMap((page) => page.tags) ?? [];
  const total = tags.data?.pages[0]?.total;
  useListNavigation(!tags.isPending);

  return (
    <Container className="flex flex-col gap-4 py-6">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-title font-medium">Tags</h1>
        {total !== undefined && (
          <span className="font-mono text-caption text-muted-foreground tabular-nums">
            {total.toLocaleString()}
          </span>
        )}
        <Button asChild size="sm" variant="ghost" className="ml-auto">
          <Link to="/$owner/$repo/releases" params={{ owner, repo }}>
            Releases
          </Link>
        </Button>
      </div>
      <InputGroup className="h-8">
        <InputGroupAddon>
          <Search />
        </InputGroupAddon>
        <InputGroupInput
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Find a tag"
          aria-label="Find a tag"
        />
      </InputGroup>

      {tags.isError && !tags.data ? (
        <ErrorState
          title="Couldn't load tags"
          error={tags.error}
          onRetry={() => void tags.refetch()}
          className="py-16"
        />
      ) : tags.isPending ? (
        <SkeletonGroup
          label="Loading tags"
          className="divide-y divide-border rounded-md border border-border"
        >
          {[1, 2, 3, 4, 5, 6].map((n) => (
            <div key={n} className="flex flex-col gap-2 px-3 py-2.5">
              <Skeleton className="h-3.5 w-24" />
              <Skeleton className="h-3 w-56" />
            </div>
          ))}
        </SkeletonGroup>
      ) : all.length === 0 ? (
        <EmptyState
          icon={Tag}
          title={query ? `No tag matches "${query.trim()}"` : "No tags yet"}
          description={query ? undefined : "Tags mark a commit, usually a version."}
          className="py-16"
        />
      ) : (
        <div className="divide-y divide-border rounded-md border border-border">
          {all.map((tag) => (
            <div
              key={tag.name}
              className="flex items-center gap-2 px-3 py-2.5 transition-colors hover:bg-muted"
            >
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <Link
                  to="/$owner/$repo/code"
                  params={{ owner, repo }}
                  search={{ branch: tag.name }}
                  data-keyboard-list-item
                  className="self-start max-w-full truncate rounded-sm font-mono text-ui outline-none hover:underline focus-visible:ring-1 focus-visible:ring-ring"
                >
                  {tag.name}
                </Link>
                <p className="flex min-w-0 gap-1.5 text-caption text-muted-foreground">
                  {tag.date && (
                    <span className="shrink-0" title={formatFullDate(tag.date)}>
                      {formatRelativeTime(tag.date)}
                    </span>
                  )}
                  <span className="truncate">{tag.message}</span>
                </p>
              </div>
              {tag.hasRelease ? (
                <Button asChild size="xs" variant="secondary">
                  <Link
                    to="/$owner/$repo/releases/tag/$tag"
                    params={{ owner, repo, tag: tag.name }}
                  >
                    Release
                  </Link>
                </Button>
              ) : (
                canPush && (
                  <Button asChild size="xs" variant="ghost">
                    <Link
                      to="/$owner/$repo/releases/new"
                      params={{ owner, repo }}
                      search={{ tag: tag.name }}
                      aria-label={`Write a release for ${tag.name}`}
                    >
                      <Plus data-icon="inline-start" />
                      Release
                    </Link>
                  </Button>
                )
              )}
              <ShaChip
                sha={tag.sha}
                link={{ owner, repo }}
                className="hidden shrink-0 @min-[560px]/pane:inline-flex"
              />
              <Button asChild size="icon-xs" variant="ghost">
                <a
                  href={archiveUrl(owner, repo, tag.name)}
                  target="_blank"
                  rel="noreferrer"
                  aria-label={`Download ${tag.name} as a zip`}
                  title="Download zip"
                >
                  <FileArchive />
                </a>
              </Button>
              {canPush && (
                <Button
                  size="icon-xs"
                  variant="ghost"
                  aria-label={`Delete ${tag.name}`}
                  title="Delete tag"
                  onClick={() => setDeleting(tag)}
                >
                  <Trash2 />
                </Button>
              )}
            </div>
          ))}
        </div>
      )}
      <LoadMore query={tags} label="Load more tags" failure="Couldn't load more tags." />
      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(open) => !open && setDeleting(null)}
        title="Delete this tag?"
        description={
          <>
            <span className="font-mono text-caption break-all">{deleting?.name}</span> is removed
            from GitHub for everyone. The commit it marks stays.
            {deleting?.hasRelease && " Its release becomes a draft."}
          </>
        }
        confirmLabel="Delete tag"
        destructive
        onConfirm={async () => {
          if (!deleting) return;
          await remove.mutateAsync(deleting.name);
          toast.success(`Deleted ${deleting.name}`);
        }}
      />
    </Container>
  );
}

/** github.com signs the browser in itself, so private archives work for its own session. */
export function archiveUrl(owner: string, repo: string, tag: string, format = "zip"): string {
  const path = tag.split("/").map(encodeURIComponent).join("/");
  return `https://github.com/${owner}/${repo}/archive/refs/tags/${path}.${format}`;
}
