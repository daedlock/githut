import { BookOpen, ChevronDown } from "lucide-react";
import { useState } from "react";
import { GithubMarkdown } from "@/app/components/GithubMarkdown";
import { Button } from "@/app/components/ui/button";
import { Card } from "@/app/components/ui/card";
import { Skeleton } from "@/app/components/ui/skeleton";
import { cn } from "@/app/lib/cn";
import { ProfileSectionHeader } from "./ProfileSectionHeader";
import { SectionError, type SectionQuery } from "./SectionError";

const COLLAPSED_HEIGHT = 420; // px

export type ProfileReadmeProps = {
  readme: SectionQuery<string | null>;
  /** Owner login — used to resolve relative asset URLs in the README. */
  login: string;
  /** When the profile is an org, the README lives in `<login>/.github`. */
  isOrg: boolean;
};

/**
 * Profile README block — the user's portfolio. The markdown gets one raised
 * surface because it is a contained document region, not a row list.
 *
 * - Users: read from `<login>/<login>` repo's README.
 * - Orgs:  read from `<login>/.github/profile/README.md`.
 */
export function ProfileReadme({ readme, login, isOrg }: ProfileReadmeProps) {
  const markdown = readme.data;
  const [expanded, setExpanded] = useState(false);

  if (markdown === undefined && readme.error) {
    return <SectionError what="the readme" error={readme.error} onRetry={readme.refetch} />;
  }
  if (readme.isPending) {
    return (
      <Card variant="muted" className="flex flex-col gap-4 px-4 py-4 @3xl/pane:px-5 @3xl/pane:py-5">
        <SectionEyebrow />
        <div className="flex flex-col gap-3">
          <Skeleton className="h-4 w-3/4" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-5/6" />
          <Skeleton className="h-4 w-2/3" />
          <Skeleton className="h-4 w-1/2" />
        </div>
      </Card>
    );
  }

  if (!markdown) return null;

  // Heuristic: only collapse long READMEs. Markdown is hard to measure without
  // a layout pass, but character count is a decent proxy for "this will run
  // past 420px". Tuned conservatively so short bios always show in full.
  const isLong = markdown.length > 600;

  return (
    <Card variant="muted" className="flex flex-col gap-4 px-4 py-4 @3xl/pane:px-5 @3xl/pane:py-5">
      <SectionEyebrow />

      <div className="relative">
        <div
          className={cn(
            "readme-prose max-w-none transition-[max-height] duration-200",
            isLong && !expanded && "overflow-hidden",
          )}
          style={{
            maxHeight: isLong && !expanded ? `${COLLAPSED_HEIGHT}px` : undefined,
          }}
        >
          <GithubMarkdown
            assetContext={{
              owner: login,
              repo: isOrg ? ".github" : login,
              ref: "HEAD",
              basePath: isOrg ? "profile/" : "",
            }}
          >
            {markdown}
          </GithubMarkdown>
        </div>

        {isLong && !expanded && (
          <div
            aria-hidden
            className="pointer-events-none absolute inset-x-0 bottom-0 h-32 bg-gradient-to-t from-muted via-muted/85 to-transparent"
          />
        )}
      </div>

      {isLong && (
        <Button
          variant="secondary"
          size="sm"
          className="self-center"
          aria-expanded={expanded}
          onClick={() => setExpanded((v) => !v)}
        >
          {expanded ? "Show less" : "Show the whole readme"}
          <ChevronDown data-icon="inline-end" className={cn(expanded && "rotate-180")} />
        </Button>
      )}
    </Card>
  );
}

function SectionEyebrow() {
  return <ProfileSectionHeader title="Readme" icon={<BookOpen className="size-3.5" />} />;
}
