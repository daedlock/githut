import { Link } from "@tanstack/react-router";
import { UserX } from "lucide-react";
import { EmptyState, ErrorState } from "@/app/components/PageState";
import { Button } from "@/app/components/ui/button";
import { Container } from "@/app/components/ui/Container";
import { errorStatus } from "@/app/lib/github/errors";
import { ProfileActivity } from "./components/ProfileActivity";
import { ProfileBento } from "./components/ProfileBento";
import { ProfileHero } from "./components/ProfileHero";
import { ProfileLanguages } from "./components/ProfileLanguages";
import { ProfileLatestActivity } from "./components/ProfileLatestActivity";
import { ProfilePinned } from "./components/ProfilePinned";
import { ProfileReadme } from "./components/ProfileReadme";
import { ProfileRepos } from "./components/ProfileRepos";
import { ProfileMembers, ProfileOrgs, ProfileTeams } from "./components/ProfileRoster";
import {
  useIsOwnProfile,
  useOrgMembers,
  useProfile,
  useProfileExtras,
  useProfileReadme,
  useProfileRepos,
  useUserEvents,
  useUserOrgs,
} from "./hooks";

/**
 * A user's or an organization's page. Every section loads on its own: one that
 * fails says so and offers a retry, and never reads as "none".
 */
export function ProfileView({ login }: { login: string }) {
  const profile = useProfile(login);
  const isOrg = profile.data ? profile.data.type === "Organization" : undefined;
  const own = !!useIsOwnProfile(login);

  const repos = useProfileRepos(login, isOrg);
  const readme = useProfileReadme(login, isOrg);
  const events = useUserEvents(login, isOrg);
  const extras = useProfileExtras(login);
  const orgs = useUserOrgs(profile.data && !isOrg ? login : "");
  const members = useOrgMembers(profile.data && isOrg ? login : "");

  if (profile.isError && !profile.data) {
    return (
      <Container className="py-12">
        {errorStatus(profile.error) === 404 ? (
          <EmptyState
            icon={UserX}
            title={`No one called ${login}`}
            description="GitHub has no user or organization with this name."
            action={
              <Button size="sm" variant="secondary" asChild>
                <Link to="/search" search={{ q: login, type: "users" }}>
                  Search people for "{login}"
                </Link>
              </Button>
            }
          />
        ) : (
          <ErrorState
            title={`Couldn't load ${login}`}
            error={profile.error}
            onRetry={() => void profile.refetch()}
          />
        )}
      </Container>
    );
  }

  const seenMembers = members.data?.items.length;
  const memberCount =
    extras.data?.membersWithRole?.totalCount ??
    (seenMembers && !members.data?.more ? seenMembers : undefined);

  return (
    <Container className="py-8 @3xl/pane:py-10">
      <div className="flex flex-col gap-10">
        <ProfileHero profile={profile.data} isLoading={profile.isPending} extras={extras.data} />
        <ProfileActivity events={events} />
        <ProfileBento profile={profile.data} repos={repos} own={own} members={memberCount} />
        <ProfilePinned
          pinned={extras.data?.pinned}
          repos={repos.data?.items}
          isLoading={extras.isPending || (repos.isPending && !extras.data?.pinned.length)}
        />
        <div className="grid grid-cols-1 gap-3 @3xl/pane:grid-cols-2">
          <ProfileLanguages repos={repos} />
          <ProfileLatestActivity events={events} />
        </div>
        <ProfileReadme login={login} isOrg={!!isOrg} readme={readme} />
        <ProfileRepos key={login} login={login} isOrg={!!isOrg} repos={repos} />
        {isOrg && <ProfileTeams teams={extras.data?.teams} />}
        {isOrg ? (
          <ProfileMembers login={login} members={members} total={memberCount} />
        ) : (
          <ProfileOrgs orgs={orgs} />
        )}
      </div>
    </Container>
  );
}
