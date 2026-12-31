import { useNavigate } from "@tanstack/react-router";
import { Check } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/app/components/ui/button";
import { Checkbox } from "@/app/components/ui/checkbox";
import {
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/app/components/ui/command";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/app/components/ui/dialog";
import { RelatedItemIcon } from "@/app/features/issues/components/RelatedItemLink";
import { useTransferIssue } from "@/app/features/issues/meta";
import {
  type RelatedItem,
  relatedLabel,
  splitRepository,
  useRelatedIssueSearch,
} from "@/app/features/issues/relations";
import { useViewerRepos } from "@/app/features/projects/data/queries";
import { describeError } from "@/app/lib/github/errors";

type DialogProps = {
  owner: string;
  repo: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

/** Which issue this one repeats. */
export function DuplicateDialog({
  owner,
  repo,
  number,
  open,
  onOpenChange,
  onPick,
}: DialogProps & { number: number; onPick: (item: RelatedItem) => void }) {
  const [text, setText] = useState("");
  const search = useRelatedIssueSearch(owner, repo, text, open);
  const results = (search.data ?? []).filter(
    (item) => relatedLabel(item, owner, repo) !== `#${number}`,
  );
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="gap-3">
        <DialogHeader>
          <DialogTitle>Close as duplicate</DialogTitle>
          <DialogDescription>
            Choose the issue this one repeats. It closes and links to that issue.
          </DialogDescription>
        </DialogHeader>
        <Command shouldFilter={false} className="rounded-lg border border-border">
          <CommandInput
            value={text}
            onValueChange={setText}
            placeholder="Search issues, or type a number…"
          />
          <CommandList className="h-64">
            <CommandEmpty>
              {search.isLoading
                ? "Searching…"
                : search.isError
                  ? `Couldn't search. ${describeError(search.error)}`
                  : "No issues match"}
            </CommandEmpty>
            {results.map((item) => (
              <CommandItem
                key={item.id}
                value={item.id}
                onSelect={() => {
                  onOpenChange(false);
                  onPick(item);
                }}
              >
                <RelatedItemIcon item={item} className="size-3.5" />
                <span className="min-w-0 flex-1 truncate">{item.title}</span>
                <span className="shrink-0 font-mono text-caption text-muted-foreground">
                  {relatedLabel(item, owner, repo)}
                </span>
              </CommandItem>
            ))}
          </CommandList>
        </Command>
      </DialogContent>
    </Dialog>
  );
}

/** Move the issue to another repository of the same owner. */
export function TransferIssueDialog({
  owner,
  repo,
  number,
  id,
  open,
  onOpenChange,
}: DialogProps & { number: number; id: string }) {
  const navigate = useNavigate();
  const repos = useViewerRepos(open);
  const transfer = useTransferIssue(owner, repo, number);
  const [target, setTarget] = useState<{ id: string; name: string } | null>(null);
  const [createLabels, setCreateLabels] = useState(true);
  // GitHub only moves issues between repositories of one owner.
  const targets = useMemo(
    () =>
      (repos.data ?? [])
        .map((r) => ({ id: r.id, name: r.nameWithOwner }))
        .filter(({ name }) => {
          const other = splitRepository(name);
          return (
            other.owner.toLowerCase() === owner.toLowerCase() &&
            other.repo.toLowerCase() !== repo.toLowerCase()
          );
        }),
    [repos.data, owner, repo],
  );

  const submit = () => {
    if (!target) return;
    transfer.mutate(
      { id, repositoryId: target.id, createLabels },
      {
        onSuccess: (moved) => {
          onOpenChange(false);
          if (!moved) return;
          toast.success(`Moved to ${moved.repository.nameWithOwner}#${moved.number}`);
          void navigate({
            to: "/$owner/$repo/issues/$number",
            params: { ...splitRepository(moved.repository.nameWithOwner), number: moved.number },
            replace: true,
          });
        },
      },
    );
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !transfer.isPending && onOpenChange(next)}>
      <DialogContent className="gap-3">
        <DialogHeader>
          <DialogTitle>Transfer issue #{number}</DialogTitle>
          <DialogDescription>
            It moves to another {owner} repository with its comments, and this address redirects
            there.
          </DialogDescription>
        </DialogHeader>
        <Command className="rounded-lg border border-border">
          <CommandInput placeholder="Filter repositories…" />
          <CommandList className="h-56">
            <CommandEmpty>
              {repos.isLoading
                ? "Loading repositories…"
                : repos.isError
                  ? `Couldn't load repositories. ${describeError(repos.error)}`
                  : `No other ${owner} repository to move it to`}
            </CommandEmpty>
            {targets.map((t) => (
              <CommandItem
                key={t.id}
                value={t.name}
                aria-current={target?.id === t.id || undefined}
                onSelect={() => setTarget(t)}
              >
                <span className="min-w-0 flex-1 truncate font-mono text-code">{t.name}</span>
                {target?.id === t.id && <Check className="size-3.5" aria-label="Chosen" />}
              </CommandItem>
            ))}
          </CommandList>
        </Command>
        <label
          htmlFor="transfer-create-labels"
          className="flex items-center gap-2 text-ui text-foreground"
        >
          <Checkbox
            id="transfer-create-labels"
            checked={createLabels}
            onCheckedChange={(checked) => setCreateLabels(checked === true)}
          />
          Create its labels there if they're missing
        </label>
        {transfer.isError && (
          <p role="alert" className="text-ui text-destructive">
            Couldn't transfer the issue. {describeError(transfer.error)}
          </p>
        )}
        <DialogFooter>
          <Button
            variant="secondary"
            disabled={transfer.isPending}
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          <Button disabled={!target || transfer.isPending} onClick={submit}>
            {transfer.isPending
              ? "Transferring…"
              : target
                ? `Transfer to ${splitRepository(target.name).repo}`
                : "Transfer"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
