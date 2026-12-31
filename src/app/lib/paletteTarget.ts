import { toInternalHref } from "@/app/lib/githubUrl";

/** A repository or file name can hold a bare `%`, which doesn't decode. */
function readable(href: string): string {
  try {
    return decodeURI(href);
  } catch {
    return href;
  }
}

/**
 * The page a palette query names outright: a pasted GitHub address,
 * `owner/repo`, or `owner/repo#123`. Null when it is a search.
 */
export function paletteTarget(query: string): { label: string; href: string } | null {
  const q = query.trim();
  if (/^(https?:\/\/)?(www\.)?github\.com\/\S+$/i.test(q)) {
    const href = toInternalHref(/^https?:/i.test(q) ? q : `https://${q}`);
    return href ? { label: readable(href), href } : null;
  }
  const match = /^([a-z\d](?:[a-z\d-]*[a-z\d])?)\/([\w.-]+?)(?:#(\d+))?$/i.exec(q);
  if (!match) return null;
  const [, owner, repo, number] = match;
  if (/^\.+$/.test(repo!)) return null;
  return {
    label: q,
    // GitHut sends an issue number that is a pull request on to its page.
    href: number ? `/${owner}/${repo}/issues/${number}` : `/${owner}/${repo}`,
  };
}
