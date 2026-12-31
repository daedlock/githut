import { Link } from "@tanstack/react-router";
import { Bell, BellOff, CopyPlus, Eye, GitFork } from "lucide-react";
import { useState } from "react";
import { CloneDropdown } from "@/app/components/repo/CloneDropdown";
import { ForkDialog } from "@/app/components/repo/ForkDialog";
import { StarButton } from "@/app/components/repo/StarButton";
import { Button } from "@/app/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/app/components/ui/dropdown-menu";
import type { Repo } from "@/app/hooks/useRepo";
import { useSetWatchLevel, useWatchLevel, type WatchLevel } from "@/app/hooks/useRepoSubscription";
import { cn } from "@/app/lib/cn";
import { useCanMutate } from "@/app/lib/connectivity";

const compact = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });

/** Star, watch, fork and clone. */
export function RepoActions({
  owner,
  repo,
  data,
  branch,
  className,
}: {
  owner: string;
  repo: string;
  data: Repo | undefined;
  branch: string | undefined;
  className?: string;
}) {
  const [forking, setForking] = useState(false);
  return (
    <div className={cn("flex flex-wrap items-center gap-1.5", className)}>
      <StarButton owner={owner} repo={repo} starCount={data?.stargazers_count} />
      <WatchMenu owner={owner} repo={repo} />
      <Button
        size="sm"
        variant="outline"
        disabled={!data || data.allow_forking === false}
        aria-label="Fork"
        title={
          data?.allow_forking === false
            ? "The owner has turned off forking"
            : "Copy to your own account"
        }
        onClick={() => setForking(true)}
        className="px-2 text-caption"
      >
        <GitFork data-icon="inline-start" />
        {data ? compact.format(data.forks_count) : "–"}
      </Button>
      {data?.is_template && (
        <Button asChild size="sm" variant="outline">
          <Link to="/new" search={{ template: `${owner}/${repo}` }}>
            <CopyPlus data-icon="inline-start" />
            Use template
          </Link>
        </Button>
      )}
      <span className="ml-auto">
        <CloneDropdown owner={owner} repo={repo} branch={branch} />
      </span>
      {data && (
        <ForkDialog
          open={forking}
          onOpenChange={setForking}
          owner={owner}
          repo={repo}
          defaultBranch={data.default_branch}
        />
      )}
    </div>
  );
}

const LEVELS: Array<{ value: WatchLevel; label: string; detail: string }> = [
  {
    value: "participating",
    label: "Participating and mentions",
    detail: "Only threads you take part in or are mentioned in",
  },
  { value: "all", label: "All activity", detail: "Every issue, pull request and release" },
  { value: "ignore", label: "Ignore", detail: "Nothing, not even mentions" },
];

function WatchMenu({ owner, repo }: { owner: string; repo: string }) {
  const { data: level } = useWatchLevel(owner, repo);
  const setLevel = useSetWatchLevel(owner, repo);
  const { canMutate, reason } = useCanMutate();
  const Icon = level === "ignore" ? BellOff : level === "all" ? Eye : Bell;
  const label = LEVELS.find((l) => l.value === level)?.label;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          size="icon-sm"
          variant="outline"
          disabled={!level || !canMutate}
          aria-label={label ? `Notifications, now ${label}` : "Notifications"}
          title={reason ?? (label ? `Notifications: ${label}` : "Notifications")}
          className={cn(level === "all" && "bg-accent")}
        >
          <Icon />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-72">
        <DropdownMenuRadioGroup
          value={level}
          onValueChange={(next) => next !== level && setLevel.mutate(next as WatchLevel)}
        >
          {LEVELS.map(({ value, label, detail }) => (
            <DropdownMenuRadioItem key={value} value={value} className="items-start">
              <span className="flex flex-col">
                <span>{label}</span>
                <span className="text-caption text-muted-foreground">{detail}</span>
              </span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
