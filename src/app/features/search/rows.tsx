import { Link } from "@tanstack/react-router";
import { GitFork, Hash, Star } from "lucide-react";
import type { ReactNode } from "react";
import { RepoMark } from "@/app/components/shell/RepoMark";
import { Avatar } from "@/app/components/ui/avatar";
import { Badge } from "@/app/components/ui/badge";
import { cn } from "@/app/lib/cn";
import { formatRelativeTime } from "@/app/lib/time";
import type { CodeHit, CommitHit, RepositoryHit, TopicHit, UserDetail, UserHit } from "./api";
import { highlight, searchTerms } from "./query";

const compact = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });

const TITLE_LINK = cn(
  "min-w-0 text-body font-[475] text-foreground outline-none [overflow-wrap:anywhere]",
  "after:absolute after:inset-0 after:z-10 after:rounded-lg after:content-['']",
  "focus-visible:after:ring-1 focus-visible:after:ring-ring",
);

function Row({ mark, children }: { mark: ReactNode; children: ReactNode }) {
  return (
    <div className="relative flex items-start gap-3 rounded-lg px-4 py-2.5 transition-colors hover:bg-muted">
      <span className="mt-0.5 shrink-0">{mark}</span>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">{children}</div>
    </div>
  );
}

const Meta = ({ children }: { children: ReactNode }) => (
  <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-ui text-muted-foreground">
    {children}
  </div>
);

export function RepositoryResult({ repo }: { repo: RepositoryHit }) {
  const [owner = "", name = ""] = repo.full_name.split("/");
  return (
    <Row mark={<RepoMark repo={repo.full_name} />}>
      <div className="flex flex-wrap items-center gap-2">
        <Link
          to="/$owner/$repo"
          params={{ owner, repo: name }}
          data-keyboard-list-item
          className={cn(TITLE_LINK, "font-mono")}
        >
          {repo.full_name}
        </Link>
        {repo.private && <Badge variant="outline">Private</Badge>}
        {repo.archived && <Badge variant="outline">Archived</Badge>}
      </div>
      {repo.description && (
        <p className="line-clamp-2 text-ui text-muted-foreground">{repo.description}</p>
      )}
      <Meta>
        {repo.language && <span>{repo.language}</span>}
        <span className="inline-flex items-center gap-1 tabular-nums">
          <Star className="size-3" aria-hidden />
          {compact.format(repo.stargazers_count)}
          <span className="sr-only">stars</span>
        </span>
        <span className="inline-flex items-center gap-1 tabular-nums">
          <GitFork className="size-3" aria-hidden />
          {compact.format(repo.forks_count)}
          <span className="sr-only">forks</span>
        </span>
        {repo.pushed_at && <span>updated {formatRelativeTime(repo.pushed_at)}</span>}
      </Meta>
      {repo.topics.length > 0 && (
        <div className="mt-1 flex flex-wrap gap-1">
          {repo.topics.slice(0, 6).map((topic) => (
            <Badge key={topic} variant="secondary" asChild>
              <Link
                to="/search"
                search={{ type: "repositories", q: `topic:${topic}` }}
                className="relative z-20"
              >
                {topic}
              </Link>
            </Badge>
          ))}
        </div>
      )}
    </Row>
  );
}

/** One file, with the lines that matched. Search results carry no line numbers. */
export function CodeResult({ hit, q }: { hit: CodeHit; q: string }) {
  const [owner = "", repo = ""] = hit.repository.full_name.split("/");
  const fragments = hit.text_matches.filter((match) => match.property !== "path").slice(0, 3);
  return (
    <Row mark={<RepoMark repo={hit.repository.full_name} />}>
      <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 font-mono text-ui">
        <span className="text-muted-foreground">{hit.repository.full_name}</span>
        <Link
          to="/$owner/$repo/code"
          params={{ owner, repo }}
          search={{ path: hit.path, view: "blob", q: searchTerms(q) || undefined }}
          data-keyboard-list-item
          className={cn(TITLE_LINK, "text-ui")}
        >
          {hit.path}
        </Link>
      </div>
      {fragments.length > 0 && (
        <div className="mt-1.5 flex flex-col divide-y divide-border overflow-hidden rounded-lg border border-border bg-background">
          {fragments.map((match, index) => (
            <pre
              // biome-ignore lint/suspicious/noArrayIndexKey: fragments never reorder
              key={index}
              className="overflow-hidden px-3 py-2 font-mono text-code break-words whitespace-pre-wrap text-foreground"
            >
              {highlight(match.fragment, match.matches).map((piece, i) =>
                piece.hit ? (
                  // biome-ignore lint/suspicious/noArrayIndexKey: pieces never reorder
                  <mark key={i} className="rounded-sm bg-(--color-warning)/25 text-inherit">
                    {piece.text}
                  </mark>
                ) : (
                  piece.text
                ),
              )}
            </pre>
          ))}
        </div>
      )}
    </Row>
  );
}

export function UserResult({ user, detail }: { user: UserHit; detail?: UserDetail }) {
  return (
    <Row mark={<Avatar login={user.login} avatarUrl={user.avatar_url} size="md" />}>
      <div className="flex flex-wrap items-baseline gap-x-2">
        <Link
          to="/$username"
          params={{ username: user.login }}
          data-keyboard-list-item
          className={TITLE_LINK}
        >
          {detail?.name || user.login}
        </Link>
        <span className="font-mono text-ui text-muted-foreground">{user.login}</span>
        {user.type === "Organization" && <Badge variant="outline">Organization</Badge>}
      </div>
      {detail?.about && (
        <p className="line-clamp-2 text-ui text-muted-foreground">{detail.about}</p>
      )}
    </Row>
  );
}

export function CommitResult({ hit }: { hit: CommitHit }) {
  const [owner = "", repo = ""] = hit.repository.full_name.split("/");
  const author = hit.author?.login ?? hit.commit.author.name;
  return (
    <Row
      mark={
        <Avatar login={author} avatarUrl={hit.author?.avatar_url} size="sm" className="-mt-0.5" />
      }
    >
      <Link
        to="/$owner/$repo/commit/$sha"
        params={{ owner, repo, sha: hit.sha }}
        data-keyboard-list-item
        className={TITLE_LINK}
      >
        {hit.commit.message.split("\n")[0]}
      </Link>
      <Meta>
        <span className="flex min-w-0 items-center gap-1.5">
          <RepoMark repo={hit.repository.full_name} />
          <span className="truncate font-mono">{hit.repository.full_name}</span>
        </span>
        <span className="font-mono">{hit.sha.slice(0, 7)}</span>
        <span>
          {author} · {formatRelativeTime(hit.commit.author.date)}
        </span>
      </Meta>
    </Row>
  );
}

export function TopicResult({ topic }: { topic: TopicHit }) {
  return (
    <Row mark={<Hash className="size-4 text-muted-foreground" aria-hidden />}>
      <Link
        to="/search"
        search={{ type: "repositories", q: `topic:${topic.name}` }}
        data-keyboard-list-item
        className={TITLE_LINK}
      >
        {topic.display_name || topic.name}
      </Link>
      {topic.short_description && (
        <p className="line-clamp-2 text-ui text-muted-foreground">{topic.short_description}</p>
      )}
    </Row>
  );
}
