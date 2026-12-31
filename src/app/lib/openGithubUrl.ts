import { defaultParseSearch } from "@tanstack/react-router";

type LocationLike = {
  pathname: string;
  search?: Record<string, unknown>;
  hash?: string;
};

/** Search types the /search page shares with GitHub's own search. */
const SEARCH_TYPE: Record<string, string> = {
  repositories: "repositories",
  code: "code",
  issues: "issues",
  pulls: "pullrequests",
  users: "users",
  commits: "commits",
  topics: "topics",
};

/** The GitHub page for a tab's href, or null where GitHub has no equivalent. */
export function githubHrefFor(href: string): string | null {
  const url = new URL(href, "https://githut.invalid");
  return getOpenInGithubHref({
    pathname: url.pathname,
    // The router's own parsing: a branch named `123` is quoted in the URL.
    search: defaultParseSearch(url.search),
    hash: url.hash,
  });
}

export function getOpenInGithubHref(location: LocationLike): string | null {
  const parts = location.pathname.split("/").filter(Boolean).map(decodeURIComponent);
  const search = location.search ?? {};
  const [first, second, third, fourth] = parts;

  switch (first) {
    case undefined:
      return text(search.view) === "work"
        ? "https://github.com/pulls"
        : "https://github.com/notifications";
    case "login":
    case "playground":
    case "settings":
      return null;
    case "new":
      return "https://github.com/new";
    case "search":
      return searchHref(search);
    case "projects": {
      if (!second) return "https://github.com/dashboard/projects";
      if (!["orgs", "users"].includes(second) || !third || !/^\d+$/.test(fourth ?? "")) return null;
      const base = `https://github.com/${second}/${encodeURIComponent(third)}/projects/${fourth}`;
      const view = String(search.view ?? "");
      return /^\d+$/.test(view) ? `${base}/views/${view}` : base;
    }
  }
  if (!second) return `https://github.com/${encodeURIComponent(first)}`;

  const base = `https://github.com/${encodeURIComponent(first)}/${encodeURIComponent(second)}`;
  const rest = parts.slice(2);
  const [section, id, ...more] = rest;
  const anchor = commentHash(location.hash);
  switch (section) {
    case "code":
      return codeHref(base, location);
    case "edit": {
      const branch = text(search.branch);
      // GitHub's editor needs a branch by name.
      if (!branch) return base;
      const verb = text(search.action) ?? "edit";
      const path = text(search.path);
      if (verb === "edit" && !path) return base;
      return `${base}/${verb}/${encodePath(branch)}${path ? `/${encodePath(path)}` : ""}`;
    }
    case "pull": {
      if (!id) return `${base}/pulls`;
      const tab = more[0] === "commits" || more[0] === "checks" ? `/${more[0]}` : "";
      return `${base}/pull/${encodeURIComponent(id)}${tab}${tab ? "" : anchor}`;
    }
    case "pr":
    case "review":
      return id ? `${base}/pull/${encodeURIComponent(id)}/files${anchor}` : `${base}/pulls`;
    case "issues":
      return id ? `${base}/issues/${encodeURIComponent(id)}${anchor}` : `${base}/issues`;
    case "commits": {
      const branch = text(search.branch);
      return branch ? `${base}/commits/${encodePath(branch)}` : `${base}/commits`;
    }
    case "actions": {
      if (id !== "runs" || !more[0]) return `${base}/actions`;
      const job = String(search.job ?? "");
      const run = `${base}/actions/runs/${encodeURIComponent(more[0])}`;
      return /^\d+$/.test(job) ? `${run}/job/${job}` : run;
    }
    case "commit":
    case "compare":
    case "pulls":
    case "projects":
    case "releases":
    case "tags":
    case "branches":
    case "blob":
    case "tree":
    case "blame":
      return `${base}/${encodePath(rest.join("/"))}`;
    default:
      return base;
  }
}

function codeHref(base: string, location: LocationLike): string {
  const search = location.search ?? {};
  const path = text(search.path);
  const branch = text(search.branch);
  if (!path) return branch ? `${base}/tree/${encodePath(branch)}` : base;
  const mode = text(search.mode);
  const view =
    mode === "history"
      ? "commits"
      : mode === "blame"
        ? "blame"
        : text(search.view) === "blob"
          ? "blob"
          : "tree";
  return `${base}/${view}/${encodePath(branch ?? "HEAD")}/${encodePath(path)}${lineHash(location.hash)}`;
}

function searchHref(search: Record<string, unknown>): string {
  const url = new URL("https://github.com/search");
  const q = String(search.q ?? "").trim();
  if (q) url.searchParams.set("q", q);
  url.searchParams.set("type", SEARCH_TYPE[text(search.type) ?? ""] ?? "repositories");
  return url.href;
}

function text(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

function lineHash(hash: string | undefined): string {
  const normalized = withHash(hash);
  return /^#L\d+(?:C\d+)?(?:-L?\d+(?:C\d+)?)?$/i.test(normalized) ? normalized : "";
}

/** Anchors GitHub gives comments and reviews; others are GitHut's own. */
export function commentHash(hash: string | undefined): string {
  const normalized = withHash(hash);
  return /^#(?:issuecomment-|discussion_r|pullrequestreview-)\d+$/.test(normalized)
    ? normalized
    : "";
}

function withHash(hash: string | undefined): string {
  return !hash || hash.startsWith("#") ? (hash ?? "") : `#${hash}`;
}

function encodePath(path: string): string {
  return path.split("/").filter(Boolean).map(encodeURIComponent).join("/");
}
