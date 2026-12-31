/** A release's page. Tags may hold slashes, which stay part of the one parameter. */
export function releasePath(owner: string, repo: string, tag: string): string {
  return `/${owner}/${repo}/releases/tag/${encodeURIComponent(tag)}`;
}
