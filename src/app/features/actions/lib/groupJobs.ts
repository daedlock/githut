import type { Job } from "../schemas";

export type JobGroup = {
  /** The calling job or the matrix the jobs share. Null for jobs on their own. */
  name: string | null;
  jobs: { job: Job; label: string }[];
};

/** "Release / Build" → ["Release", "Build"], "test (linux)" → ["test", "linux"]. */
function parts(name: string): [string, string] | null {
  const slash = name.indexOf(" / ");
  if (slash > 0) return [name.slice(0, slash), name.slice(slash + 3)];
  const paren = name.indexOf(" (");
  if (paren > 0 && name.endsWith(")")) return [name.slice(0, paren), name.slice(paren + 2, -1)];
  return null;
}

/**
 * Jobs of one matrix or one called workflow under a shared heading, in the
 * order the first of each came. A heading for a single job would only add noise.
 */
export function groupJobs(jobs: Job[]): JobGroup[] {
  const counts = new Map<string, number>();
  for (const job of jobs) {
    const key = parts(job.name)?.[0];
    if (key) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const groups: JobGroup[] = [];
  const named = new Map<string, JobGroup>();
  for (const job of jobs) {
    const split = parts(job.name);
    if (split && (counts.get(split[0]) ?? 0) > 1) {
      let group = named.get(split[0]);
      if (!group) {
        group = { name: split[0], jobs: [] };
        named.set(split[0], group);
        groups.push(group);
      }
      group.jobs.push({ job, label: split[1] });
      continue;
    }
    const last = groups.at(-1);
    if (last?.name === null) last.jobs.push({ job, label: job.name });
    else groups.push({ name: null, jobs: [{ job, label: job.name }] });
  }
  return groups;
}
