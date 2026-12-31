import {
  CircleDot,
  Code2,
  FileDiff,
  FileText,
  FolderKanban,
  GitBranch,
  GitCommitHorizontal,
  GitCompare,
  GitPullRequest,
  Inbox,
  type LucideIcon,
  Play,
  Plus,
  Search,
  Settings,
  Tag,
  User,
} from "lucide-react";

export type TabMeta = {
  label: string;
  sublabel?: string;
  icon: LucideIcon;
};

/** Regex named groups — values guaranteed to exist by the matched pattern. */
type CaptureGroups = { [key: string]: string };

type PatternRule = {
  match: RegExp;
  meta: (g: CaptureGroups) => TabMeta;
};

/**
 * Ordered list of URL patterns → tab metadata. First match wins.
 * Uses named capture groups for readability.
 *
 * To support a new route, add a rule here. Unknown URLs fall through
 * to the default (last segment as label, generic file icon).
 */
const RULES: PatternRule[] = [
  { match: /^\/projects$/, meta: () => ({ label: "Projects", icon: FolderKanban }) },
  {
    match: /^\/projects\/(?:orgs|users)\/(?<owner>[^/]+)\/(?<number>\d+)$/,
    meta: (g) => ({ label: `Project #${g.number}`, icon: FolderKanban }),
  },
  {
    match: /^\/(?<owner>[^/]+)\/(?<repo>[^/]+)\/projects$/,
    meta: (g) => ({ label: "Projects", sublabel: `${g.owner}/${g.repo}`, icon: FolderKanban }),
  },
  {
    match: /^\/$/,
    meta: () => ({ label: "Inbox", icon: Inbox }),
  },
  {
    match: /^\/settings$/,
    meta: () => ({ label: "Settings", icon: Settings }),
  },
  {
    match: /^\/login$/,
    meta: () => ({ label: "Sign in", icon: User }),
  },
  {
    match: /^\/search$/,
    meta: () => ({ label: "Search", icon: Search }),
  },
  {
    match: /^\/new$/,
    meta: () => ({ label: "New repository", icon: Plus }),
  },
  {
    match: /^\/playground$/,
    meta: () => ({ label: "Playground", icon: Code2 }),
  },
  {
    match: /^\/(?<owner>[^/]+)\/(?<repo>[^/]+)\/code$/,
    meta: (g) => ({ label: "Code", sublabel: `${g.owner}/${g.repo}`, icon: Code2 }),
  },
  {
    match: /^\/(?<owner>[^/]+)\/(?<repo>[^/]+)\/issues$/,
    meta: (g) => ({ label: "Issues", sublabel: `${g.owner}/${g.repo}`, icon: CircleDot }),
  },
  {
    match: /^\/(?<owner>[^/]+)\/(?<repo>[^/]+)\/pulls$/,
    meta: (g) => ({
      label: "Pull requests",
      sublabel: `${g.owner}/${g.repo}`,
      icon: GitPullRequest,
    }),
  },
  {
    // The review (files) view of a PR: told apart from its conversation tab.
    match: /^\/(?<owner>[^/]+)\/(?<repo>[^/]+)\/pr\/(?<number>\d+)(?:\/.*)?$/,
    meta: (g) => ({
      label: `PR #${g.number} · Files`,
      sublabel: `${g.owner}/${g.repo}`,
      icon: FileDiff,
    }),
  },
  {
    match: /^\/(?<owner>[^/]+)\/(?<repo>[^/]+)\/pull\/(?<number>\d+)(?:\/.*)?$/,
    meta: (g) => ({
      label: `PR #${g.number}`,
      sublabel: `${g.owner}/${g.repo}`,
      icon: GitPullRequest,
    }),
  },
  {
    match: /^\/(?<owner>[^/]+)\/(?<repo>[^/]+)\/review\/(?<number>\d+)$/,
    meta: (g) => ({
      label: `PR #${g.number} · Files`,
      sublabel: `${g.owner}/${g.repo}`,
      icon: FileDiff,
    }),
  },
  {
    match: /^\/(?<owner>[^/]+)\/(?<repo>[^/]+)\/issues\/(?<number>\d+)$/,
    meta: (g) => ({
      label: `Issue #${g.number}`,
      sublabel: `${g.owner}/${g.repo}`,
      icon: CircleDot,
    }),
  },
  {
    match: /^\/(?<owner>[^/]+)\/(?<repo>[^/]+)\/commits$/,
    meta: (g) => ({
      label: "Commits",
      sublabel: `${g.owner}/${g.repo}`,
      icon: GitCommitHorizontal,
    }),
  },
  {
    match: /^\/(?<owner>[^/]+)\/(?<repo>[^/]+)\/commit\/(?<sha>[^/]+)$/,
    meta: (g) => ({
      label: g.sha?.slice(0, 7) ?? "commit",
      sublabel: `${g.owner}/${g.repo}`,
      icon: GitCommitHorizontal,
    }),
  },
  {
    match: /^\/(?<owner>[^/]+)\/(?<repo>[^/]+)\/actions$/,
    meta: (g) => ({ label: "Actions", sublabel: `${g.owner}/${g.repo}`, icon: Play }),
  },
  {
    // The URL holds the run id, not the run number people know; the tab strip
    // shows the number once the run is loaded.
    match: /^\/(?<owner>[^/]+)\/(?<repo>[^/]+)\/actions\/runs\/(?<runId>[^/]+)$/,
    meta: (g) => ({
      label: "Workflow run",
      sublabel: `${g.owner}/${g.repo}`,
      icon: Play,
    }),
  },
  {
    match: /^\/(?<owner>[^/]+)\/(?<repo>[^/]+)\/issues\/new$/,
    meta: (g) => ({ label: "New issue", sublabel: `${g.owner}/${g.repo}`, icon: CircleDot }),
  },
  {
    match: /^\/(?<owner>[^/]+)\/(?<repo>[^/]+)\/releases\/tag\/(?<tag>.+)$/,
    meta: (g) => ({
      label: decodeSegment(g.tag!),
      sublabel: `${g.owner}/${g.repo}`,
      icon: Tag,
    }),
  },
  {
    match: /^\/(?<owner>[^/]+)\/(?<repo>[^/]+)\/releases\/new$/,
    meta: (g) => ({ label: "New release", sublabel: `${g.owner}/${g.repo}`, icon: Tag }),
  },
  {
    match: /^\/(?<owner>[^/]+)\/(?<repo>[^/]+)\/releases\/edit\/(?<tag>.+)$/,
    meta: (g) => ({
      label: `Edit ${decodeSegment(g.tag!)}`,
      sublabel: `${g.owner}/${g.repo}`,
      icon: Tag,
    }),
  },
  {
    match: /^\/(?<owner>[^/]+)\/(?<repo>[^/]+)\/edit$/,
    meta: (g) => ({ label: "Edit files", sublabel: `${g.owner}/${g.repo}`, icon: Code2 }),
  },
  {
    match: /^\/(?<owner>[^/]+)\/(?<repo>[^/]+)\/releases(?:\/.*)?$/,
    meta: (g) => ({ label: "Releases", sublabel: `${g.owner}/${g.repo}`, icon: Tag }),
  },
  {
    match: /^\/(?<owner>[^/]+)\/(?<repo>[^/]+)\/tags$/,
    meta: (g) => ({ label: "Tags", sublabel: `${g.owner}/${g.repo}`, icon: Tag }),
  },
  {
    match: /^\/(?<owner>[^/]+)\/(?<repo>[^/]+)\/branches$/,
    meta: (g) => ({ label: "Branches", sublabel: `${g.owner}/${g.repo}`, icon: GitBranch }),
  },
  {
    match: /^\/(?<owner>[^/]+)\/(?<repo>[^/]+)\/compare(?:\/.*)?$/,
    meta: (g) => ({ label: "Compare", sublabel: `${g.owner}/${g.repo}`, icon: GitCompare }),
  },
  {
    // GitHub-shaped file URLs, on their way to the code page.
    match: /^\/(?<owner>[^/]+)\/(?<repo>[^/]+)\/(?:blob|tree|blame|commits)\/.+$/,
    meta: (g) => ({ label: "Code", sublabel: `${g.owner}/${g.repo}`, icon: Code2 }),
  },
  {
    match: /^\/(?<owner>[^/]+)\/(?<repo>[^/]+)$/,
    meta: (g) => ({ label: g.repo!, sublabel: `${g.owner}/${g.repo}`, icon: Code2 }),
  },
  {
    match: /^\/(?<username>[^/]+)$/,
    meta: (g) => ({ label: `@${g.username}`, icon: User }),
  },
];

function decodeSegment(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/**
 * Derive display metadata for a tab from its pathname.
 * First matching rule wins. Falls back to last path segment + generic icon.
 */
export function getTabMeta(pathname: string): TabMeta {
  for (const rule of RULES) {
    const m = rule.match.exec(pathname);
    if (m) {
      return rule.meta((m.groups ?? {}) as Record<string, string>);
    }
  }
  // Fallback: use the last segment of the path as the label.
  const segments = pathname.split("/").filter(Boolean);
  return {
    label: segments[segments.length - 1] ?? pathname,
    icon: FileText,
  };
}

export function getDocumentTitle(pathname: string): string {
  const meta = getTabMeta(pathname);
  return meta.sublabel ? `${meta.label} · ${meta.sublabel} · GitHut` : `${meta.label} · GitHut`;
}

/** The repo (`owner/name`) a page belongs to, or undefined for app-wide pages. */
export function tabRepo(pathname: string): string | undefined {
  return getTabMeta(pathname).sublabel;
}

export type RepoSection =
  | "code"
  | "commits"
  | "pulls"
  | "issues"
  | "projects"
  | "actions"
  | "releases";

/** Which repo section a page sits in — PR detail pages count as PRs, etc. */
export function tabSection(pathname: string): RepoSection | null {
  if (!tabRepo(pathname)) return null;
  const rest = /^\/[^/]+\/[^/]+(\/[^/]+)?/.exec(pathname)?.[1] ?? "";
  switch (rest) {
    case "":
    case "/code":
    case "/edit":
    case "/blob":
    case "/tree":
    case "/blame":
    case "/branches":
      return "code";
    case "/commits":
    case "/commit":
      return "commits";
    case "/pulls":
    case "/pull":
    case "/pr":
    case "/review":
    case "/compare":
      return "pulls";
    case "/issues":
      return "issues";
    case "/projects":
      return "projects";
    case "/actions":
      return "actions";
    case "/releases":
    case "/tags":
      return "releases";
    default:
      return null;
  }
}
