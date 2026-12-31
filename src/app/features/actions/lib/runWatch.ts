// GitHub accepts a re-run or a cancel before the run itself shows it. Until it
// does, the run is polled as a live one.
const WATCH_MS = 60_000;
const watched = new Map<number, number>();

export function watchRun(runId: number, now = Date.now()) {
  watched.set(runId, now + WATCH_MS);
}

export function isWatched(runId: number, now = Date.now()): boolean {
  const until = watched.get(runId);
  if (until === undefined) return false;
  if (now < until) return true;
  watched.delete(runId);
  return false;
}
