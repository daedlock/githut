import {
  type Release,
  type ReleaseInput,
  type ReleaseSnapshot,
  releaseSnapshot,
} from "@/app/hooks/useRepoReleases";

/** What the form holds. */
export type ReleaseFields = {
  tag: string;
  /** Where to make a new tag; the default branch unless chosen. */
  target?: string;
  name: string;
  body: string;
  prerelease: boolean;
  latest: boolean;
};

/** The form as it was before anything was typed, and the release it came from. */
export type ReleaseOrigin = { fields: ReleaseFields; release?: ReleaseSnapshot };

/** Kept on this device until it is saved, with its origin so a later save can tell what moved. */
export type ReleaseDraft = ReleaseFields & { origin?: ReleaseOrigin };

export function originOf(
  release: Release | undefined,
  { tag = "", isLatest = false }: { tag?: string; isLatest?: boolean } = {},
): ReleaseOrigin {
  if (!release) return { fields: { tag, name: "", body: "", prerelease: false, latest: true } };
  return {
    release: releaseSnapshot(release),
    fields: {
      tag: release.tag_name,
      target: release.draft ? release.target_commitish : undefined,
      name: release.name ?? "",
      body: release.body ?? "",
      prerelease: release.prerelease,
      latest: release.draft || isLatest,
    },
  };
}

function sameFields(a: ReleaseFields, b: ReleaseFields): boolean {
  return (["tag", "target", "name", "body", "prerelease", "latest"] as const).every(
    (key) => a[key] === b[key],
  );
}

/** The fields to show and what they are measured against. `edited` is false for a draft that changes nothing. */
export function readReleaseDraft(
  stored: string,
  saved: ReleaseOrigin,
): { fields: ReleaseFields; origin: ReleaseOrigin; edited: boolean } {
  const untouched = { fields: saved.fields, origin: saved, edited: false };
  if (!stored) return untouched;
  try {
    const { origin = saved, ...fields } = JSON.parse(stored) as ReleaseDraft;
    if (typeof fields.tag !== "string" || typeof fields.body !== "string") return untouched;
    return sameFields(fields, origin.fields) ? untouched : { fields, origin, edited: true };
  } catch {
    return untouched;
  }
}

/** What to send. `tagExists` is undefined while that isn't known. */
export function releaseInput(
  fields: ReleaseFields,
  origin: ReleaseOrigin,
  { asDraft, tagExists, target }: { asDraft: boolean; tagExists?: boolean; target?: string },
): ReleaseInput {
  const tag = fields.tag.trim();
  const published = !!origin.release && !origin.release.draft;
  const latest = fields.latest && !fields.prerelease && !asDraft ? "true" : "false";
  return {
    tag_name: tag,
    ...(tagExists || (published && tag === origin.release?.tag)
      ? {}
      : { target_commitish: target }),
    name: fields.name.trim(),
    body: fields.body,
    draft: asDraft,
    prerelease: fields.prerelease,
    // A published release keeps its place, whatever happened to it meanwhile,
    // unless this box was the thing changed.
    ...(published && fields.latest === origin.fields.latest ? {} : { make_latest: latest }),
  };
}
