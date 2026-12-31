import type { MarkdownAssetContext } from "@/app/components/GithubMarkdown";
import { appHref } from "@/app/lib/githubUrl";

/** `../a/./b` from `docs/guide` is `docs/a/b`; null when it climbs out of the repository. */
export function resolveRepoPath(basePath: string, relative: string): string | null {
  const parts = relative.startsWith("/") ? [] : basePath.split("/").filter(Boolean);
  for (const part of relative.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") {
      if (!parts.length) return null;
      parts.pop();
    } else parts.push(part);
  }
  return parts.join("/");
}

function decode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/**
 * Where a relative link in a repository document leads, at the ref the
 * document is shown at. Null for links that aren't relative to the file.
 */
export function relativeLinkHref(href: string, context: MarkdownAssetContext): string | null {
  if (!href || href.startsWith("#") || href.startsWith("//") || /^[a-z][a-z\d+.-]*:/i.test(href))
    return null;
  const [, target = "", hash = ""] = /^([^#?]*)(?:\?[^#]*)?(#.*)?$/.exec(href) ?? [];
  const path = resolveRepoPath(context.basePath ?? "", decode(target));
  if (path === null) return null;
  // `docs/` can only be a folder. The code page sorts out the ones that don't say so.
  const folder = !path || target.endsWith("/");
  return appHref(
    `/${context.owner}/${context.repo}/code`,
    { path: path || undefined, branch: context.ref, view: folder ? undefined : "blob" },
    hash,
  );
}
