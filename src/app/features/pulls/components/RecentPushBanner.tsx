import { Link } from "@tanstack/react-router";
import { GitBranch, X } from "lucide-react";
import { useState } from "react";
import { Button } from "@/app/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/app/components/ui/tooltip";
import { dismissedPush, dismissPush, useRecentPush } from "@/app/features/pulls/recentPush";
import { formatRelativeTime } from "@/app/lib/time";

/** Offers a pull request for the branch you just pushed. */
export function RecentPushBanner({
  owner,
  repo,
  defaultBranch,
}: {
  owner: string;
  repo: string;
  defaultBranch: string | undefined;
}) {
  const { data: push } = useRecentPush(owner, repo, defaultBranch);
  const [dismissed, setDismissed] = useState(() => dismissedPush(owner, repo));
  if (!push || !defaultBranch || push.sha === dismissed) return null;

  return (
    <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-border px-3 py-2">
      <GitBranch className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      <p className="min-w-0 flex-1 basis-48 text-ui text-muted-foreground">
        You pushed{" "}
        <span className="font-mono text-code text-foreground [overflow-wrap:anywhere]">
          {push.branch}
        </span>{" "}
        {formatRelativeTime(push.at)}
      </p>
      <div className="flex items-center gap-1">
        <Button asChild size="sm" variant="outline">
          <Link
            to="/$owner/$repo/compare/$"
            params={{ owner, repo, _splat: `${defaultBranch}...${push.branch}` }}
          >
            Create pull request
          </Link>
        </Button>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label="Dismiss"
              onClick={() => {
                dismissPush(owner, repo, push.sha);
                setDismissed(push.sha);
              }}
            >
              <X />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Dismiss</TooltipContent>
        </Tooltip>
      </div>
    </div>
  );
}
