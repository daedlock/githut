import type { ProfileRepo } from "./hooks";

export const REPO_KINDS = [
  { id: "all", label: "All" },
  { id: "sources", label: "Sources" },
  { id: "forks", label: "Forks" },
  { id: "private", label: "Private" },
  { id: "archived", label: "Archived" },
] as const;
export type RepoKind = (typeof REPO_KINDS)[number]["id"];

export const REPO_SORTS = [
  { id: "recent", label: "Recently pushed" },
  { id: "stars", label: "Most stars" },
  { id: "name", label: "Name" },
] as const;
export type RepoSort = (typeof REPO_SORTS)[number]["id"];

export function isKind(repo: ProfileRepo, kind: RepoKind): boolean {
  switch (kind) {
    case "all":
      return true;
    case "sources":
      return !repo.fork;
    case "forks":
      return repo.fork;
    case "private":
      return repo.visibility === "private";
    case "archived":
      return repo.archived;
  }
}

/** Every word has to be somewhere in the name, description or language. */
export function listRepos(
  repos: ProfileRepo[],
  { query, kind, sort }: { query: string; kind: RepoKind; sort: RepoSort },
): ProfileRepo[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return repos
    .filter((repo) => {
      if (!isKind(repo, kind)) return false;
      const text = `${repo.name} ${repo.description ?? ""} ${repo.language ?? ""}`.toLowerCase();
      return words.every((word) => text.includes(word));
    })
    .sort((a, b) =>
      sort === "stars"
        ? b.stars - a.stars
        : sort === "name"
          ? a.name.localeCompare(b.name)
          : b.pushedAt.localeCompare(a.pushedAt),
    );
}
