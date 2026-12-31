import { isCommitShaRef } from "@/app/lib/fileHistorySearch";

// The `/compare/base...head` address, in GitHub's own spelling: `main...topic`,
// `main...someone:topic`, or `main...someone:their-repo:topic` when the fork
// was renamed. A lone `topic` compares with the default branch.

export type CompareHead = {
  /** Undefined: a branch of this repository. */
  owner?: string;
  repo?: string;
  ref: string;
};
export type CompareRange = { base?: string; head?: CompareHead };

function parseSide(side: string, owner: string): CompareHead | undefined {
  const parts = side.split(":");
  const ref = parts.pop();
  if (!ref) return undefined;
  const [sideOwner, sideRepo] = parts;
  if (!sideOwner) return { ref };
  if (sideOwner.toLowerCase() === owner.toLowerCase() && !sideRepo) return { ref };
  return { owner: sideOwner, repo: sideRepo || undefined, ref };
}

export function parseCompareRange(range: string, owner: string): CompareRange {
  // Git forbids ".." in a ref name, so either spelling splits cleanly.
  const at = range.search(/\.\./);
  if (at < 0) return { head: parseSide(range, owner) };
  return {
    base: parseSide(range.slice(0, at), owner)?.ref,
    head: parseSide(range.slice(at).replace(/^\.{2,3}/, ""), owner),
  };
}

export function formatHead({ owner, repo, ref }: CompareHead): string {
  return [owner, owner && repo, ref].filter(Boolean).join(":");
}

export const formatCompareRange = (base: string, head: CompareHead | undefined) =>
  `${base}...${head ? formatHead(head) : ""}`;

/** Pull requests join branches; a comparison of commits can only be looked at. */
export const isCommit = (ref: string) => ref.length === 40 && isCommitShaRef(ref);
