import { Link } from "@tanstack/react-router";
import { GitCommit } from "lucide-react";
import { useState } from "react";
import { CheckMark, VerifiedMark } from "@/app/components/repo/CommitBadges";
import { ShaChip } from "@/app/components/ui/ShaChip";
import { ProfileLink } from "@/app/components/user/ProfileLink";
import type { CheckState, CommitSummary } from "@/app/hooks/useRepoCommits";
import { formatRelativeTime } from "@/app/lib/time";

export type CommitRowProps = {
  commit: CommitSummary;
  owner: string;
  repo: string;
  graphSlot?: React.ReactNode;
  checks?: CheckState;
};

export function CommitRow({ commit, owner, repo, graphSlot, checks }: CommitRowProps) {
  const [bodyOpen, setBodyOpen] = useState(false);
  const { title, body } = splitMessage(commit.commit.message);

  const displayAuthor = commit.author?.login ?? commit.commit.author.name;
  const authorLogin = commit.author?.login;
  const avatar = commit.author?.avatar_url;

  return (
    <div className="group flex items-start gap-3 px-3 py-2.5 transition-colors hover:bg-muted rounded-lg">
      {graphSlot}
      {/* Left: title + meta */}
      <div className="min-w-0 flex-1">
        <div className="text-body font-[475] leading-snug break-words text-foreground">
          <Link
            to="/$owner/$repo/commit/$sha"
            params={{ owner, repo, sha: commit.sha }}
            data-keyboard-list-item
            className="rounded-sm outline-none focus-visible:ring-1 focus-visible:ring-ring"
          >
            {title}
          </Link>
          {body && !bodyOpen && (
            <button
              type="button"
              onClick={() => setBodyOpen(true)}
              className="ml-1.5 inline-flex rounded-md bg-muted px-1.5 py-px text-micro text-muted-foreground transition-colors hover:text-foreground"
              aria-label="Expand commit message"
              aria-expanded={false}
            >
              ···
            </button>
          )}
        </div>

        {body && bodyOpen && (
          <>
            <pre className="mt-2 whitespace-pre-wrap rounded-lg bg-muted p-3 font-mono text-caption leading-relaxed text-muted-foreground">
              {body}
            </pre>
            <button
              type="button"
              onClick={() => setBodyOpen(false)}
              className="mt-1 rounded-md bg-muted px-1.5 py-px text-micro text-muted-foreground transition-colors hover:text-foreground"
            >
              collapse
            </button>
          </>
        )}

        {/* Author + time */}
        <div className="mt-1 flex items-center gap-2 text-ui min-w-0 text-muted-foreground">
          {avatar ? (
            <img
              src={avatar}
              alt=""
              loading="lazy"
              decoding="async"
              className="size-5 shrink-0 rounded-full"
            />
          ) : (
            <GitCommit className="size-3 shrink-0 text-muted-foreground" />
          )}
          {authorLogin ? (
            <ProfileLink login={authorLogin} className="truncate font-[475]">
              {displayAuthor}
            </ProfileLink>
          ) : (
            <span className="truncate font-[475]">{displayAuthor}</span>
          )}
          <span className="shrink-0 text-muted-foreground">
            {formatRelativeTime(commit.commit.author.date)}
          </span>
          {commit.commit.verification?.verified && <VerifiedMark />}
          <CheckMark state={checks} />
        </div>
      </div>

      {/* Right: SHA */}
      <ShaChip className="shrink-0" sha={commit.sha} link={{ owner, repo }} />
    </div>
  );
}

function splitMessage(message: string): { title: string; body: string } {
  const trimmed = message.trim();
  const splitIdx = trimmed.indexOf("\n\n");
  if (splitIdx === -1) return { title: trimmed, body: "" };
  return {
    title: trimmed.slice(0, splitIdx).trim(),
    body: trimmed.slice(splitIdx + 2).trim(),
  };
}
