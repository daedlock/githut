import { useNavigate } from "@tanstack/react-router";
import {
  ExternalLink,
  Lock,
  LockOpen,
  MoreHorizontal,
  MoveRight,
  Pin,
  PinOff,
  Trash2,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/app/components/ui/button";
import { ConfirmDialog } from "@/app/components/ui/confirm-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/app/components/ui/dropdown-menu";
import { TransferIssueDialog } from "@/app/features/issues/components/IssueDialogs";
import {
  type IssueMeta,
  type LockReason,
  useDeleteIssue,
  useLockIssue,
  usePinIssue,
} from "@/app/features/issues/meta";
import type { RepoIssue } from "@/app/features/issues/schemas";
import { useCanMutate } from "@/app/lib/connectivity";

const LOCK_REASONS: [LockReason | undefined, string][] = [
  [undefined, "No reason"],
  ["RESOLVED", "Resolved"],
  ["OFF_TOPIC", "Off topic"],
  ["TOO_HEATED", "Too heated"],
  ["SPAM", "Spam"],
];

/** What only maintainers do to an issue, and seldom. */
export function IssueActionsMenu({
  owner,
  repo,
  issue,
  meta,
  canPush,
}: {
  owner: string;
  repo: string;
  issue: RepoIssue;
  meta: IssueMeta | undefined;
  canPush: boolean;
}) {
  const { number } = issue;
  const navigate = useNavigate();
  const { canMutate } = useCanMutate();
  const pin = usePinIssue(owner, repo, number);
  const lock = useLockIssue(owner, repo, number);
  const remove = useDeleteIssue(owner, repo, number);
  const [dialog, setDialog] = useState<"transfer" | "delete" | null>(null);
  const close = (open: boolean) => !open && setDialog(null);

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Issue actions"
            className="text-muted-foreground"
          >
            <MoreHorizontal />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-56">
          <DropdownMenuItem asChild>
            <a
              href={issue.html_url ?? `https://github.com/${owner}/${repo}/issues/${number}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              <ExternalLink />
              Open on GitHub
            </a>
          </DropdownMenuItem>
          {canPush && meta && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                disabled={!canMutate}
                onSelect={() => pin.mutate({ pinned: !meta.isPinned })}
              >
                {meta.isPinned ? <PinOff /> : <Pin />}
                {meta.isPinned ? "Unpin from the list" : "Pin to the list"}
              </DropdownMenuItem>
              {meta.locked ? (
                <DropdownMenuItem
                  disabled={!canMutate}
                  onSelect={() => lock.mutate({ locked: false })}
                >
                  <LockOpen />
                  Unlock conversation
                </DropdownMenuItem>
              ) : (
                <DropdownMenuSub>
                  <DropdownMenuSubTrigger disabled={!canMutate}>
                    <Lock />
                    Lock conversation
                  </DropdownMenuSubTrigger>
                  <DropdownMenuSubContent>
                    {LOCK_REASONS.map(([reason, label]) => (
                      <DropdownMenuItem
                        key={label}
                        onSelect={() => lock.mutate({ locked: true, reason })}
                      >
                        {label}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuSubContent>
                </DropdownMenuSub>
              )}
              <DropdownMenuItem disabled={!canMutate} onSelect={() => setDialog("transfer")}>
                <MoveRight />
                Transfer…
              </DropdownMenuItem>
            </>
          )}
          {meta?.can.delete && (
            <DropdownMenuItem
              variant="destructive"
              disabled={!canMutate}
              onSelect={() => setDialog("delete")}
            >
              <Trash2 />
              Delete…
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {meta && (
        <>
          <TransferIssueDialog
            owner={owner}
            repo={repo}
            number={number}
            id={meta.id}
            open={dialog === "transfer"}
            onOpenChange={close}
          />
          <ConfirmDialog
            open={dialog === "delete"}
            onOpenChange={close}
            title={`Delete issue #${number}?`}
            description={`"${issue.title}" and its comments will be gone for everyone. This can't be undone.`}
            confirmLabel="Delete issue"
            destructive
            onConfirm={async () => {
              await remove.mutateAsync({ id: meta.id });
              toast.success(`Deleted issue #${number}`);
              void navigate({
                to: "/$owner/$repo/issues",
                params: { owner, repo },
                replace: true,
              });
            }}
          />
        </>
      )}
    </>
  );
}
