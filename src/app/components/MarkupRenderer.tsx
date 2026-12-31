import { GithubMarkdown, type MarkdownAssetContext } from "@/app/components/GithubMarkdown";
import { OrgRendered } from "@/app/components/OrgRendered";
import { RepoLinks } from "@/app/components/RepoLinks";
import { detectLang } from "@/app/lib/detectLang";
import type { RepoContext } from "@/app/lib/remarkMentions";

export function isOrgMarkupPath(path: string | undefined): boolean {
  return path ? detectLang(path) === "org" : false;
}

/** A file's YAML header as a code block; Markdown alone reads it as a rule and a heading. */
export function fenceFrontMatter(source: string): string {
  const match = /^\uFEFF?---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(source);
  // A leading `---` is also an ordinary rule: only a header starts with a key.
  if (!match?.[1] || !/^(?:#.*\r?\n|\s*\n)*[\w"'-][^\n:]*:(?:\s|$)/.test(match[1])) return source;
  return `~~~~yaml\n${match[1]}\n~~~~\n\n${source.slice(match[0].length)}`;
}

export function MarkupRenderer({
  children,
  path,
  assetContext,
  repoContext,
}: {
  children: string;
  path?: string;
  assetContext?: MarkdownAssetContext;
  repoContext?: RepoContext;
}) {
  const content = isOrgMarkupPath(path) ? (
    <OrgRendered assetContext={assetContext}>{children}</OrgRendered>
  ) : (
    <GithubMarkdown assetContext={assetContext} repoContext={repoContext}>
      {path ? fenceFrontMatter(children) : children}
    </GithubMarkdown>
  );
  return assetContext ? <RepoLinks context={assetContext}>{content}</RepoLinks> : content;
}
