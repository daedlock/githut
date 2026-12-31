/** The Actions run (and job) a check's URL points at, when it's in this repository. */
export function actionsRunFromUrl(
  url: string | null | undefined,
  owner: string,
  repo: string,
): { runId: number; jobId?: number } | null {
  const match = url?.match(
    /^https:\/\/github\.com\/([^/]+)\/([^/]+)\/actions\/runs\/(\d+)(?:\/job\/(\d+))?/,
  );
  if (!match) return null;
  const [, urlOwner, urlRepo, run, job] = match;
  if (`${urlOwner}/${urlRepo}`.toLowerCase() !== `${owner}/${repo}`.toLowerCase()) return null;
  return { runId: Number(run), ...(job && { jobId: Number(job) }) };
}

/** "42s", "3m 5s", "1h 12m". Null when the check never ran. */
export function checkDuration(
  start: string | null | undefined,
  end: string | null | undefined,
): string | null {
  const ms = Date.parse(end ?? "") - Date.parse(start ?? "");
  if (!Number.isFinite(ms) || ms < 0) return null;
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return seconds % 60 ? `${minutes}m ${seconds % 60}s` : `${minutes}m`;
  return minutes % 60 ? `${Math.floor(minutes / 60)}h ${minutes % 60}m` : `${minutes / 60}h`;
}
