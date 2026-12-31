import { Gauge } from "lucide-react";
import { Badge } from "@/app/components/ui/badge";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/app/components/ui/tooltip";
import { noticeUntil, useRateLimitStore } from "@/app/stores/rateLimit";

/** Shown while GitHub's hourly limit is low or used up, with the time it resets. */
export function RateLimitNotice() {
  const until = useRateLimitStore((state) => noticeUntil(state.buckets));
  // The search bucket refills every minute; pages that search say so themselves.
  const reached = useRateLimitStore(({ buckets }) =>
    [buckets.core, buckets.graphql].some((bucket) => (bucket?.pausedUntil ?? 0) > Date.now()),
  );
  if (!until) return null;
  const reset = new Date(until).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  const label = reached ? `Rate limit reached until ${reset}` : `Updates slowed until ${reset}`;
  const detail = reached
    ? `GitHub allows a set number of requests an hour and they are used up. Pages you have open stay readable. New ones load again at ${reset}.`
    : `Most of this hour's GitHub requests are used. Automatic updates run less often until ${reset}.`;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Badge
          variant="secondary"
          role="status"
          tabIndex={0}
          aria-label={`${label}. ${detail}`}
          className="text-caption font-normal"
        >
          <Gauge aria-hidden data-icon="inline-start" className="text-(--color-warning)" />
          {label}
        </Badge>
      </TooltipTrigger>
      <TooltipContent className="max-w-64">{detail}</TooltipContent>
    </Tooltip>
  );
}
