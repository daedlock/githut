import { useMemo } from "react";
import { Card } from "@/app/components/ui/card";
import { Skeleton, SkeletonGroup } from "@/app/components/ui/skeleton";
import type { Listed, ProfileRepo } from "../hooks";
import type { GitHubProfile } from "../schemas";
import type { SectionQuery } from "./SectionError";

/** Four numbers and, where there is one, the fact behind each. */
export function ProfileBento({
  profile,
  repos,
  own,
  members,
}: {
  profile: GitHubProfile | undefined;
  repos: SectionQuery<Listed<ProfileRepo>>;
  /** Your own page also counts the private repositories only you can see. */
  own: boolean;
  /** Organizations only; undefined while loading or when GitHub wouldn't say. */
  members?: number;
}) {
  const derived = useMemo(() => {
    const items = repos.data?.items;
    if (!items) return null;
    const languages = new Map<string, number>();
    let stars = 0;
    let top: ProfileRepo | null = null;
    for (const repo of items) {
      stars += repo.stars;
      if (repo.language) languages.set(repo.language, (languages.get(repo.language) ?? 0) + 1);
      if (!top || repo.stars > top.stars) top = repo;
    }
    const language = [...languages].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
    return {
      stars,
      top,
      language,
      privates: items.filter((r) => r.visibility === "private").length,
    };
  }, [repos.data]);

  if (!profile || (!derived && !repos.error)) return <BentoSkeleton />;

  const isOrg = profile.type === "Organization";
  const loaded = repos.data?.items.length ?? 0;
  const more = !!repos.data?.more;

  return (
    <section
      aria-label="Statistics"
      className="grid grid-cols-2 gap-2 @3xl/pane:grid-cols-4 @3xl/pane:gap-3"
    >
      <Tile
        label="Repositories"
        value={own && derived && !more ? loaded : profile.public_repos}
        note={
          own && derived?.privates
            ? `${derived.privates} private`
            : derived?.language && `mostly ${derived.language}`
        }
      />
      <Tile
        label="Stars"
        value={derived?.stars}
        note={
          !derived
            ? "Couldn't load"
            : more
              ? `on the latest ${loaded}`
              : derived.top && derived.top.stars > 0 && `most on ${derived.top.name}`
        }
      />
      <Tile label="Followers" value={profile.followers} />
      {isOrg ? (
        <Tile label="Members" value={members} />
      ) : (
        <Tile label="Following" value={profile.following} />
      )}
    </section>
  );
}

function Tile({
  label,
  value,
  note,
}: {
  label: string;
  value: number | undefined;
  note?: string | false | null;
}) {
  return (
    <Card variant="muted" className="flex min-w-0 flex-col gap-2 px-4 py-3.5">
      <span className="text-caption font-[475] text-muted-foreground">{label}</span>
      <span className="font-mono text-heading font-[475] leading-none tabular-nums text-foreground">
        {value === undefined ? "–" : formatNum(value)}
      </span>
      {note && (
        <span className="truncate text-caption text-muted-foreground" title={note}>
          {note}
        </span>
      )}
    </Card>
  );
}

function BentoSkeleton() {
  return (
    <SkeletonGroup
      label="Loading profile statistics"
      className="grid grid-cols-2 gap-2 @3xl/pane:grid-cols-4 @3xl/pane:gap-3"
    >
      {[0, 1, 2, 3].map((i) => (
        <Card key={i} variant="muted" className="flex flex-col gap-2 px-4 py-3.5">
          <Skeleton className="h-3 w-24" />
          <Skeleton className="h-6 w-12" />
          <Skeleton className="h-3 w-20" />
        </Card>
      ))}
    </SkeletonGroup>
  );
}

function formatNum(n: number): string {
  return new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 }).format(
    n,
  );
}
