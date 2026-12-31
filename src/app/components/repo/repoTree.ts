import type { TreeEntry } from "@/app/hooks/useRepoTree";

export type TreeRow = {
  path: string;
  name: string;
  depth: number;
  kind: "dir" | "file" | "submodule";
  open?: boolean;
};

export type TreeIndex = Map<string, TreeRow[]>;

/** Entries by folder, folders first, so opening one costs nothing. */
export function indexTree(entries: TreeEntry[]): TreeIndex {
  const index: TreeIndex = new Map();
  for (const { path, type } of entries) {
    const slash = path.lastIndexOf("/");
    const parent = slash < 0 ? "" : path.slice(0, slash);
    const row: TreeRow = {
      path,
      name: path.slice(slash + 1),
      depth: parent ? parent.split("/").length : 0,
      kind: type === "tree" ? "dir" : type === "commit" ? "submodule" : "file",
    };
    const siblings = index.get(parent);
    if (siblings) siblings.push(row);
    else index.set(parent, [row]);
  }
  for (const rows of index.values())
    rows.sort(
      (a, b) => Number(b.kind === "dir") - Number(a.kind === "dir") || a.name.localeCompare(b.name),
    );
  return index;
}

/** The rows on show, top to bottom. */
export function visibleRows(index: TreeIndex, open: ReadonlySet<string>): TreeRow[] {
  const out: TreeRow[] = [];
  const walk = (parent: string) => {
    for (const row of index.get(parent) ?? []) {
      const isOpen = row.kind === "dir" && open.has(row.path);
      out.push(row.kind === "dir" ? { ...row, open: isOpen } : row);
      if (isOpen) walk(row.path);
    }
  };
  walk("");
  return out;
}

export function ancestorsOf(path: string): string[] {
  const parts = path.split("/");
  return parts.slice(1).map((_, i) => parts.slice(0, i + 1).join("/"));
}

const FILTER_LIMIT = 200;

/** Files whose path has every word, best first: matches in the name beat matches in the folder. */
export function filterTree(entries: TreeEntry[], query: string): { rows: TreeRow[]; more: number } {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const hits: Array<{ row: TreeRow; score: number }> = [];
  for (const { path, type } of entries) {
    if (type === "tree") continue;
    const lower = path.toLowerCase();
    if (!words.every((word) => lower.includes(word))) continue;
    const name = path.slice(path.lastIndexOf("/") + 1);
    const inName = words.filter((word) => name.toLowerCase().includes(word)).length;
    hits.push({
      row: { path, name, depth: 0, kind: type === "commit" ? "submodule" : "file" },
      score: inName * 1000 - path.length,
    });
  }
  hits.sort((a, b) => b.score - a.score || a.row.path.localeCompare(b.row.path));
  return {
    rows: hits.slice(0, FILTER_LIMIT).map((hit) => hit.row),
    more: Math.max(0, hits.length - FILTER_LIMIT),
  };
}
