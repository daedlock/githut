import { Link } from "@tanstack/react-router";
import { ExternalLink, ScrollText } from "lucide-react";
import type { ReactNode } from "react";
import { Badge } from "@/app/components/ui/badge";
import { Button } from "@/app/components/ui/button";
import { CheckGlyph } from "@/app/features/pulls/components/CheckGlyph";
import { CheckRunPeek } from "@/app/features/pulls/components/CheckRunPeek";
import { TipButton } from "@/app/features/pulls/components/TipButton";
import type { CheckRun, CombinedStatus } from "@/app/features/pulls/hooks";
import { actionsRunFromUrl, checkDuration } from "@/app/features/pulls/lib/checkLinks";
import {
  type CheckBucket,
  checkRunBucket,
  statusBucket,
} from "@/app/features/pulls/lib/checkSummary";
import { formatRelativeTime } from "@/app/lib/time";

type Status = CombinedStatus["statuses"][number];

/** One check in the merge box or the Checks tab. The name opens its log. */
export function CheckRunRow({
  owner,
  repo,
  run,
  required,
  lead,
}: {
  owner: string;
  repo: string;
  run: CheckRun;
  required: boolean;
  lead?: ReactNode;
}) {
  const url = run.html_url ?? run.details_url;
  const target = actionsRunFromUrl(url, owner, repo);
  const bucket = checkRunBucket(run);
  return (
    <Row
      lead={lead}
      bucket={bucket}
      required={required}
      name={
        target ? (
          <Link
            to="/$owner/$repo/actions/runs/$runId"
            params={{ owner, repo, runId: String(target.runId) }}
            search={{ job: target.jobId }}
            className="hover:underline"
          >
            {run.name}
          </Link>
        ) : (
          <ExternalName url={url}>{run.name}</ExternalName>
        )
      }
      detail={run.output?.title}
      time={
        run.conclusion === "action_required"
          ? "Needs action"
          : bucket === "pending"
            ? run.started_at && run.status === "in_progress"
              ? `Started ${formatRelativeTime(run.started_at)}`
              : "Queued"
            : bucket === "skipped"
              ? null
              : checkDuration(run.started_at, run.completed_at)
      }
      end={
        target?.jobId ? (
          <CheckRunPeek
            owner={owner}
            repo={repo}
            runId={target.runId}
            jobId={target.jobId}
            checkName={run.name}
          >
            <Button variant="ghost" size="icon-xs" aria-label={`Preview the log of ${run.name}`}>
              <ScrollText />
            </Button>
          </CheckRunPeek>
        ) : (
          <OpenExternal url={url} name={run.name} />
        )
      }
    />
  );
}

/** A result posted by an outside service through the older statuses API. */
export function StatusRow({
  status,
  required,
  lead,
}: {
  status: Status;
  required: boolean;
  lead?: ReactNode;
}) {
  return (
    <Row
      lead={lead}
      bucket={statusBucket(status.state)}
      required={required}
      name={<ExternalName url={status.target_url}>{status.context}</ExternalName>}
      detail={status.description}
      time={formatRelativeTime(status.updated_at)}
      end={<OpenExternal url={status.target_url} name={status.context} />}
    />
  );
}

/** A required check nothing has reported yet. */
export function MissingCheckRow({ name, lead }: { name: string; lead?: ReactNode }) {
  return <Row lead={lead} bucket="pending" required name={name} time="Not reported yet" />;
}

function Row({
  lead,
  bucket,
  required,
  name,
  detail,
  time,
  end,
}: {
  lead?: ReactNode;
  bucket: CheckBucket;
  required: boolean;
  name: ReactNode;
  detail?: string | null;
  time?: string | null;
  end?: ReactNode;
}) {
  return (
    <div className="flex min-h-9 items-center gap-2.5 px-4 py-1.5 transition-colors hover:bg-muted">
      {lead}
      <CheckGlyph bucket={bucket} className="size-3.5" />
      <div className="flex min-w-0 flex-1 items-baseline gap-2">
        <span className="min-w-0 truncate text-ui text-foreground">{name}</span>
        {detail && (
          <span className="min-w-0 flex-1 truncate text-caption text-muted-foreground @max-sm/pane:hidden">
            {detail}
          </span>
        )}
      </div>
      {required && <Badge variant="outline">Required</Badge>}
      {time && (
        <span className="shrink-0 text-caption text-muted-foreground tabular-nums">{time}</span>
      )}
      <span className="flex w-6 shrink-0 justify-end">{end}</span>
    </div>
  );
}

function ExternalName({ url, children }: { url: string | null | undefined; children: ReactNode }) {
  if (!url) return children;
  return (
    <a href={url} target="_blank" rel="noopener noreferrer" className="hover:underline">
      {children}
    </a>
  );
}

function OpenExternal({ url, name }: { url: string | null | undefined; name: string }) {
  if (!url) return null;
  return (
    <TipButton
      icon={ExternalLink}
      label={`Open ${name} in a new tab`}
      onClick={() => window.open(url, "_blank", "noopener,noreferrer")}
    />
  );
}
