import { useCodeTokens } from "@/app/components/code";
import type { MarkdownAssetContext } from "@/app/components/GithubMarkdown";
import { MarkupRenderer } from "@/app/components/MarkupRenderer";
import type { NotebookCell, NotebookOutput } from "@/app/components/repo/notebook";
import { cn } from "@/app/lib/cn";

export function NotebookView({
  language,
  cells,
  assetContext,
}: {
  language: string;
  cells: NotebookCell[];
  assetContext: MarkdownAssetContext;
}) {
  return (
    <div className="flex flex-col gap-4 p-4 @min-[560px]/pane:p-6">
      {cells.map((cell, i) =>
        cell.kind === "markdown" ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: a notebook's cells have no stable ids before v4.5.
          <div key={i} className="readme-prose">
            <MarkupRenderer assetContext={assetContext}>{cell.source}</MarkupRenderer>
          </div>
        ) : (
          // biome-ignore lint/suspicious/noArrayIndexKey: as above.
          <CodeCell key={i} cell={cell} language={cell.kind === "code" ? language : "text"} />
        ),
      )}
    </div>
  );
}

const PRE = "overflow-x-auto p-3 font-mono text-code leading-5";

function CodeCell({ cell, language }: { cell: NotebookCell; language: string }) {
  const { data: lines } = useCodeTokens(cell.source, language);
  return (
    <div className="overflow-hidden rounded-lg border border-border">
      <div className="flex">
        <span className="shrink-0 select-none py-3 pl-3 font-mono text-code leading-5 tabular-nums text-muted-foreground">
          [{cell.count ?? " "}]
        </span>
        <pre className={cn(PRE, "min-w-0 flex-1 bg-[var(--color-code-bg)]")}>
          {lines?.map((line, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: lines are positional.
            <div key={i} className="min-h-5">
              {/* biome-ignore lint/security/noDangerouslySetInnerHtml: escaped by the Shiki pipeline. */}
              <span dangerouslySetInnerHTML={{ __html: line.html }} />
            </div>
          ))}
        </pre>
      </div>
      {cell.outputs.map((output, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: outputs are positional.
        <div key={i} className="border-t border-border">
          <Output output={output} />
        </div>
      ))}
    </div>
  );
}

function Output({ output }: { output: NotebookOutput }) {
  if (output.kind === "image")
    return <img src={output.src} alt="Cell output" className="max-w-full p-3" />;
  return (
    <pre className={cn(PRE, "max-h-96", output.kind === "error" && "text-destructive")}>
      {output.text}
    </pre>
  );
}
