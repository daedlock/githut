import { ExternalLink, LogOut } from "lucide-react";
import { Avatar } from "@/app/components/ui/avatar";
import { Button } from "@/app/components/ui/button";
import { useMe } from "@/app/hooks/useMe";
import { logout, manageGitHubAccess } from "@/app/lib/auth";

/** What the sign-in asks GitHub for (`OAUTH_SCOPES` in the worker), in plain words. */
const ACCESS = [
  ["repo", "Read and write repositories, issues and pull requests, private ones included"],
  ["project", "Read and write projects"],
  ["read:org", "See your organizations and teams"],
  ["read:user", "Read your profile"],
] as const;

export function AccountSettings() {
  const { data: me, isError } = useMe();
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        {me && <Avatar login={me.login} avatarUrl={me.avatar_url} size="lg" />}
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-body font-medium text-foreground">
            {me ? (me.name ?? me.login) : isError ? "Couldn't load your account" : "Loading…"}
          </span>
          {me && (
            <span className="truncate font-mono text-ui text-muted-foreground">@{me.login}</span>
          )}
        </div>
        <Button variant="outline" size="sm" onClick={logout}>
          <LogOut data-icon="inline-start" />
          Sign out
        </Button>
      </div>
      <div className="flex flex-col gap-2">
        <h3 className="text-ui font-medium text-foreground">What GitHut can do on GitHub</h3>
        <ul className="flex flex-col gap-1.5 text-ui text-muted-foreground">
          {ACCESS.map(([scope, meaning]) => (
            <li key={scope} className="flex flex-wrap gap-x-2">
              <span className="w-20 shrink-0 font-mono text-foreground">{scope}</span>
              <span className="min-w-0 flex-1">{meaning}</span>
            </li>
          ))}
        </ul>
      </div>
      <div className="flex flex-col items-start gap-2">
        <p className="text-ui text-muted-foreground">
          Signing out forgets the session in this browser. To give GitHut access to an organization,
          or to revoke its access altogether, go to GitHub.
        </p>
        <Button variant="outline" size="sm" onClick={manageGitHubAccess}>
          Manage access on GitHub
          <ExternalLink data-icon="inline-end" />
        </Button>
      </div>
    </div>
  );
}
