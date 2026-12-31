import { useNavigate } from "@tanstack/react-router";
import { GitBranchPlus, GitCommitHorizontal } from "lucide-react";
import { type FormEvent, type ReactNode, useId, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/app/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/app/components/ui/dialog";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/app/components/ui/field";
import { Input } from "@/app/components/ui/input";
import { RadioGroup, RadioGroupItem } from "@/app/components/ui/radio-group";
import { Textarea } from "@/app/components/ui/textarea";
import {
  type CommitInput,
  type CommitResult,
  ConflictError,
  useBranchRules,
  useCommitFiles,
} from "@/app/hooks/useCommitFiles";
import { useMe } from "@/app/hooks/useMe";
import { useRepo } from "@/app/hooks/useRepo";
import { refNameProblem } from "@/app/hooks/useRepoRefs";
import { useCanMutate } from "@/app/lib/connectivity";
import { describeError } from "@/app/lib/github/errors";

export type CommitDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  owner: string;
  repo: string;
  branch: string;
  title: string;
  description?: ReactNode;
  defaultHeadline: string;
  confirmLabel?: string;
  destructive?: boolean;
  /** An empty repository has no commit to branch from. */
  empty?: boolean;
  /** The changes, read when the commit is made. */
  changes: () => Pick<CommitInput, "additions" | "deletions" | "expected">;
  onCommitted: (result: CommitResult) => void;
  /** Something to do about a conflict besides trying again. */
  conflictAction?: ReactNode;
};

/** The last step of every file change: a message, and which branch it goes to. */
export function CommitDialog(props: CommitDialogProps) {
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent
        className="sm:max-w-[480px]"
        {...(props.description ? {} : { "aria-describedby": undefined })}
      >
        <CommitForm {...props} />
      </DialogContent>
    </Dialog>
  );
}

function CommitForm({
  onOpenChange,
  owner,
  repo,
  branch,
  title,
  description,
  defaultHeadline,
  confirmLabel = "Commit",
  destructive,
  empty = false,
  changes,
  onCommitted,
  conflictAction,
}: CommitDialogProps) {
  const id = useId();
  const me = useMe();
  const navigate = useNavigate();
  const { data: repoData } = useRepo(owner, repo);
  const rules = useBranchRules(owner, repo, branch, !empty);
  const commit = useCommitFiles(owner, repo);
  const { canMutate, reason } = useCanMutate();

  const [headline, setHeadline] = useState("");
  const [body, setBody] = useState("");
  const [choice, setChoice] = useState<"direct" | "branch">();
  const [name, setName] = useState(
    () => `${me.data?.login ?? "patch"}-patch-${Date.now().toString(36).slice(-4)}`,
  );
  const target = empty
    ? "direct"
    : (choice ?? (rules.data?.needsPullRequest ? "branch" : "direct"));
  const nameProblem = target === "branch" ? refNameProblem(name.trim()) : null;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (commit.isPending || nameProblem || !canMutate) return;
    const newBranch = target === "branch" ? name.trim() : undefined;
    commit.mutate(
      {
        ...changes(),
        branch,
        newBranch,
        headline: headline.trim() || defaultHeadline,
        body: body.trim(),
      },
      {
        onSuccess: (result) => {
          onOpenChange(false);
          onCommitted(result);
          const fork = repoData?.parent;
          const base = fork?.default_branch ?? repoData?.default_branch;
          const offerPr = (newBranch || fork) && base;
          toast.success(newBranch ? `Committed to ${newBranch}` : `Committed to ${branch}`, {
            duration: offerPr ? 12_000 : undefined,
            action: offerPr
              ? {
                  label: "Open a pull request",
                  onClick: () =>
                    void navigate({
                      to: comparePath(owner, repo, result.branch, base, fork?.full_name) as string,
                    }),
                }
              : undefined,
          });
        },
      },
    );
  }

  return (
    <form onSubmit={submit} className="flex min-w-0 flex-col gap-4">
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        {description && <DialogDescription>{description}</DialogDescription>}
      </DialogHeader>
      <FieldGroup className="gap-4">
        <Field>
          <FieldLabel htmlFor={`${id}-headline`}>Commit message</FieldLabel>
          <Input
            id={`${id}-headline`}
            value={headline}
            onChange={(e) => setHeadline(e.target.value)}
            placeholder={defaultHeadline}
            autoFocus
          />
          <Textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="More detail (optional)"
            aria-label="More detail"
            rows={3}
          />
        </Field>
        {!empty && (
          <RadioGroup
            value={target}
            onValueChange={(next) => setChoice(next as "direct" | "branch")}
            aria-label="Where to commit"
          >
            <label htmlFor={`${id}-direct`} className="flex items-start gap-2 text-ui">
              <RadioGroupItem id={`${id}-direct`} value="direct" className="mt-0.5" />
              <GitCommitHorizontal className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
              <span className="min-w-0 break-words">
                Commit to <span className="font-mono text-caption">{branch}</span>
                {rules.data?.needsPullRequest ? (
                  <span className="block text-caption text-muted-foreground">
                    This branch only takes changes through a pull request. GitHub may refuse this.
                  </span>
                ) : (
                  rules.data?.isProtected && (
                    <span className="block text-caption text-muted-foreground">
                      This branch is protected. GitHub may refuse this.
                    </span>
                  )
                )}
              </span>
            </label>
            <label htmlFor={`${id}-branch`} className="flex items-start gap-2 text-ui">
              <RadioGroupItem id={`${id}-branch`} value="branch" className="mt-0.5" />
              <GitBranchPlus className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
              <span>Commit to a new branch, for a pull request</span>
            </label>
            {target === "branch" && (
              <div className="flex flex-col gap-1.5 pl-6">
                <Input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  aria-label="New branch name"
                  aria-invalid={!!nameProblem}
                  className="font-mono"
                  spellCheck={false}
                />
                {nameProblem && <FieldError>{nameProblem}</FieldError>}
              </div>
            )}
          </RadioGroup>
        )}
      </FieldGroup>
      {commit.error && (
        <div role="alert" className="flex flex-col items-start gap-2 text-ui text-destructive">
          {describeError(commit.error)}
          {commit.error instanceof ConflictError && commit.error.paths.length > 0 && conflictAction}
        </div>
      )}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
          Cancel
        </Button>
        <Button
          type="submit"
          variant={destructive ? "destructive" : "default"}
          disabled={commit.isPending || !!nameProblem || !canMutate}
          title={reason}
        >
          {commit.isPending ? "Committing…" : confirmLabel}
        </Button>
      </DialogFooter>
    </form>
  );
}

/** Where a pull request for `branch` starts; from a fork it is against the parent. */
export function comparePath(
  owner: string,
  repo: string,
  branch: string,
  base: string,
  parent?: string,
): string {
  const ref = (name: string) => name.split("/").map(encodeURIComponent).join("/");
  return parent
    ? `/${parent}/compare/${ref(base)}...${owner}:${ref(branch)}`
    : `/${owner}/${repo}/compare/${ref(base)}...${ref(branch)}`;
}
