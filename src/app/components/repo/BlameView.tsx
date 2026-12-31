import { Link } from "@tanstack/react-router";
import { useVirtualizer } from "@tanstack/react-virtual";
import { CornerLeftUp } from "lucide-react";
import { useMemo, useRef } from "react";
import { useCodeTokens } from "@/app/components/code";
import { lineColumns } from "@/app/components/code/CodeView";
import { FS_BOLD, FS_ITALIC, FS_STRIKETHROUGH, FS_UNDERLINE } from "@/app/components/code/types";
import { ErrorState } from "@/app/components/PageState";
import { Skeleton, SkeletonGroup } from "@/app/components/ui/skeleton";
import { type BlameRange, useRepoBlame } from "@/app/hooks/useRepoBlame";
import type { RepoFile } from "@/app/hooks/useRepoFile";
import { cn } from "@/app/lib/cn";
import { detectLang } from "@/app/lib/detectLang";
import { formatRelativeTime } from "@/app/lib/time";

const LINE_H = 22;
const MAX_H = "75vh";

/** Beyond this, blame is drawn without syntax colours, like the source view. */
const HIGHLIGHT_BYTES = 512 * 1024;

export function BlameView({
  file,
  owner,
  repo,
  ref,
  showHeader = true,
}: {
  file: RepoFile;
  owner: string;
  repo: string;
  ref?: string;
  showHeader?: boolean;
}) {
  const lines = useMemo(() => file.content.replace(/\n$/, "").split("\n"), [file.content]);
  const plain = file.size > HIGHLIGHT_BYTES;
  const { data: tokens } = useCodeTokens(
    plain ? "" : file.content,
    plain ? "text" : detectLang(file.path),
  );
  const blameQuery = useRepoBlame(owner, repo, file.path, ref);
  const columns = useMemo(
    () => lines.reduce((longest, line) => Math.max(longest, lineColumns(line)), 0),
    [lines],
  );

  const rangesByLine = useMemo(() => {
    const out: Array<BlameRange | undefined> = Array.from({ length: lines.length });
    for (const range of blameQuery.data?.ranges ?? []) {
      for (let line = range.startingLine; line <= range.endingLine; line++) out[line - 1] = range;
    }
    return out;
  }, [blameQuery.data, lines.length]);

  const scrollRef = useRef<HTMLDivElement>(null);
  const virtualizer = useVirtualizer({
    count: lines.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => LINE_H,
    overscan: 16,
  });

  if (blameQuery.isPending) return <BlameSkeleton />;
  if (blameQuery.isError)
    return (
      <ErrorState
        title="Couldn't load blame for this file"
        error={blameQuery.error}
        onRetry={() => void blameQuery.refetch()}
        className="py-12"
      />
    );

  return (
    <div className="overflow-hidden bg-[var(--color-code-bg)]">
      {showHeader && (
        <div className="flex h-9 items-center gap-3 border-b border-border bg-muted px-3">
          <h2 className="text-caption font-medium text-foreground">Blame</h2>
          <p className="truncate font-mono text-caption text-muted-foreground">{file.path}</p>
        </div>
      )}

      <div
        ref={scrollRef}
        className="overflow-auto text-code font-feature-settings-code"
        style={{
          height: Math.min(lines.length * LINE_H + 12, window.innerHeight * 0.75),
          maxHeight: MAX_H,
          fontFamily: "var(--font-code)",
        }}
      >
        <div
          style={{
            height: virtualizer.getTotalSize(),
            position: "relative",
            minWidth: "100%",
            width: `calc(${columns}ch + 24rem)`,
          }}
        >
          {virtualizer.getVirtualItems().map((item) => {
            const lineNo = item.index + 1;
            const range = rangesByLine[item.index];
            const isRangeStart = range?.startingLine === lineNo;
            return (
              <div
                key={item.key}
                style={{ position: "absolute", top: item.start, left: 0, right: 0, height: LINE_H }}
                className={cn(
                  "flex select-text items-center",
                  isRangeStart && lineNo > 1 && "border-t border-border",
                )}
              >
                {/* Opaque: long lines scroll underneath it. */}
                <span className="sticky left-0 z-10 flex h-full shrink-0 items-center bg-[var(--color-code-bg)]">
                  <BlameCell
                    owner={owner}
                    repo={repo}
                    path={file.path}
                    range={range}
                    showDetails={isRangeStart}
                  />
                  <span className="w-12 shrink-0 select-none pr-4 text-right tabular-nums text-[var(--color-fg-faint)]">
                    {lineNo}
                  </span>
                </span>
                <span className="whitespace-pre">
                  {plain ? lines[item.index] : renderTokens(tokens?.[item.index]?.tokens ?? [])}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function BlameCell({
  owner,
  repo,
  path,
  range,
  showDetails,
}: {
  owner: string;
  repo: string;
  path: string;
  range: BlameRange | undefined;
  showDetails: boolean;
}) {
  const width = "w-24 @min-[560px]/pane:w-72";
  if (!range) return <span className={cn("shrink-0", width)} />;

  const { commit, age } = range;
  const name = commit.author.user?.login ?? commit.author.name ?? "Unknown";

  return (
    <span
      className={cn(
        "flex h-full shrink-0 items-center gap-2 border-r border-border pr-2 text-caption text-muted-foreground",
        width,
      )}
      title={`${name}, ${formatRelativeTime(commit.committedDate)}: ${commit.messageHeadline}`}
    >
      {/* Brighter is newer, relative to the rest of the file. */}
      <span
        aria-hidden
        className="h-full w-1 shrink-0 bg-[var(--color-brand)]"
        style={{ opacity: Math.max(0.08, 1.1 - age / 10) }}
      />
      {showDetails && (
        <>
          {commit.author.user?.avatarUrl && (
            <img
              src={commit.author.user.avatarUrl}
              alt=""
              className="hidden size-4 rounded-full @min-[560px]/pane:block"
            />
          )}
          <Link
            to="/$owner/$repo/commit/$sha"
            params={{ owner, repo, sha: commit.oid }}
            className="min-w-0 flex-1 truncate rounded-sm font-sans outline-none hover:text-foreground hover:underline focus-visible:ring-1 focus-visible:ring-ring"
          >
            <span className="font-mono @min-[560px]/pane:hidden">{commit.abbreviatedOid}</span>
            <span className="hidden @min-[560px]/pane:inline">{commit.messageHeadline}</span>
          </Link>
          <span className="hidden shrink-0 font-mono text-micro @min-[560px]/pane:inline">
            {formatRelativeTime(commit.committedDate)}
          </span>
          {commit.parentOid && (
            <Link
              to="/$owner/$repo/code"
              params={{ owner, repo }}
              search={{ path, view: "blob", mode: "blame", branch: commit.parentOid }}
              aria-label={`Blame before ${commit.abbreviatedOid}`}
              title="Blame before this change"
              className="shrink-0 rounded-sm outline-none hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring"
            >
              <CornerLeftUp className="size-3.5" />
            </Link>
          )}
        </>
      )}
    </span>
  );
}

function BlameSkeleton() {
  return (
    <SkeletonGroup
      label="Loading blame"
      className="skeleton-fade rounded-lg border border-border bg-muted p-4"
    >
      <div className="flex flex-col gap-2">
        {BLAME_SKELETON_WIDTHS.map((width) => (
          <div key={width} className="flex items-center gap-3">
            <Skeleton className="h-4 w-44" />
            <Skeleton className="h-4 w-8" />
            <Skeleton className="h-4 flex-1" style={{ maxWidth: width }} />
          </div>
        ))}
      </div>
    </SkeletonGroup>
  );
}

function renderTokens(tokens: Array<{ content: string; color?: string; fontStyle?: number }>) {
  let offset = 0;
  return tokens.map((token) => {
    const key = `${offset}-${token.content}`;
    offset += token.content.length;
    return (
      <span key={key} style={{ color: token.color, ...fontStyleToCSS(token.fontStyle) }}>
        {token.content}
      </span>
    );
  });
}

function fontStyleToCSS(fs: number | undefined): React.CSSProperties {
  if (!fs || fs <= 0) return {};
  return {
    fontStyle: fs & FS_ITALIC ? "italic" : undefined,
    fontWeight: fs & FS_BOLD ? "bold" : undefined,
    textDecoration:
      [fs & FS_UNDERLINE ? "underline" : "", fs & FS_STRIKETHROUGH ? "line-through" : ""]
        .filter(Boolean)
        .join(" ") || undefined,
  };
}

const BLAME_SKELETON_WIDTHS = [
  "45%",
  "62%",
  "79%",
  "51%",
  "68%",
  "85%",
  "57%",
  "74%",
  "46%",
  "63%",
  "80%",
  "52%",
  "69%",
  "86%",
] as const;
