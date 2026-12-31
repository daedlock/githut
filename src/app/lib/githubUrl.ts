import { defaultStringifySearch } from "@tanstack/react-router";

// Maps github.com URLs to in-app routes.
//
// To add a mapping, add a case to `repoHref`, `accountHref` or `rootHref`.
// Return null for pages GitHut doesn't have: those links open on GitHub.

const GITHUB_HOSTS = new Set(["github.com", "www.github.com"]);

/** Top-level github.com paths that are not usernames. */
const RESERVED_ROOT = new Set([
  "about",
  "account",
  "apps",
  "codespaces",
  "collections",
  "contact",
  "copilot",
  "customer-stories",
  "dashboard",
  "discussions",
  "enterprise",
  "events",
  "explore",
  "features",
  "gist",
  "issues",
  "join",
  "login",
  "logout",
  "marketplace",
  "models",
  "new",
  "nonprofit",
  "notifications",
  "organizations",
  "orgs",
  "pricing",
  "pulls",
  "readme",
  "search",
  "security",
  "sessions",
  "settings",
  "signup",
  "site",
  "sponsors",
  "stars",
  "team",
  "topics",
  "trending",
  "users",
  "watching",
]);

/** An in-app href with search params in the router's own encoding. */
export function appHref(pathname: string, search: Record<string, unknown> = {}, hash = ""): string {
  return `${pathname}${defaultStringifySearch(search)}${hash}`;
}

const SHA = /^[0-9a-f]{40}$/i;
/** Refs that never have a slash after them, so the rest of the URL is the path. */
const PLAIN_REF = /^(?:HEAD|main|master)$/;

/**
 * A `/blob/<ref>/<path>` tail. A ref can contain slashes, and only the
 * repository knows where it ends; null when that has to be looked up.
 */
export function splitPlainRef(tail: string[]): { ref: string; path: string } | null {
  const [first, ...rest] = tail;
  if (!first) return null;
  if (!rest.length || SHA.test(first) || PLAIN_REF.test(first))
    return { ref: first, path: rest.join("/") };
  return null;
}

/** The longest known ref that starts the tail; the rest is the path. */
export function splitKnownRef(
  tail: string[],
  refs: Iterable<string>,
): { ref: string; path: string } | null {
  const known = new Set(refs);
  for (let end = tail.length; end > 0; end--) {
    const ref = tail.slice(0, end).join("/");
    if (known.has(ref)) return { ref, path: tail.slice(end).join("/") };
  }
  return null;
}

export type RefView = "tree" | "blob" | "blame" | "commits";
export const REF_VIEWS: readonly RefView[] = ["tree", "blob", "blame", "commits"];

/** The page for a file, folder or history once its ref is known. */
export function refPageHref(
  repo: string,
  view: RefView,
  { ref, path }: { ref: string; path: string },
  hash = "",
): string {
  const branch = ref === "HEAD" ? undefined : ref;
  if (view === "commits" && !path) return appHref(`/${repo}/commits`, { branch });
  if (!path) return appHref(`/${repo}/code`, { branch });
  return appHref(
    `/${repo}/code`,
    {
      path,
      branch,
      view: view === "tree" ? "tree" : "blob",
      mode: view === "blame" ? "blame" : view === "commits" ? "history" : undefined,
    },
    hash,
  );
}

function encodeParts(parts: string[]): string {
  return parts.map(encodeURIComponent).join("/");
}

/** Whether a list query is only what the page shows anyway (`is:issue is:open`). */
function isDefaultQuery(q: string): boolean {
  return q
    .split(/\s+/)
    .filter(Boolean)
    .every((t) => /^(?:is:(?:issue|pr|open)|state:open|sort:(?:updated|created)-desc)$/i.test(t));
}

function listHref(repo: string, type: "issues" | "pulls", url: URL): string {
  const q = url.searchParams.get("q")?.trim();
  if (!q || isDefaultQuery(q)) return `/${repo}/${type}`;
  // The lists have their own filters; Search understands GitHub's qualifiers.
  return appHref("/search", { type, q: `repo:${repo} ${withoutTypeQualifier(q)}` });
}

/** `is:issue`/`is:pr` is the search type, not part of the query. */
export function withoutTypeQualifier(q: string): string {
  return q
    .replace(/(^|\s)(?:is|type):(?:issue|pr|pull-request)(?=\s|$)/gi, " ")
    .replace(/(^|\s)state:(open|closed)(?=\s|$)/gi, "$1is:$2")
    .replace(/\s+/g, " ")
    .trim();
}

function repoHref(owner: string, name: string, rest: string[], url: URL): string | null {
  const repo = `${owner}/${name.replace(/\.git$/, "")}`;
  const base = `/${repo}`;
  const [section, id, ...more] = rest;
  const { hash } = url;
  switch (section) {
    case undefined:
      // `#readme` and friends point into the page GitHut shows too.
      return base + hash;
    case "tree":
    case "blob":
    case "blame": {
      if (!id) return null;
      const known = splitPlainRef(rest.slice(1));
      if (known) return refPageHref(repo, section, known, hash);
      // The page looks the branch name up, then opens the file.
      return `${base}/${section}/${encodeParts(rest.slice(1))}${hash}`;
    }
    case "commits": {
      if (!id) return `${base}/commits`;
      const known = splitPlainRef(rest.slice(1));
      if (known) return refPageHref(repo, "commits", known);
      return `${base}/commits/${encodeParts(rest.slice(1))}`;
    }
    case "commit":
      return id && /^[0-9a-f]{4,40}$/i.test(id) ? `${base}/commit/${id}${hash}` : null;
    case "compare":
      return id ? `${base}/compare/${encodeParts(rest.slice(1))}${hash}` : null;
    case "pull": {
      if (!id || !/^\d+$/.test(id)) return null;
      const [tab, sha] = more;
      if (!tab) return `${base}/pull/${id}${hash}`;
      if (tab === "files" || tab === "changes") return `${base}/pr/${id}${hash}`;
      if (tab === "commits")
        return sha ? `${base}/commit/${sha}${hash}` : `${base}/pull/${id}/commits`;
      if (tab === "checks") return `${base}/pull/${id}/checks`;
      return null;
    }
    case "pulls":
      return id ? null : listHref(repo, "pulls", url);
    case "issues":
      if (!id) return listHref(repo, "issues", url);
      // Same query names as GitHub, so prefilled "new issue" links keep working.
      if (id === "new" && !more.length)
        return appHref(`${base}/issues/new`, Object.fromEntries(url.searchParams));
      return /^\d+$/.test(id) && !more.length ? `${base}/issues/${id}${hash}` : null;
    case "labels":
      return id
        ? appHref("/search", { type: "issues", q: `repo:${repo} label:${quoteTerm(id)} is:open` })
        : null;
    case "actions": {
      if (!id) return `${base}/actions`;
      if (id !== "runs" || !/^\d+$/.test(more[0] ?? "")) return null;
      const numberAfter = (name: string) => {
        const at = more.indexOf(name);
        return at > 0 && /^\d+$/.test(more[at + 1] ?? "") ? Number(more[at + 1]) : undefined;
      };
      return appHref(`${base}/actions/runs/${more[0]}`, {
        job: numberAfter("job"),
        attempt: numberAfter("attempts"),
      });
    }
    case "releases":
      if (!id) return `${base}/releases`;
      if (id === "tag" && more.length)
        return `${base}/releases/tag/${encodeURIComponent(more.join("/"))}`;
      if (id === "edit" && more.length)
        return `${base}/releases/edit/${encodeURIComponent(more.join("/"))}`;
      // Only the tag can be prefilled here; other prefills open on GitHub.
      if (id === "new" && !more.length && [...url.searchParams.keys()].every((k) => k === "tag"))
        return appHref(`${base}/releases/new`, { tag: url.searchParams.get("tag") ?? undefined });
      return null;
    case "tags":
    case "branches":
    case "projects":
      return id ? null : `${base}/${section}`;
    default:
      return null;
  }
}

function quoteTerm(value: string): string {
  return /\s/.test(value) ? `"${value}"` : value;
}

const SEARCH_TYPES: Record<string, string> = {
  repositories: "repositories",
  code: "code",
  issues: "issues",
  pullrequests: "pulls",
  users: "users",
  commits: "commits",
  topics: "topics",
};

function searchHref(url: URL): string | null {
  const q = url.searchParams.get("q")?.trim();
  if (!q) return "/search";
  const type = (url.searchParams.get("type") ?? "repositories").toLowerCase();
  const mapped = SEARCH_TYPES[type];
  if (!mapped) return null;
  const pulls = mapped === "issues" && /(?:^|\s)(?:is|type):pr(?=\s|$)/i.test(q);
  return appHref("/search", {
    type: pulls ? "pulls" : mapped,
    q: mapped === "issues" || mapped === "pulls" ? withoutTypeQualifier(q) : q,
  });
}

function rootHref(parts: string[], url: URL): string | null {
  const [root, second, ...more] = parts;
  switch (root) {
    case undefined:
    case "notifications":
      return second ? null : "/";
    case "new": {
      if (second) return null;
      const param = (name: string) => url.searchParams.get(name) ?? undefined;
      const template = param("template_name");
      return appHref("/new", {
        owner: param("owner"),
        template: template && `${param("template_owner") ?? param("owner")}/${template}`,
      });
    }
    case "pulls":
      return "/?view=work";
    case "issues":
      return second && second !== "assigned" ? null : "/?view=work";
    case "dashboard":
      return second === "projects" ? "/projects" : second ? null : "/";
    case "search":
      return second ? null : searchHref(url);
    case "topics":
      return second ? appHref("/search", { type: "repositories", q: `topic:${second}` }) : null;
    case "orgs":
    case "users": {
      if (!second) return null;
      const [section, number, views, view] = more;
      if (section === "projects" && /^\d+$/.test(number ?? ""))
        return `/projects/${root}/${second}/${number}${views === "views" && view ? `?view=${view}` : ""}`;
      // An organization's overview, repositories and people are one page here.
      if (
        root === "orgs" &&
        !number &&
        (!section || section === "repositories" || section === "people")
      )
        return `/${second}`;
      return null;
    }
    default:
      return null;
  }
}

/** Profile tabs GitHut's profile page covers; the rest stay on GitHub. */
const PROFILE_TABS = new Set(["", "overview", "repositories"]);

/**
 * The in-app page for a github.com URL, or null when GitHut has none (the
 * link then opens on GitHub).
 */
export function toInternalHref(href: string): string | null {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  if (!GITHUB_HOSTS.has(url.host)) return null;

  let parts: string[];
  try {
    parts = url.pathname.split("/").filter(Boolean).map(decodeURIComponent);
  } catch {
    return null;
  }
  const [first, second, ...rest] = parts;
  if (!first || RESERVED_ROOT.has(first.toLowerCase())) return rootHref(parts, url);
  if (!second) return PROFILE_TABS.has(url.searchParams.get("tab") ?? "") ? `/${first}` : null;
  return repoHref(first, second, rest, url);
}

/** The in-app href when there is one, otherwise the link unchanged. */
export function rewriteGithubUrl(href: string): string {
  return toInternalHref(href) ?? href;
}
