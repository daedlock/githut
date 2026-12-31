import { formatDuration } from "@/app/components/ui/Timeline";
import { durationMs, toUiStatus } from "../lib/statusMap";
import { useNow } from "../lib/useNow";
import type { Job, Step } from "../schemas";

/** The only part of a row that ticks, so the row itself doesn't re-render. */
export function Duration({
  start,
  end,
  live,
}: {
  start: string | null | undefined;
  end: string | null | undefined;
  live: boolean;
}) {
  const now = useNow();
  const ms = durationMs(start, end, live, now);
  return <span className="tabular-nums">{ms === null ? "—" : formatDuration(ms)}</span>;
}

export function JobDuration({ job }: { job: Job | Step }) {
  // A skipped job reports equal times, which says nothing.
  const skipped = toUiStatus(job.status, job.conclusion).kind === "skipped";
  return (
    <Duration
      start={skipped ? null : job.started_at}
      end={job.completed_at}
      live={job.status === "in_progress"}
    />
  );
}
