import { Link } from "@tanstack/react-router";
import { AnimatePresence, motion } from "framer-motion";
import {
  BookOpen,
  Building2,
  ExternalLink,
  Eye,
  GitBranch,
  GitFork,
  Globe,
  Info,
  Languages as LanguagesIcon,
  LayoutTemplate,
  Lock,
  type LucideIcon,
  Scale,
  Tag,
  Users,
} from "lucide-react";
import { useEffect, useState } from "react";
import { LanguageBar } from "@/app/components/repo/LanguageBar";
import { releasePath } from "@/app/components/repo/repoPaths";
import { Avatar } from "@/app/components/ui/avatar";
import { Badge } from "@/app/components/ui/badge";
import { Card } from "@/app/components/ui/card";
import { Skeleton } from "@/app/components/ui/skeleton";
import { ProfileLink } from "@/app/components/user/ProfileLink";
import type { Repo } from "@/app/hooks/useRepo";
import { type Contributor, useContributorCount } from "@/app/hooks/useRepoContributors";
import type { LanguageShare } from "@/app/hooks/useRepoLanguages";
import { useRefCounts } from "@/app/hooks/useRepoRefs";
import { useLatestRelease, useRepoReleases } from "@/app/hooks/useRepoReleases";
import { cn } from "@/app/lib/cn";
import { formatRelativeTime } from "@/app/lib/time";

const SECTION_SPRING = { type: "spring" as const, stiffness: 540, damping: 30, mass: 0.5 };

export function RepoAbout({
  repo,
  languages,
  languagesPending,
  contributors,
  contributorsPending,
}: {
  repo: Repo | undefined;
  languages: LanguageShare[] | undefined;
  languagesPending: boolean;
  contributors: Contributor[] | undefined;
  contributorsPending: boolean;
}) {
  return (
    <aside className="flex flex-col gap-3">
      <AboutCard repo={repo} />
      {repo && <ReleasesCard owner={repo.owner.login} repo={repo.name} />}
      <ContributorsCard contributors={contributors} pending={contributorsPending} repo={repo} />
      <LanguagesCard languages={languages} pending={languagesPending} />
    </aside>
  );
}

// ─── About ────────────────────────────────────────────────────────────────

function AboutCard({ repo }: { repo: Repo | undefined }) {
  const parent = repo?.parent;
  return (
    <Card variant="muted" className="flex flex-col p-3">
      <SectionHeader icon={<Info className="size-3" />} title="About" />

      <div className="mt-2 flex flex-col gap-2">
        {repo ? (
          <>
            {repo.description && (
              <p className="text-caption leading-snug break-words text-foreground">
                {repo.description}
              </p>
            )}

            {repo.homepage && (
              <a
                href={repo.homepage}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-w-0 items-center gap-1.5 text-caption text-muted-foreground transition-colors hover:text-foreground"
              >
                <Globe className="size-3 shrink-0" />
                <span className="truncate">{repo.homepage.replace(/^https?:\/\//, "")}</span>
                <ExternalLink className="size-2.5 shrink-0 opacity-60" />
              </a>
            )}

            {repo.topics.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {repo.topics.map((t) => (
                  <Badge key={t} asChild variant="secondary" className="text-micro">
                    <a
                      href={`https://github.com/topics/${encodeURIComponent(t)}`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {t}
                    </a>
                  </Badge>
                ))}
              </div>
            )}

            {parent && (
              <Link
                to="/$owner/$repo/code"
                params={{ owner: parent.owner.login, repo: parent.name }}
                className="group/forkrow flex min-w-0 items-center gap-1.5 text-caption text-muted-foreground hover:text-foreground transition-colors"
              >
                <GitFork className="size-3 shrink-0 text-muted-foreground" />
                <span className="shrink-0">forked from</span>
                <span className="truncate text-foreground/85 group-hover/forkrow:underline underline-offset-2">
                  {parent.full_name}
                </span>
              </Link>
            )}

            {repo.license && (
              <div className="flex items-center gap-1.5 text-caption text-muted-foreground">
                <Scale className="size-3 shrink-0 text-muted-foreground" />
                <span className="text-foreground/85">
                  {repo.license.spdx_id ?? repo.license.name}
                </span>
                <span>license</span>
              </div>
            )}

            {repo.template_repository && (
              <div className="flex min-w-0 items-center gap-1.5 text-caption text-muted-foreground">
                <LayoutTemplate className="size-3 shrink-0" />
                <span className="shrink-0">made from</span>
                <Link
                  to={`/${repo.template_repository.full_name}/code` as string}
                  className="truncate text-foreground/85 underline-offset-2 hover:underline"
                >
                  {repo.template_repository.full_name}
                </Link>
              </div>
            )}

            <RepoFacts repo={repo} />
          </>
        ) : (
          <div className="flex flex-col gap-2">
            <Skeleton className="h-3 w-full" />
            <Skeleton className="h-3 w-4/5" />
            <Skeleton className="h-3 w-2/3" />
          </div>
        )}
      </div>
    </Card>
  );
}

const VISIBILITY: Record<string, { icon: LucideIcon; label: string }> = {
  public: { icon: BookOpen, label: "Public" },
  private: { icon: Lock, label: "Private" },
  internal: { icon: Building2, label: "Internal" },
};

function RepoFacts({ repo }: { repo: Repo }) {
  const owner = repo.owner.login;
  const counts = useRefCounts(owner, repo.name);
  const visibility = VISIBILITY[repo.visibility ?? (repo.private ? "private" : "public")];
  const Icon = visibility?.icon ?? BookOpen;
  const link = "underline-offset-2 hover:text-foreground hover:underline";
  return (
    <ul className="flex flex-col gap-1.5 text-caption text-muted-foreground *:flex *:items-center *:gap-1.5">
      <li>
        <Icon className="size-3 shrink-0" />
        {visibility?.label}
        {repo.archived && ", archived"}
        {repo.is_template && ", template"}
      </li>
      {repo.subscribers_count !== undefined && (
        <li>
          <Eye className="size-3 shrink-0" />
          {plural(repo.subscribers_count, "watcher")}
        </li>
      )}
      <li>
        <GitFork className="size-3 shrink-0" />
        <a
          href={`${repo.html_url}/forks`}
          target="_blank"
          rel="noreferrer"
          className={link}
          title="Open on GitHub"
        >
          {plural(repo.forks_count, "fork")}
        </a>
      </li>
      {counts.data && (
        <li>
          <GitBranch className="size-3 shrink-0" />
          <span>
            <Link to="/$owner/$repo/branches" params={{ owner, repo: repo.name }} className={link}>
              {plural(counts.data.branches, "branch", "branches")}
            </Link>
            {", "}
            <Link to="/$owner/$repo/tags" params={{ owner, repo: repo.name }} className={link}>
              {plural(counts.data.tags, "tag")}
            </Link>
          </span>
        </li>
      )}
    </ul>
  );
}

function plural(count: number, one: string, many = `${one}s`): string {
  return `${count.toLocaleString()} ${count === 1 ? one : many}`;
}

// ─── Releases ─────────────────────────────────────────────────────────────

function ReleasesCard({ owner, repo }: { owner: string; repo: string }) {
  const latest = useLatestRelease(owner, repo);
  const recent = useRepoReleases(owner, repo);
  const counts = useRefCounts(owner, repo);
  const total = counts.data?.releases ?? 0;

  if (counts.isPending)
    return (
      <Card variant="muted" className="flex flex-col p-3">
        <SectionHeader icon={<Tag className="size-3" />} title="Releases" />
        <div className="mt-2 flex flex-col gap-1.5">
          <Skeleton className="h-3.5 w-3/5" />
          <Skeleton className="h-3 w-2/5" />
        </div>
      </Card>
    );
  if (!total) return null;

  const current = latest.data;
  // Drafts sit first in GitHub's list, but nobody else can see them.
  const rest = (recent.data ?? []).filter((r) => !r.draft && r.id !== current?.id).slice(0, 3);
  const row =
    "-mx-1 flex min-w-0 items-baseline justify-between gap-2 rounded-md px-1 py-0.5 text-caption outline-none transition-colors hover:bg-accent focus-visible:ring-1 focus-visible:ring-ring";

  return (
    <Card variant="muted" className="flex flex-col p-3">
      <SectionHeader
        icon={<Tag className="size-3" />}
        title="Releases"
        meta={total.toLocaleString()}
        to={`/${owner}/${repo}/releases`}
      />
      <ul className="mt-2 flex flex-col gap-0.5">
        {[...(current ? [current] : []), ...rest].map((release) => (
          <li key={release.id}>
            <Link
              to={releasePath(owner, repo, release.tag_name) as string}
              className={row}
              title={release.name ?? release.tag_name}
            >
              <span className="truncate font-mono text-foreground">{release.tag_name}</span>
              {release.id === current?.id && (
                <span className="shrink-0 font-medium text-success">Latest</span>
              )}
              {release.prerelease && (
                <span className="shrink-0 text-muted-foreground">Pre-release</span>
              )}
              {release.published_at && (
                <span className="ml-auto shrink-0 text-muted-foreground">
                  {formatRelativeTime(release.published_at)}
                </span>
              )}
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}

// ─── Contributors ─────────────────────────────────────────────────────────

const PER_ROW = 11; // overlapping avatars per line — tuned for w-64 sidebar with size-md avatars
const DEFAULT_ROWS = 2;
const CONTRIBUTOR_SKELETON_KEYS = Array.from({ length: 11 }, (_, index) => `contributor-${index}`);
const LANGUAGE_SKELETON_KEYS = ["language-1", "language-2", "language-3"] as const;

function ContributorsCard({
  contributors,
  pending,
  repo,
}: {
  contributors: Contributor[] | undefined;
  pending: boolean;
  repo: Repo | undefined;
}) {
  const [expanded, setExpanded] = useState(false);
  const { data: count } = useContributorCount(repo?.owner.login ?? "", repo?.name ?? "");

  const [animateChanges, setAnimateChanges] = useState(false);

  // First data paint must be static: no avatar pop-in and no layout tween from
  // skeleton height to loaded content. Enable motion only after the contributors
  // list has been committed once, so expand/collapse still feels responsive.
  useEffect(() => {
    if (!contributors || animateChanges) return;
    const id = requestAnimationFrame(() => setAnimateChanges(true));
    return () => cancelAnimationFrame(id);
  }, [contributors, animateChanges]);

  if (!pending && (!contributors || contributors.length === 0)) return null;

  const list = contributors ?? [];
  const collapsedLimit = PER_ROW * DEFAULT_ROWS;
  const hasOverflow = list.length > collapsedLimit;

  // When collapsed: show first (PER_ROW * DEFAULT_ROWS) - 1 contributors and
  // reserve the trailing slot for the "+N" pill so row 2 still feels "full".
  const visible = expanded ? list : hasOverflow ? list.slice(0, collapsedLimit - 1) : list;
  const remaining = list.length - (collapsedLimit - 1);

  // Chunk into rows so each row gets its own -space-x overlap. Wrapping a
  // single flex row breaks the negative margin between visual rows.
  const rows: Contributor[][] = [];
  for (let i = 0; i < visible.length; i += PER_ROW) {
    rows.push(visible.slice(i, i + PER_ROW));
  }

  return (
    <Card variant="muted" className="flex flex-col p-3">
      <SectionHeader
        icon={<Users className="size-3" />}
        title="Contributors"
        meta={count?.toLocaleString()}
        href={repo ? `https://github.com/${repo.full_name}/graphs/contributors` : undefined}
      />

      <div className="mt-2">
        {pending && !contributors ? (
          <div className="flex -space-x-1">
            {CONTRIBUTOR_SKELETON_KEYS.map((key) => (
              <Skeleton key={key} className="size-6 rounded-full ring-2 ring-(--color-bg-subtle)" />
            ))}
          </div>
        ) : (
          <motion.div
            layout={animateChanges}
            transition={animateChanges ? SECTION_SPRING : { duration: 0 }}
            className="flex flex-col gap-3"
          >
            {rows.map((row, rowIdx) => {
              const isLastVisibleRow = rowIdx === rows.length - 1;
              const showMorePill = !expanded && hasOverflow && isLastVisibleRow;
              return (
                <div key={row.map(contributorKey).join("/")} className="flex -space-x-1">
                  <AnimatePresence initial={false}>
                    {row.map((c, i) => (
                      <motion.span
                        key={contributorKey(c)}
                        layout={animateChanges}
                        initial={false}
                        animate={{ opacity: 1, scale: 1 }}
                        exit={animateChanges ? { opacity: 0, scale: 0.5 } : undefined}
                        transition={animateChanges ? SECTION_SPRING : { duration: 0 }}
                        className="relative"
                        style={{ zIndex: PER_ROW - i }}
                      >
                        {c.login && c.avatar_url ? (
                          <span
                            title={`${c.login} · ${c.contributions} commit${c.contributions === 1 ? "" : "s"}`}
                            className="contributor-avatar-wrap"
                          >
                            <ProfileLink login={c.login} className="block">
                              <Avatar
                                login={c.login}
                                avatarUrl={c.avatar_url}
                                size="md"
                                className="ring-2 ring-(--color-bg-subtle) transition-transform hover:scale-110"
                              />
                            </ProfileLink>
                            <span className="tint-overlay" />
                          </span>
                        ) : (
                          <span
                            title={`${c.contributions} commits (anonymous)`}
                            className="flex size-6 items-center justify-center rounded-full bg-accent font-mono text-micro text-muted-foreground ring-2 ring-(--color-bg-subtle)"
                          >
                            ?
                          </span>
                        )}
                      </motion.span>
                    ))}

                    {showMorePill && (
                      <motion.button
                        key="more"
                        layout={animateChanges}
                        type="button"
                        onClick={() => setExpanded(true)}
                        initial={false}
                        animate={{ opacity: 1, scale: 1 }}
                        exit={animateChanges ? { opacity: 0, scale: 0.5 } : undefined}
                        transition={animateChanges ? SECTION_SPRING : { duration: 0 }}
                        className={cn(
                          "relative flex size-6 items-center justify-center rounded-full",
                          "bg-accent text-foreground/85",
                          "ring-2 ring-(--color-bg-subtle)",
                          "font-mono text-micro font-medium tabular-nums",
                          "hover:bg-accent/70 hover:text-foreground hover:scale-110 hover:z-10",
                          "transition-all outline-none focus-visible:ring-ring",
                        )}
                        aria-label={`Show ${remaining} more contributors`}
                      >
                        +{remaining}
                      </motion.button>
                    )}
                  </AnimatePresence>
                </div>
              );
            })}

            {expanded && hasOverflow && (
              <button
                type="button"
                onClick={() => setExpanded(false)}
                className={cn(
                  "self-start text-caption font-medium text-muted-foreground",
                  "transition-colors hover:text-foreground",
                  "outline-none focus-visible:ring-1 focus-visible:ring-ring rounded-sm",
                )}
              >
                Show less
              </button>
            )}
          </motion.div>
        )}
      </div>
    </Card>
  );
}

// ─── Languages ────────────────────────────────────────────────────────────

function contributorKey(contributor: Contributor) {
  return contributor.login ?? contributor.avatar_url ?? `anonymous-${contributor.contributions}`;
}

function LanguagesCard({
  languages,
  pending,
}: {
  languages: LanguageShare[] | undefined;
  pending: boolean;
}) {
  if (!pending && (!languages || languages.length === 0)) return null;
  return (
    <Card variant="muted" className="flex flex-col p-3">
      <SectionHeader icon={<LanguagesIcon className="size-3" />} title="Languages" />
      <div className="mt-2">
        {pending || !languages ? (
          <div className="flex flex-col gap-2">
            <Skeleton className="h-2 w-full rounded-full" />
            <div className="flex flex-wrap gap-x-3 gap-y-1.5">
              {LANGUAGE_SKELETON_KEYS.map((key) => (
                <Skeleton key={key} className="h-3 w-20" />
              ))}
            </div>
          </div>
        ) : (
          <LanguageBar languages={languages} />
        )}
      </div>
    </Card>
  );
}

// ─── Shared bits ──────────────────────────────────────────────────────────

function SectionHeader({
  icon,
  title,
  meta,
  href,
  to,
}: {
  icon: React.ReactNode;
  title: string;
  meta?: string;
  href?: string;
  to?: string;
}) {
  const inner = (
    <>
      <span className="text-muted-foreground">{icon}</span>
      <span className="flex-1 text-caption font-medium text-muted-foreground">{title}</span>
      {meta && <span className="text-caption tabular-nums text-muted-foreground">{meta}</span>}
    </>
  );
  if (to)
    return (
      <Link
        to={to}
        className="flex items-center gap-1.5 rounded-sm outline-none transition-colors hover:[&_*]:text-foreground focus-visible:ring-1 focus-visible:ring-ring"
      >
        {inner}
      </Link>
    );
  if (href) {
    return (
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className="group/sec flex items-center gap-1.5 outline-none transition-colors hover:[&_*]:text-foreground focus-visible:rounded-sm focus-visible:ring-1 focus-visible:ring-ring"
      >
        {inner}
      </a>
    );
  }
  return <div className="flex items-center gap-1.5">{inner}</div>;
}
