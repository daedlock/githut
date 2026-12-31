import { useId, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/app/components/ui/button";
import { Checkbox } from "@/app/components/ui/checkbox";
import { Label } from "@/app/components/ui/label";
import { Skeleton } from "@/app/components/ui/skeleton";
import { Textarea } from "@/app/components/ui/textarea";
import { ProfileLink } from "@/app/components/user/ProfileLink";
import { useCanMutate } from "@/app/lib/connectivity";
import { describeError } from "@/app/lib/github/errors";
import { useApprovals, usePendingDeployments } from "../hooks";
import { formatUntil } from "../lib/format";
import { useReviewDeployments } from "../mutations";
import type { PendingDeployment, WorkflowRun } from "../schemas";
import { Panel, QueryError } from "./Notice";

const reviewerNames = ({ reviewers }: PendingDeployment) =>
  reviewers
    .map(({ reviewer }) => reviewer.login ?? reviewer.name ?? reviewer.slug)
    .filter((name): name is string => !!name);

/** What keeps one environment waiting. */
export function deploymentWait(d: PendingDeployment, now = Date.now()): string {
  const parts: string[] = [];
  const names = reviewerNames(d);
  if (names.length)
    parts.push(`Needs approval from ${names.length > 1 ? "one of " : ""}${names.join(", ")}.`);
  if (d.wait_timer > 0) {
    const ends = d.wait_timer_started_at
      ? new Date(Date.parse(d.wait_timer_started_at) + d.wait_timer * 60_000).toISOString()
      : null;
    const until = ends && formatUntil(ends, now);
    if (until) parts.push(`Its wait timer ends ${until}.`);
    else if (!ends) parts.push(`It then waits ${d.wait_timer} minutes.`);
  }
  // Rules enforced by an app don't show up in this list.
  return parts.join(" ") || "Held by the environment's protection rules.";
}

/** Environments holding the run until someone reviews them. */
export function PendingDeployments({
  owner,
  repo,
  run,
}: {
  owner: string;
  repo: string;
  run: WorkflowRun;
}) {
  const query = usePendingDeployments(owner, repo, run.id, run.status === "waiting");
  // Reviewers don't need write access; GitHub says who can approve.
  const { canMutate, reason } = useCanMutate();
  const review = useReviewDeployments(owner, repo, run.id);
  const [off, setOff] = useState<ReadonlySet<number>>(new Set());
  const [comment, setComment] = useState("");
  const id = useId();
  if (run.status !== "waiting") return null;
  if (query.isPending) return <Skeleton className="h-32 w-full rounded-lg" />;
  if (query.isError && !query.data)
    return (
      <QueryError
        title="Couldn't load what this run is waiting for."
        error={query.error}
        onRetry={() => void query.refetch()}
      />
    );
  const pending = query.data ?? [];
  if (!pending.length) return null;
  const mine = pending.filter((d) => d.current_user_can_approve);
  const chosen = mine.filter((d) => !off.has(d.environment.id));

  const send = (state: "approved" | "rejected") =>
    review.mutate(
      {
        environmentIds: chosen.map((d) => d.environment.id),
        state,
        comment: comment.trim(),
      },
      {
        onSuccess: () => {
          toast.success(state === "approved" ? "Deployment approved" : "Deployment rejected");
          setComment("");
        },
      },
    );

  return (
    <Panel tone="warning" label="Waiting for review" className="flex flex-col gap-4">
      <h2 className="text-ui font-medium">Waiting for review before deploying</h2>
      <ul className="flex flex-col gap-3">
        {pending.map((d) => {
          const box = `${id}-${d.environment.id}`;
          return (
            <li key={d.environment.id} className="flex items-start gap-2.5">
              {d.current_user_can_approve ? (
                <Checkbox
                  id={box}
                  className="mt-0.5"
                  checked={!off.has(d.environment.id)}
                  onCheckedChange={(on) =>
                    setOff((prev) => {
                      const next = new Set(prev);
                      if (on === true) next.delete(d.environment.id);
                      else next.add(d.environment.id);
                      return next;
                    })
                  }
                />
              ) : null}
              <div className="flex min-w-0 flex-col gap-0.5 text-ui">
                <Label htmlFor={d.current_user_can_approve ? box : undefined} className="text-ui">
                  {d.environment.name}
                </Label>
                <p className="text-muted-foreground">
                  {deploymentWait(d)}
                  {d.current_user_can_approve ? "" : " Your account can't review it."}
                </p>
              </div>
            </li>
          );
        })}
      </ul>
      {mine.length ? (
        <>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-comment`} className="text-ui">
              Comment <span className="font-normal text-muted-foreground">(optional)</span>
            </Label>
            <Textarea
              id={`${id}-comment`}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              rows={2}
            />
          </div>
          {review.isError ? (
            <p role="alert" className="text-ui text-destructive">
              {describeError(review.error)}
            </p>
          ) : null}
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              disabled={!canMutate || !chosen.length || review.isPending}
              onClick={() => send("approved")}
            >
              Approve and deploy
            </Button>
            <Button
              size="sm"
              variant="destructive"
              disabled={!canMutate || !chosen.length || review.isPending}
              onClick={() => send("rejected")}
            >
              Reject
            </Button>
            <span className="text-ui text-muted-foreground">
              {canMutate ? (chosen.length ? "" : "Choose an environment.") : reason}
            </span>
          </div>
        </>
      ) : null}
    </Panel>
  );
}

/** Who let the run's deployments through, or stopped them. */
export function ReviewHistory({
  owner,
  repo,
  runId,
}: {
  owner: string;
  repo: string;
  runId: number;
}) {
  const reviews = useApprovals(owner, repo, runId).data;
  if (!reviews?.length) return null;
  return (
    <section aria-label="Deployment reviews" className="flex flex-col gap-2">
      <h2 className="text-ui font-medium">Deployment reviews</h2>
      <ul className="flex flex-col gap-2">
        {reviews.map((r, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: reviews have no id and are only appended.
          <li key={i} className="text-ui wrap-anywhere">
            {r.user ? <ProfileLink login={r.user.login}>{r.user.login}</ProfileLink> : "Someone"}{" "}
            <span className={r.state === "rejected" ? "text-destructive" : undefined}>
              {r.state}
            </span>{" "}
            {r.environments.map((e) => e.name).join(", ")}
            {r.comment ? <p className="text-muted-foreground">{r.comment}</p> : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
