import { Link } from "@tanstack/react-router";
import { Check, Clock, MessageSquare, RefreshCw, Users, X } from "lucide-react";
import { type ReactNode, useMemo } from "react";
import { toast } from "sonner";
import { Avatar } from "@/app/components/ui/avatar";
import { Card } from "@/app/components/ui/card";
import { ProfileLink } from "@/app/components/user/ProfileLink";
import { IssueStateIcon } from "@/app/features/issues/components/IssueStateIcon";
import { LabelPill } from "@/app/features/issues/components/LabelPill";
import { ProjectsCard } from "@/app/features/projects/components/ProjectsCard";
import { type LinkedIssue, usePrExtras } from "@/app/features/pulls/actions";
import {
  AssigneesPicker,
  LabelsPicker,
  LinkedIssuesPicker,
  MilestonePicker,
  ReviewersPicker,
} from "@/app/features/pulls/components/PropertyPickers";
import { TipButton } from "@/app/features/pulls/components/TipButton";
import { toastFailure, useUpdatePr } from "@/app/features/pulls/hooks";
import {
  addClosingReference,
  removeClosingReference,
} from "@/app/features/pulls/lib/closingKeywords";
import { type Reviewer, reviewersOf } from "@/app/features/pulls/lib/reviewers";
import {
  reviewerDisplayLogin,
  useSetPrAssignees,
  useSetPrLabels,
  useSetPrMilestone,
  useSetPrReviewers,
} from "@/app/features/pulls/pickers";
import type { PullRequest, Review } from "@/app/features/pulls/schemas";
import { usePrAccess } from "@/app/features/pulls/usePrAccess";

type Props = { owner: string; repo: string; pr: PullRequest };

export function PrSidebar({ owner, repo, pr, reviews }: Props & { reviews: Review[] }) {
  const access = usePrAccess(owner, repo, pr);
  const setAssignees = useSetPrAssignees(owner, repo, pr.number);
  const setLabels = useSetPrLabels(owner, repo, pr.number);
  const setMilestone = useSetPrMilestone(owner, repo, pr.number);
  const target = { owner, repo };
  const labels = pr.labels.map((label) => label.name);
  const { canTriage } = access;

  return (
    <div className="flex flex-col gap-4">
      <Card variant="surface" className="gap-0 divide-y divide-border p-0">
        <Reviewers {...target} pr={pr} reviews={reviews} canEdit={canTriage} />

        <Property
          title="Assignees"
          empty="No one"
          picker={
            canTriage && (
              <AssigneesPicker
                {...target}
                selected={pr.assignees.map((a) => a.login)}
                onToggle={(login, next) =>
                  setAssignees.mutate(
                    next ? { add: [login], remove: [] } : { add: [], remove: [login] },
                  )
                }
              />
            )
          }
        >
          {pr.assignees.length > 0 &&
            pr.assignees.map((person) => (
              <Person key={person.login} login={person.login} avatarUrl={person.avatar_url} />
            ))}
        </Property>

        <Property
          title="Labels"
          empty="None"
          picker={
            canTriage && (
              <LabelsPicker
                {...target}
                selected={labels}
                onToggle={(name, next) =>
                  setLabels.mutate({
                    names: next ? [...labels, name] : labels.filter((n) => n !== name),
                  })
                }
              />
            )
          }
        >
          {pr.labels.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {pr.labels.map((label) => (
                <LabelPill key={label.id} label={label} size="sm" />
              ))}
            </div>
          )}
        </Property>

        <Property
          title="Milestone"
          empty="None"
          picker={
            canTriage && (
              <MilestonePicker
                {...target}
                selectedId={pr.milestone?.id}
                onChange={(milestone) => setMilestone.mutate({ milestone })}
              />
            )
          }
        >
          {pr.milestone && <span className="text-ui text-foreground">{pr.milestone.title}</span>}
        </Property>

        <Development {...target} pr={pr} access={access} />
      </Card>
      <ProjectsCard owner={owner} repo={repo} number={pr.number} />
    </div>
  );
}

/** One line while it is empty, so an untouched pull request doesn't stack up blank cards. */
export function Property({
  title,
  empty,
  picker,
  children,
}: {
  title: string;
  empty: string;
  picker?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <section aria-label={title} className="px-3 py-2">
      <div className="flex min-h-5 items-center gap-2">
        <h2 className="flex-1 text-caption font-medium text-muted-foreground">{title}</h2>
        {!children && <span className="text-caption text-(--color-fg-faint)">{empty}</span>}
        {picker || null}
      </div>
      {children && <div className="mt-1.5 flex flex-col gap-1.5">{children}</div>}
    </section>
  );
}

export function Person({
  login,
  avatarUrl,
  children,
}: {
  login: string;
  avatarUrl: string;
  children?: ReactNode;
}) {
  return (
    <div className="flex min-h-6 items-center gap-2">
      <Avatar login={login} avatarUrl={avatarUrl} size="sm" />
      <ProfileLink login={login} className="min-w-0 flex-1 truncate text-ui text-foreground">
        {login}
      </ProfileLink>
      {children}
    </div>
  );
}

function Reviewers({
  owner,
  repo,
  pr,
  reviews,
  canEdit,
}: Props & { reviews: Review[]; canEdit: boolean }) {
  const setReviewers = useSetPrReviewers(owner, repo, pr.number, pr.node_id);
  const people = useMemo(() => reviewersOf(pr, reviews), [pr, reviews]);
  const teams = pr.requested_teams ?? [];
  const canAsk = canEdit && pr.state === "open";

  return (
    <Property
      title="Reviewers"
      empty="No one"
      picker={
        canAsk && (
          <ReviewersPicker
            owner={owner}
            repo={repo}
            author={pr.user?.login}
            reviewers={pr.requested_reviewers.map((r) => r.login)}
            teams={teams}
            onReviewer={(login, next) =>
              setReviewers.mutate(
                next ? { add: [login], remove: [] } : { add: [], remove: [login] },
              )
            }
            onTeam={(team, next) =>
              setReviewers.mutate(
                next
                  ? { add: [], remove: [], addTeams: [team] }
                  : { add: [], remove: [], removeTeams: [team.slug] },
              )
            }
          />
        )
      }
    >
      {people.length + teams.length > 0 && (
        <>
          {people.map((person) => (
            <Person key={person.login} login={person.login} avatarUrl={person.avatar_url}>
              {canAsk && !person.requested && (
                <TipButton
                  icon={RefreshCw}
                  label={`Ask ${person.login} to review again`}
                  disabled={setReviewers.isPending}
                  onClick={() =>
                    setReviewers.mutate({ add: [reviewerDisplayLogin(person.login)], remove: [] })
                  }
                />
              )}
              <Standing reviewer={person} />
            </Person>
          ))}
          {teams.map((team) => (
            <div key={team.slug} className="flex min-h-6 items-center gap-2 text-ui">
              <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-muted">
                <Users className="size-3.5 text-muted-foreground" aria-hidden />
              </span>
              <span className="min-w-0 flex-1 truncate" title={team.slug}>
                {team.name}
              </span>
              <Mark {...WAITING} />
            </div>
          ))}
        </>
      )}
    </Property>
  );
}

type MarkProps = { icon: typeof Check; tone: string; label: string };
const WAITING: MarkProps = { icon: Clock, tone: "text-(--color-warning)", label: "Waiting" };
const STANDING: Partial<Record<NonNullable<Reviewer["state"]>, MarkProps>> = {
  APPROVED: { icon: Check, tone: "text-(--color-success)", label: "Approved" },
  CHANGES_REQUESTED: { icon: X, tone: "text-destructive", label: "Changes" },
  COMMENTED: { icon: MessageSquare, tone: "text-muted-foreground", label: "Commented" },
};

function Standing({ reviewer }: { reviewer: Reviewer }) {
  if (reviewer.requested) return <Mark {...WAITING} />;
  const mark = reviewer.state && STANDING[reviewer.state];
  return mark ? (
    <Mark {...mark} />
  ) : (
    <span className="text-caption text-muted-foreground">Dismissed</span>
  );
}

function Mark({ icon: Icon, tone, label }: MarkProps) {
  return (
    <span className="inline-flex shrink-0 items-center gap-1 text-caption text-muted-foreground">
      <Icon className={`size-3.5 ${tone}`} aria-hidden />
      {label}
    </span>
  );
}

function Development({
  owner,
  repo,
  pr,
  access,
}: Props & { access: ReturnType<typeof usePrAccess> }) {
  const extras = usePrExtras(owner, repo, pr.number);
  const update = useUpdatePr(owner, repo, pr.number);
  const repository = `${owner}/${repo}`;
  const issues = extras.data?.linkedIssues ?? [];
  const here = issues.filter((i) => i.repository.toLowerCase() === repository.toLowerCase());
  const more = (extras.data?.linkedIssueCount ?? 0) - issues.length;
  // GitHub only reads closing words when the pull request merges into the default branch.
  const canLink =
    access.canEdit && pr.state === "open" && pr.base.ref === access.defaultBranch && !!extras.data;

  function toggle(issue: { number: number }, next: boolean) {
    const reference = { repository, number: issue.number };
    const body = pr.body ?? "";
    const changed = next
      ? addClosingReference(body, reference, repository)
      : removeClosingReference(body, reference, repository);
    if (changed === body) {
      if (!next)
        toast.error(`Couldn't unlink #${issue.number}`, {
          description:
            "It was linked by hand on GitHub, not in the description, so it has to be unlinked there.",
        });
      return;
    }
    update.mutate(
      { body: changed },
      {
        onError: (error) =>
          toastFailure(next ? "Couldn't link the issue" : "Couldn't unlink the issue", error),
      },
    );
  }

  return (
    <Property
      title="Development"
      empty={
        extras.isError ? "Couldn't load the issues" : extras.isPending ? "" : "No linked issues"
      }
      picker={
        canLink && (
          <LinkedIssuesPicker
            owner={owner}
            repo={repo}
            linked={here}
            onToggle={toggle}
            disabled={update.isPending}
          />
        )
      }
    >
      {issues.length > 0 && (
        <>
          <p className="text-caption text-muted-foreground">
            {pr.merged ? "Closed by this pull request" : "Closes when this merges"}
          </p>
          {issues.map((issue) => (
            <LinkedIssueRow key={`${issue.repository}#${issue.number}`} issue={issue} here={here} />
          ))}
          {more > 0 && (
            <p className="text-caption text-muted-foreground">And {more} more on GitHub</p>
          )}
        </>
      )}
    </Property>
  );
}

function LinkedIssueRow({ issue, here }: { issue: LinkedIssue; here: LinkedIssue[] }) {
  const [owner = "", repo = ""] = issue.repository.split("/");
  return (
    <Link
      to="/$owner/$repo/issues/$number"
      params={{ owner, repo, number: issue.number }}
      className="flex min-w-0 items-start gap-1.5 rounded-sm text-ui text-foreground outline-none hover:underline focus-visible:ring-1 focus-visible:ring-ring"
    >
      <IssueStateIcon
        state={issue.state === "OPEN" ? "open" : "closed"}
        reason={issue.stateReason}
        className="mt-0.5 size-3.5 shrink-0"
      />
      <span className="min-w-0 break-words">
        {issue.title}{" "}
        <span className="font-mono text-caption text-muted-foreground">
          {here.includes(issue) ? "" : issue.repository}#{issue.number}
        </span>
      </span>
    </Link>
  );
}
