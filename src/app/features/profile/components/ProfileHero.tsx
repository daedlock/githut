import { Building2, CalendarDays, Check, ExternalLink, Globe, Mail, MapPin } from "lucide-react";
import type { ReactNode } from "react";
import { Avatar } from "@/app/components/ui/avatar";
import { Button } from "@/app/components/ui/button";
import { Skeleton, SkeletonGroup } from "@/app/components/ui/skeleton";
import type { GitHubProfile, ProfileExtras } from "../schemas";

export type ProfileHeroProps = {
  profile: GitHubProfile | undefined;
  isLoading: boolean;
  /** Undefined until loaded, or when GitHub wouldn't say. */
  extras: ProfileExtras | undefined;
};

/**
 * Identity block: avatar + name + bio + a single inline meta line.
 * Stats live in the bento grid below — keeping the hero tight gives the
 * activity matrix the room it deserves to be the visual centerpiece.
 */
export function ProfileHero({ profile, isLoading, extras }: ProfileHeroProps) {
  if (isLoading || !profile) return <HeroSkeleton />;

  const isOrg = profile.type === "Organization";

  return (
    <header className="flex flex-col gap-4 @3xl/pane:flex-row @3xl/pane:items-start @3xl/pane:gap-5">
      <Avatar
        login={profile.login}
        avatarUrl={profile.avatar_url}
        size="xl"
        className="size-20 shrink-0 rounded-2xl @3xl/pane:size-24"
      />

      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <span className="w-fit rounded-full bg-muted px-2 py-0.5 text-caption text-muted-foreground">
          {isOrg ? "Organization" : "User"}
        </span>

        {profile.name ? (
          <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
            <h1 className="text-heading font-[475] tracking-tight text-foreground text-pretty">
              {profile.name}
            </h1>
            <span className="font-mono text-body text-muted-foreground">@{profile.login}</span>
          </div>
        ) : (
          <h1 className="text-heading font-[475] tracking-tight text-foreground text-pretty">
            @{profile.login}
          </h1>
        )}

        {profile.bio && (
          <p className="mt-0.5 max-w-prose text-body leading-relaxed text-foreground text-pretty">
            {profile.bio}
          </p>
        )}

        <ProfileMetaLine profile={profile} />
      </div>

      {extras && !extras.isViewer && (
        <Follow profile={profile} following={!!extras.viewerIsFollowing} />
      )}
    </header>
  );
}

/** GitHut's sign-in doesn't ask for permission to follow, so this opens the page that can. */
function Follow({ profile, following }: { profile: GitHubProfile; following: boolean }) {
  return (
    <Button variant="outline" size="sm" className="self-start" asChild>
      <a
        href={profile.html_url}
        target="_blank"
        rel="noopener noreferrer"
        title={following ? "Unfollow on GitHub" : undefined}
      >
        {following && <Check data-icon="inline-start" />}
        {following ? "Following" : "Follow on GitHub"}
        <ExternalLink data-icon="inline-end" />
      </a>
    </Button>
  );
}

function ProfileMetaLine({ profile }: { profile: GitHubProfile }) {
  const items: { key: string; icon: ReactNode; label: string; href?: string }[] = [
    {
      key: "joined",
      icon: <CalendarDays className="size-3.5" />,
      label: `Joined ${formatJoin(profile.created_at)}`,
    },
  ];
  if (profile.location) {
    items.push({ key: "location", icon: <MapPin className="size-3.5" />, label: profile.location });
  }
  if (profile.company) {
    items.push({
      key: "company",
      icon: <Building2 className="size-3.5" />,
      label: profile.company.replace(/^@/, ""),
    });
  }
  if (profile.blog) {
    const url = profile.blog.startsWith("http") ? profile.blog : `https://${profile.blog}`;
    items.push({
      key: "blog",
      icon: <Globe className="size-3.5" />,
      label: profile.blog.replace(/^https?:\/\//, ""),
      href: url,
    });
  }
  if (profile.twitter_username) {
    items.push({
      key: "twitter",
      icon: <span className="font-mono text-caption font-medium leading-none">𝕏</span>,
      label: `@${profile.twitter_username}`,
      href: `https://x.com/${profile.twitter_username}`,
    });
  }
  if (profile.email) {
    items.push({
      key: "email",
      icon: <Mail className="size-3.5" />,
      label: profile.email,
      href: `mailto:${profile.email}`,
    });
  }
  items.push({
    key: "github",
    icon: <ExternalLink className="size-3.5" />,
    label: "GitHub",
    href: profile.html_url,
  });

  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-x-3.5 gap-y-1.5 text-ui text-muted-foreground">
      {items.map((it) => (
        <span key={it.key} className="inline-flex min-w-0 items-center gap-1.5">
          <span className="text-(--color-fg-faint)" aria-hidden="true">
            {it.icon}
          </span>
          {it.href ? (
            <a
              href={it.href}
              target="_blank"
              rel="noopener noreferrer"
              className="min-w-0 truncate transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-(--color-focus)"
            >
              {it.label}
            </a>
          ) : (
            <span className="min-w-0 truncate">{it.label}</span>
          )}
        </span>
      ))}
    </div>
  );
}

function HeroSkeleton() {
  return (
    <SkeletonGroup
      label="Loading profile"
      className="flex flex-col gap-4 @3xl/pane:flex-row @3xl/pane:items-start @3xl/pane:gap-5"
    >
      <Skeleton className="size-20 shrink-0 rounded-2xl @3xl/pane:size-24" />
      <div className="flex min-w-0 flex-col gap-2">
        <Skeleton className="h-3 w-16" />
        <Skeleton className="h-7 w-56" />
        <Skeleton className="h-4 w-80" />
        <div className="mt-1 flex flex-wrap gap-3">
          <Skeleton className="h-3.5 w-24" />
          <Skeleton className="h-3.5 w-32" />
          <Skeleton className="h-3.5 w-28" />
        </div>
      </div>
    </SkeletonGroup>
  );
}

function formatJoin(iso: string): string {
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    year: "numeric",
  }).format(new Date(iso));
}
