import { Link } from "@tanstack/react-router";
import { Building2, ExternalLink, Users, UsersRound } from "lucide-react";
import { useState } from "react";
import { Avatar } from "@/app/components/ui/avatar";
import { Button } from "@/app/components/ui/button";
import { EntityHoverLink } from "@/app/components/ui/EntityHoverCard";
import { Skeleton, SkeletonGroup } from "@/app/components/ui/skeleton";
import type { Listed } from "../hooks";
import type { OrgMember, ProfileExtras, UserOrg } from "../schemas";
import { ProfileSectionHeader } from "./ProfileSectionHeader";
import { SectionError, type SectionQuery } from "./SectionError";

const PREVIEW = 48;
const TEAM_PREVIEW = 12;
const FACE =
  "block rounded-full p-1 outline-none transition-colors hover:bg-muted focus-visible:bg-muted focus-visible:ring-2 focus-visible:ring-ring";

/** The organizations someone is in publicly. Nothing at all when there are none. */
export function ProfileOrgs({ orgs }: { orgs: SectionQuery<UserOrg[]> }) {
  if (orgs.data?.length === 0) return null;
  return (
    <section aria-label="Organizations" className="flex flex-col gap-3">
      <ProfileSectionHeader
        icon={<Building2 className="size-3.5" />}
        title="Organizations"
        count={orgs.data?.length}
      />
      {orgs.data ? (
        <ul className="flex flex-wrap items-center gap-1.5">
          {orgs.data.map((org) => (
            <li key={org.id}>
              <Link
                to="/$username"
                params={{ username: org.login }}
                aria-label={org.login}
                title={org.description ? `${org.login}: ${org.description}` : org.login}
                className={FACE}
              >
                <Avatar login={org.login} avatarUrl={org.avatar_url} size="lg" className="size-8" />
              </Link>
            </li>
          ))}
        </ul>
      ) : orgs.error ? (
        <SectionError what="organizations" error={orgs.error} onRetry={orgs.refetch} />
      ) : (
        <FacesSkeleton label="Loading organizations" />
      )}
    </section>
  );
}

/** The members you can see; `total` is GitHub's own count, which can be higher. */
export function ProfileMembers({
  login,
  members,
  total,
}: {
  login: string;
  members: SectionQuery<Listed<OrgMember>>;
  total: number | undefined;
}) {
  const [shown, setShown] = useState(PREVIEW);
  const all = members.data?.items;
  if (all?.length === 0) return null;
  const count = Math.max(total ?? 0, all?.length ?? 0);

  return (
    <section aria-label="Members" className="flex flex-col gap-3">
      <ProfileSectionHeader
        icon={<Users className="size-3.5" />}
        title="Members"
        count={all ? count : undefined}
      />
      {all ? (
        <>
          <ul className="flex flex-wrap gap-1.5">
            {all.slice(0, shown).map((member) => (
              <li key={member.id}>
                <EntityHoverLink
                  entity={{ kind: "mention", login: member.login }}
                  href={`https://github.com/${member.login}`}
                  aria-label={member.login}
                  title={member.login}
                  className={FACE}
                >
                  <Avatar login={member.login} avatarUrl={member.avatar_url} size="md" />
                </EntityHoverLink>
              </li>
            ))}
          </ul>
          {all.length > shown ? (
            <Button
              size="sm"
              variant="secondary"
              className="self-start"
              onClick={() => setShown((value) => value + PREVIEW * 2)}
            >
              Show {Math.min(PREVIEW * 2, all.length - shown)} more
            </Button>
          ) : (
            count > all.length && (
              <Button size="sm" variant="secondary" className="self-start" asChild>
                <a
                  href={`https://github.com/orgs/${login}/people`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  See everyone on GitHub
                  <ExternalLink data-icon="inline-end" />
                </a>
              </Button>
            )
          )}
        </>
      ) : members.error ? (
        <SectionError what="members" error={members.error} onRetry={members.refetch} />
      ) : (
        <FacesSkeleton label="Loading members" />
      )}
    </section>
  );
}

/** Teams are only visible to the organization's members; for anyone else there is no section. */
export function ProfileTeams({ teams }: { teams: ProfileExtras["teams"] }) {
  const [all, setAll] = useState(false);
  if (!teams?.nodes.length) return null;
  const visible = all ? teams.nodes : teams.nodes.slice(0, TEAM_PREVIEW);
  return (
    <section aria-label="Teams" className="flex flex-col gap-3">
      <ProfileSectionHeader
        icon={<UsersRound className="size-3.5" />}
        title="Teams"
        count={teams.totalCount}
      />
      <ul className="grid grid-cols-1 gap-x-3 @3xl/pane:grid-cols-2">
        {visible.map((team) => (
          <li key={team.id} className="min-w-0">
            <a
              href={team.url}
              target="_blank"
              rel="noopener noreferrer"
              title={`${team.name} on GitHub`}
              className="flex min-w-0 items-center gap-2 rounded-lg px-4 py-2 text-ui outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className="shrink-0 font-[475] text-foreground">{team.name}</span>
              <span className="min-w-0 flex-1 truncate text-muted-foreground">
                {team.description}
              </span>
              <span className="shrink-0 text-caption tabular-nums text-muted-foreground">
                {team.members.totalCount} {team.members.totalCount === 1 ? "member" : "members"}
              </span>
              <ExternalLink className="size-3 shrink-0 text-muted-foreground" aria-hidden />
            </a>
          </li>
        ))}
      </ul>
      {!all && teams.nodes.length > TEAM_PREVIEW && (
        <Button size="sm" variant="secondary" className="self-start" onClick={() => setAll(true)}>
          Show {teams.nodes.length - TEAM_PREVIEW} more
        </Button>
      )}
    </section>
  );
}

function FacesSkeleton({ label }: { label: string }) {
  return (
    <SkeletonGroup label={label} className="flex flex-wrap gap-1.5">
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <div key={i} className="p-1">
          <Skeleton className="size-7 rounded-full" />
        </div>
      ))}
    </SkeletonGroup>
  );
}
