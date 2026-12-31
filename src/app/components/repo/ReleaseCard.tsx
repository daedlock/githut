import { Link } from "@tanstack/react-router";
import { Download, FileArchive, Package, Tag } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { GithubMarkdown } from "@/app/components/GithubMarkdown";
import { archiveUrl } from "@/app/components/repo/TagsPage";
import { Badge } from "@/app/components/ui/badge";
import { Button } from "@/app/components/ui/button";
import { Skeleton, SkeletonGroup } from "@/app/components/ui/skeleton";
import { ProfileLink } from "@/app/components/user/ProfileLink";
import type { Release } from "@/app/hooks/useRepoReleases";
import { cn } from "@/app/lib/cn";
import { formatBytes } from "@/app/lib/github/fileBytes";
import { formatFullDate, formatRelativeTime } from "@/app/lib/time";

/** Notes this tall fold in the list, so one long changelog doesn't bury the rest. */
const FOLD_PX = 420;

export function ReleaseCard({
  owner,
  repo,
  release,
  isLatest,
  collapsed = false,
}: {
  owner: string;
  repo: string;
  release: Release;
  isLatest: boolean;
  /** In a list: the title links to the release and long notes fold. */
  collapsed?: boolean;
}) {
  const title = release.name || release.tag_name;
  const date = release.published_at ?? release.created_at;
  return (
    <article className="min-w-0 rounded-md border border-border">
      <header className="flex flex-col gap-2 border-b border-border px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          {collapsed ? (
            <h2 className="min-w-0 text-title font-medium break-words">
              <Link
                to="/$owner/$repo/releases/tag/$tag"
                params={{ owner, repo, tag: release.tag_name }}
                search={{ id: release.draft ? release.id : undefined }}
                data-keyboard-list-item
                className="rounded-sm outline-none hover:underline focus-visible:ring-1 focus-visible:ring-ring"
              >
                {title}
              </Link>
            </h2>
          ) : (
            <h1 className="min-w-0 text-heading font-semibold break-words">{title}</h1>
          )}
          {isLatest && <Badge variant="secondary">Latest</Badge>}
          {release.draft && <Badge variant="outline">Draft</Badge>}
          {release.prerelease && <Badge variant="outline">Prerelease</Badge>}
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-ui text-muted-foreground">
          {release.draft ? (
            // The tag is only made when the draft is published.
            <span className="flex items-center gap-1.5 font-mono text-caption">
              <Tag className="size-3.5" aria-hidden />
              {release.tag_name}
            </span>
          ) : (
            <Link
              to="/$owner/$repo/code"
              params={{ owner, repo }}
              search={{ branch: release.tag_name }}
              title="Browse the code at this tag"
              className="flex min-w-0 items-center gap-1.5 rounded-sm font-mono text-caption outline-none hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring"
            >
              <Tag className="size-3.5 shrink-0" aria-hidden />
              <span className="truncate">{release.tag_name}</span>
            </Link>
          )}
          <span title={formatFullDate(date)}>
            {release.draft ? "Drafted" : "Released"} {formatRelativeTime(date)}
            {release.author && (
              <>
                {" by "}
                <ProfileLink login={release.author.login} className="text-foreground">
                  {release.author.login}
                </ProfileLink>
              </>
            )}
          </span>
        </div>
      </header>
      <Notes fold={collapsed}>
        {release.body?.trim() ? (
          <GithubMarkdown
            repoContext={{ owner, repo }}
            assetContext={{ owner, repo, ref: release.tag_name, basePath: "" }}
          >
            {release.body}
          </GithubMarkdown>
        ) : (
          <p className="text-ui text-muted-foreground">No notes were written for this release.</p>
        )}
      </Notes>
      <Assets owner={owner} repo={repo} release={release} fold={collapsed} />
    </article>
  );
}

function Notes({ fold, children }: { fold: boolean; children: React.ReactNode }) {
  const [open, setOpen] = useState(!fold);
  const [tall, setTall] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  // Highlighted code and images settle after the first paint, so keep watching.
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node || !fold) return;
    const observer = new ResizeObserver(() => setTall(node.scrollHeight > FOLD_PX + 80));
    observer.observe(node);
    return () => observer.disconnect();
  }, [fold]);
  const folded = tall && !open;
  return (
    <div className="px-4 py-4">
      <div
        className={cn(
          folded && "overflow-hidden [mask-image:linear-gradient(#000_80%,transparent)]",
        )}
        style={folded ? { maxHeight: FOLD_PX } : undefined}
      >
        <div ref={ref} className="readme-prose max-w-none [overflow-wrap:anywhere]">
          {children}
        </div>
      </div>
      {tall && (
        <Button
          size="xs"
          variant="ghost"
          className="mt-2"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {open ? "Show less" : "Show all notes"}
        </Button>
      )}
    </div>
  );
}

/** A list of releases shows this many files of each before "Show all". */
const FOLD_ASSETS = 4;

function Assets({
  owner,
  repo,
  release,
  fold,
}: {
  owner: string;
  repo: string;
  release: Release;
  fold: boolean;
}) {
  const [open, setOpen] = useState(!fold);
  const canFold = fold && release.assets.length > FOLD_ASSETS + 1;
  const assets = canFold && !open ? release.assets.slice(0, FOLD_ASSETS) : release.assets;
  const downloads = release.assets.reduce((sum, asset) => sum + asset.download_count, 0);
  if (release.draft && release.assets.length === 0) return null;
  const row =
    "flex min-h-9 items-center gap-2 px-4 py-1.5 text-ui outline-none transition-colors hover:bg-muted focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring";
  return (
    <section className="border-t border-border pb-1">
      <h3 className="px-4 pt-3 pb-1 text-caption text-muted-foreground">
        Downloads
        {downloads > 0 && (
          <span className="tabular-nums"> · {downloads.toLocaleString()} in total</span>
        )}
      </h3>
      <ul>
        {assets.map((asset) => (
          <li key={asset.id}>
            <a href={asset.browser_download_url} className={row}>
              <Package className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              <span className="min-w-0 flex-1 truncate" title={asset.name}>
                {asset.label || asset.name}
              </span>
              <span className="shrink-0 font-mono text-caption text-muted-foreground tabular-nums">
                {formatBytes(asset.size)}
              </span>
              <span
                className="flex w-16 shrink-0 items-center justify-end gap-1 font-mono text-caption text-muted-foreground tabular-nums"
                title={`Downloaded ${asset.download_count.toLocaleString()} times`}
              >
                <Download className="size-3" aria-hidden />
                {asset.download_count.toLocaleString()}
              </span>
            </a>
          </li>
        ))}
        {!release.draft &&
          (["zip", "tar.gz"] as const).map((format) => (
            <li key={format}>
              <a href={archiveUrl(owner, repo, release.tag_name, format)} className={row}>
                <FileArchive className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                Source code ({format})
              </a>
            </li>
          ))}
      </ul>
      {canFold && (
        <Button
          size="xs"
          variant="ghost"
          className="mx-4 my-1.5"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {open ? "Show fewer files" : `Show all ${release.assets.length} files`}
        </Button>
      )}
    </section>
  );
}

export function ReleaseSkeleton() {
  return (
    <SkeletonGroup
      label="Loading release"
      className="flex flex-col gap-3 rounded-md border border-border p-4"
    >
      <Skeleton className="h-5 w-40" />
      <Skeleton className="h-3 w-56" />
      <Skeleton className="mt-2 h-4 w-3/4" />
      <Skeleton className="h-4 w-2/3" />
      <Skeleton className="h-4 w-1/2" />
    </SkeletonGroup>
  );
}
