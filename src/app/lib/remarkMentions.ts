import type { Link, PhrasingContent, Root, Text } from "mdast";
import { SKIP, visit } from "unist-util-visit";

export type RepoContext = { owner: string; repo: string };

/**
 * GitHub's shorthand, in order: `@user` and `@org/team`, `owner/repo#1`,
 * `#1` and `GH-1`, and full commit SHAs. An email or a path is none of them,
 * so nothing may touch the front of a match.
 */
const SHORTHAND =
  /(?<![\w/.@-])@([a-z\d](?:[a-z\d-]*[a-z\d])?)(?:\/([\w-]+))?(?![\w@])|(?<![\w/.-])([a-z\d][a-z\d-]*)\/([\w.-]+)#(\d+)(?!\w)|(?<![\w/&-])(#|GH-)(\d+)(?!\w)|(?<![\w/])([\da-f]{40})(?!\w)/gi;

function linkFor(m: RegExpExecArray, ctx?: RepoContext): Link | null {
  const [text, login, team, owner, repo, crossNumber, , number, sha] = m;
  const link = (path: string, label = text): Link => ({
    type: "link",
    url: `https://github.com/${path}`,
    children: [{ type: "text", value: label }],
  });
  if (login) return link(team ? `orgs/${login}/teams/${team}` : login);
  if (crossNumber) return link(`${owner}/${repo}/issues/${crossNumber}`);
  if (number && ctx) return link(`${ctx.owner}/${ctx.repo}/issues/${number}`);
  if (sha && ctx) return link(`${ctx.owner}/${ctx.repo}/commit/${sha}`, sha.slice(0, 7));
  return null;
}

export function remarkMentions(ctx?: RepoContext) {
  return () => (tree: Root) => {
    visit(tree, "text", (node: Text, index, parent) => {
      if (!parent || index === undefined) return;
      if (parent.type === "link" || parent.type === "linkReference") return;

      const parts: PhrasingContent[] = [];
      let last = 0;
      for (const match of node.value.matchAll(SHORTHAND)) {
        const link = linkFor(match, ctx);
        if (!link) continue;
        if (match.index > last)
          parts.push({ type: "text", value: node.value.slice(last, match.index) });
        parts.push(link);
        last = match.index + match[0].length;
      }
      if (parts.length === 0) return;
      if (last < node.value.length) parts.push({ type: "text", value: node.value.slice(last) });

      parent.children.splice(index, 1, ...parts);
      return [SKIP, index + parts.length];
    });
  };
}
