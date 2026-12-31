import {
  Bell,
  BellOff,
  CheckCircle2,
  CircleDot,
  Copy,
  ExternalLink,
  GitPullRequestClosed,
  GitPullRequestDraft,
  Lock,
  MoreHorizontal,
  Unlock,
} from "lucide-react";
import { useState } from "react";
import { copyText } from "@/app/components/repo/downloads";
import { Button } from "@/app/components/ui/button";
import { ConfirmDialog } from "@/app/components/ui/confirm-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/app/components/ui/dropdown-menu";
import { Label } from "@/app/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/app/components/ui/radio-group";
import {
  type LockReason,
  useLockPr,
  usePrExtras,
  useSetPrSubscription,
} from "@/app/features/pulls/actions";
import { useSetPrDraft, useTogglePrState } from "@/app/features/pulls/hooks";
import { toUiState } from "@/app/features/pulls/lib/prStatus";
import type { PullRequest } from "@/app/features/pulls/schemas";
import { usePrAccess } from "@/app/features/pulls/usePrAccess";

export function PrActions({ owner, repo, pr }: { owner: string; repo: string; pr: PullRequest }) {
  const state = toUiState(pr);
  const toggleState = useTogglePrState(owner, repo, pr.number);
  const setDraft = useSetPrDraft(owner, repo, pr.number);
  const extras = usePrExtras(owner, repo, pr.number).data;
  const subscription = useSetPrSubscription(owner, repo, pr.number);
  const { canEdit, canModerate, canWrite } = usePrAccess(owner, repo, pr);
  const [lockOpen, setLockOpen] = useState(false);
  const isOpen = pr.state === "open";

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label="More actions">
            <MoreHorizontal />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-60">
          <DropdownMenuItem onSelect={() => void copyText(pr.html_url, "Link")}>
            <Copy />
            Copy link
          </DropdownMenuItem>
          <DropdownMenuItem asChild>
            <a href={pr.html_url} target="_blank" rel="noreferrer">
              <ExternalLink />
              Open on GitHub
            </a>
          </DropdownMenuItem>
          {extras?.canSubscribe && (
            <DropdownMenuItem
              disabled={!canWrite}
              onSelect={() =>
                subscription.mutate({ nodeId: extras.nodeId, subscribed: !extras.subscribed })
              }
            >
              {extras.subscribed ? <BellOff /> : <Bell />}
              {extras.subscribed ? "Unsubscribe" : "Subscribe"}
            </DropdownMenuItem>
          )}

          {(canModerate || (canEdit && state !== "merged")) && <DropdownMenuSeparator />}

          {canEdit && isOpen && (
            <DropdownMenuItem
              disabled={setDraft.isPending}
              onSelect={() => setDraft.mutate({ draft: !pr.draft, nodeId: pr.node_id })}
            >
              {pr.draft ? <CheckCircle2 /> : <GitPullRequestDraft />}
              {pr.draft ? "Mark ready for review" : "Convert to draft"}
            </DropdownMenuItem>
          )}
          {canModerate && (
            <DropdownMenuItem onSelect={() => setLockOpen(true)}>
              {pr.locked ? <Unlock /> : <Lock />}
              {pr.locked ? "Unlock conversation" : "Lock conversation"}
            </DropdownMenuItem>
          )}
          {canEdit && state !== "merged" && (
            <DropdownMenuItem
              variant={isOpen ? "destructive" : "default"}
              disabled={toggleState.isPending}
              onSelect={() => toggleState.mutate({ state: isOpen ? "closed" : "open" })}
            >
              {isOpen ? <GitPullRequestClosed /> : <CircleDot />}
              {isOpen ? "Close pull request" : "Reopen pull request"}
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <LockDialog owner={owner} repo={repo} pr={pr} open={lockOpen} onOpenChange={setLockOpen} />
    </>
  );
}

const LOCK_REASONS: { id: LockReason | "none"; label: string }[] = [
  { id: "none", label: "No reason" },
  { id: "resolved", label: "Resolved" },
  { id: "off-topic", label: "Off topic" },
  { id: "too heated", label: "Too heated" },
  { id: "spam", label: "Spam" },
];

function LockDialog({
  owner,
  repo,
  pr,
  open,
  onOpenChange,
}: {
  owner: string;
  repo: string;
  pr: PullRequest;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [reason, setReason] = useState<LockReason | "none">("none");
  const lock = useLockPr(owner, repo, pr.number);
  const locked = !pr.locked;

  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title={locked ? "Lock the conversation?" : "Unlock the conversation?"}
      description={
        locked
          ? "Only people with write access can comment until you unlock it."
          : "Everyone who can comment in this repository can comment here again."
      }
      confirmLabel={locked ? "Lock" : "Unlock"}
      onConfirm={() => lock.mutateAsync({ locked, reason: reason === "none" ? undefined : reason })}
    >
      {locked && (
        <RadioGroup
          value={reason}
          onValueChange={(value) => setReason(value as LockReason | "none")}
          aria-label="Reason, shown to everyone"
        >
          {LOCK_REASONS.map(({ id, label }) => (
            <Label key={id} className="flex items-center gap-2 text-ui font-normal">
              <RadioGroupItem value={id} />
              {label}
            </Label>
          ))}
        </RadioGroup>
      )}
    </ConfirmDialog>
  );
}
