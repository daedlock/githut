import { GithubMarkdown, type MarkdownAssetContext } from "@/app/components/GithubMarkdown";
import { OrgRendered } from "@/app/components/OrgRendered";
import { RepoLinks } from "@/app/components/RepoLinks";
import { detectLang } from "@/app/lib/detectLang";
import type { RepoContext } from "@/app/lib/remarkMentions";

export function isOrgMarkupPath(path: string | undefined): boolean {
  return path ? detectLang(path) === "org" : false;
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
      {children}
    </GithubMarkdown>
  );
  return assetContext ? <RepoLinks context={assetContext}>{content}</RepoLinks> : content;
}
