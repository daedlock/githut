import { GitMerge, GitPullRequest, GitPullRequestClosed, GitPullRequestDraft } from "lucide-react";
import { EntityHoverLink } from "@/app/components/ui/EntityHoverCard";
import { IssueStateIcon } from "@/app/features/issues/components/IssueStateIcon";
import { type RelatedItem, relatedLabel, splitRepository } from "@/app/features/issues/relations";
import { cn } from "@/app/lib/cn";

export function RelatedItemIcon({ item, className }: { item: RelatedItem; className?: string }) {
  if (item.kind === "issue")
    return (
      <IssueStateIcon
        state={item.state === "OPEN" ? "open" : "closed"}
        reason={item.stateReason}
        className={cn("shrink-0", className)}
      />
    );
  const [Icon, tone, label] =
    item.state === "MERGED"
      ? [GitMerge, "text-(--color-pr-merged)", "Merged"]
      : item.state === "CLOSED"
        ? [GitPullRequestClosed, "text-(--color-danger)", "Closed"]
        : item.isDraft
          ? [GitPullRequestDraft, "text-(--color-fg-faint)", "Draft"]
          : [GitPullRequest, "text-(--color-success)", "Open"];
  return <Icon aria-label={label} className={cn("size-4 shrink-0", tone, className)} />;
}

/** The title of another issue or pull request, then its number. */
export function RelatedItemLink({
  item,
  owner,
  repo,
  className,
}: {
  item: RelatedItem;
  /** The repository the link is shown in: its own items need no name. */
  owner: string;
  repo: string;
  className?: string;
}) {
  return (
    <EntityHoverLink
      entity={{ kind: item.kind, number: item.number, ...splitRepository(item.repository) }}
      href={item.url}
      className={cn(
        "rounded-sm font-medium text-foreground underline-offset-2 outline-none hover:underline focus-visible:ring-1 focus-visible:ring-ring",
        className,
      )}
    >
      {item.title}{" "}
      <span className="font-mono font-normal text-muted-foreground">
        {relatedLabel(item, owner, repo)}
      </span>
    </EntityHoverLink>
  );
}
