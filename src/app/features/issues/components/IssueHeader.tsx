import { Link } from "@tanstack/react-router";
import { ArrowLeft, Link2, Lock, Pencil, Pin } from "lucide-react";
import { type FormEvent, type ReactNode, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/app/components/ui/button";
import { Container } from "@/app/components/ui/Container";
import { Input } from "@/app/components/ui/input";
import { ProfileLink } from "@/app/components/user/ProfileLink";
import { IssueActionsMenu } from "@/app/features/issues/components/IssueActionsMenu";
import { IssueStatePill } from "@/app/features/issues/components/IssueStatePill";
import { useUpdateIssue } from "@/app/features/issues/hooks";
import type { IssueMeta } from "@/app/features/issues/meta";
import type { RepoIssue } from "@/app/features/issues/schemas";
import { TipButton } from "@/app/features/pulls/components/TipButton";
import { useCanMutate } from "@/app/lib/connectivity";
import { formatFullDate, formatRelativeTime } from "@/app/lib/time";

export function BackToIssues({ owner, repo }: { owner: string; repo: string }) {
  return (
    <Link
      to="/$owner/$repo/issues"
      params={{ owner, repo }}
      className="mb-3 -ml-1.5 inline-flex items-center gap-1.5 rounded-sm px-1.5 py-1 text-caption text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring"
    >
      <ArrowLeft className="size-3" strokeWidth={2.25} />
      All issues
    </Link>
  );
}

export function IssueHeader({
  owner,
  repo,
  issue,
  meta,
  canEdit,
  canPush,
}: {
  owner: string;
  repo: string;
  issue: RepoIssue;
  meta: IssueMeta | undefined;
  canEdit: boolean;
  canPush: boolean;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const update = useUpdateIssue(owner, repo);
  const { canMutate, reason } = useCanMutate();

  const save = (e: FormEvent) => {
    e.preventDefault();
    const title = draft?.trim();
    if (!title) return;
    setDraft(null);
    if (title === issue.title) return;
    // Rolled back and told by the hook; hand the text back to try again.
    update.mutate({ issueNumber: issue.number, title }, { onError: () => setDraft(title) });
  };

  return (
    <Container className="pt-5 pb-4 @3xl/pane:pt-6">
      <BackToIssues owner={owner} repo={repo} />
      {draft !== null ? (
        <form onSubmit={save} className="flex flex-wrap items-center gap-2">
          <Input
            autoFocus
            aria-label="Issue title"
            value={draft}
            maxLength={256}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Escape") return;
              e.stopPropagation();
              setDraft(null);
            }}
            className="h-8 min-w-0 flex-1 basis-60 text-body-lg"
          />
          <Button type="submit" size="sm" disabled={!draft.trim()}>
            Save
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setDraft(null)}>
            Cancel
          </Button>
        </form>
      ) : (
        <div className="group/title flex items-start gap-2">
          <h1 className="min-w-0 text-heading font-[475] tracking-tight text-foreground [overflow-wrap:anywhere]">
            {issue.title}
          </h1>
          {canEdit && (
            <TipButton
              icon={Pencil}
              label="Edit title"
              disabled={!canMutate}
              title={reason}
              onClick={() => setDraft(issue.title)}
              className="mt-0.5 text-muted-foreground opacity-0 focus-visible:opacity-100 group-hover/title:opacity-100 [@media(hover:none)]:opacity-100"
            />
          )}
          <div className="ml-auto flex shrink-0 items-center gap-0.5">
            <TipButton
              icon={Link2}
              label="Copy link"
              size="icon-sm"
              className="text-muted-foreground"
              onClick={() =>
                void navigator.clipboard
                  .writeText(
                    issue.html_url ?? `https://github.com/${owner}/${repo}/issues/${issue.number}`,
                  )
                  .then(() => toast.success("Link copied"))
              }
            />
            <IssueActionsMenu
              owner={owner}
              repo={repo}
              issue={issue}
              meta={meta}
              canPush={canPush}
            />
          </div>
        </div>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-caption text-muted-foreground">
        <IssueStatePill state={issue.state} reason={issue.state_reason} />
        {meta?.isPinned && <Fact icon={<Pin className="size-3" aria-hidden />}>Pinned</Fact>}
        {(meta?.locked ?? issue.locked) && (
          <Fact icon={<Lock className="size-3" aria-hidden />}>Locked</Fact>
        )}
        <Dot />
        <span className="font-mono">#{issue.number}</span>
        <Dot />
        <span>
          <ProfileLink login={issue.user.login} className="font-medium text-foreground" /> opened
          this{" "}
          <time dateTime={issue.created_at} title={formatFullDate(issue.created_at)}>
            {formatRelativeTime(issue.created_at)}
          </time>
        </span>
        {issue.comments > 0 && (
          <>
            <Dot />
            <span>
              {issue.comments} {issue.comments === 1 ? "comment" : "comments"}
            </span>
          </>
        )}
      </div>
    </Container>
  );
}

const Dot = () => (
  <span className="opacity-50" aria-hidden>
    ·
  </span>
);

const Fact = ({ icon, children }: { icon: ReactNode; children: ReactNode }) => (
  <span className="ml-1 inline-flex items-center gap-1">
    {icon}
    {children}
  </span>
);
