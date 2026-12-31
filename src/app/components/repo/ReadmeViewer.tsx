import { BookOpen } from "lucide-react";
import { MarkupRenderer } from "@/app/components/MarkupRenderer";
import type { ReadmePayload } from "@/app/hooks/useRepoReadme";

function dirname(path: string): string {
  const i = path.lastIndexOf("/");
  return i === -1 ? "" : path.slice(0, i);
}

export function ReadmeViewer({
  readme,
  owner,
  repo,
  ref,
}: {
  readme: ReadmePayload;
  owner: string;
  repo: string;
  ref?: string;
}) {
  return (
    <article className="min-w-0 rounded-md border border-border bg-background">
      <header className="flex h-10 items-center gap-2 border-b border-border px-4">
        <BookOpen className="size-3.5 shrink-0 text-muted-foreground" />
        <span className="min-w-0 truncate font-mono text-caption text-muted-foreground">
          {readme.path}
        </span>
      </header>
      <div className="readme-prose p-4 @min-[560px]/pane:p-6">
        <MarkupRenderer
          path={readme.path}
          repoContext={{ owner, repo }}
          assetContext={{ owner, repo, ref, basePath: dirname(readme.path) }}
        >
          {readme.content}
        </MarkupRenderer>
      </div>
    </article>
  );
}
