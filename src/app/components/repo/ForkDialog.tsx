import { Link, useNavigate } from "@tanstack/react-router";
import { type FormEvent, useId, useState } from "react";
import { toast } from "sonner";
import { OwnerPicker } from "@/app/components/repo/OwnerPicker";
import { Button } from "@/app/components/ui/button";
import { Checkbox } from "@/app/components/ui/checkbox";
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
import { useMe } from "@/app/hooks/useMe";
import { type NewRepo, repoNameProblem, useForkRepo, useMyForks } from "@/app/hooks/useRepoFork";
import { useCanMutate } from "@/app/lib/connectivity";
import { describeError } from "@/app/lib/github/errors";

export function ForkDialog({
  open,
  onOpenChange,
  owner,
  repo,
  defaultBranch,
  onForked,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  owner: string;
  repo: string;
  defaultBranch: string;
  /** Instead of opening the new fork. */
  onForked?: (fork: NewRepo) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[440px]">
        <ForkForm
          owner={owner}
          repo={repo}
          defaultBranch={defaultBranch}
          onClose={() => onOpenChange(false)}
          onForked={onForked}
        />
      </DialogContent>
    </Dialog>
  );
}

function ForkForm({
  owner,
  repo,
  defaultBranch,
  onClose,
  onForked,
}: {
  owner: string;
  repo: string;
  defaultBranch: string;
  onClose: () => void;
  onForked?: (fork: NewRepo) => void;
}) {
  const id = useId();
  const me = useMe();
  const navigate = useNavigate();
  const forks = useMyForks(owner, repo, true);
  const fork = useForkRepo(owner, repo);
  const { canMutate, reason } = useCanMutate();
  const [login, setLogin] = useState<string>();
  const [name, setName] = useState(repo);
  const [defaultOnly, setDefaultOnly] = useState(true);

  // You can't fork your own repository into the same account.
  const target = login ?? (me.data?.login === owner ? undefined : me.data?.login);
  const existing = forks.data?.find(
    (f) => f.fullName.split("/")[0]?.toLowerCase() === target?.toLowerCase(),
  );
  const problem = repoNameProblem(name.trim());

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!target || problem || !name.trim() || fork.isPending || !canMutate) return;
    fork.mutate(
      {
        organization: target === me.data?.login ? undefined : target,
        name: name.trim(),
        defaultBranchOnly: defaultOnly,
      },
      {
        onSuccess: (created) => {
          onClose();
          if (onForked) onForked(created);
          else {
            toast.success(`Forked to ${created.full_name}`);
            void navigate({
              to: "/$owner/$repo/code",
              params: { owner: created.owner.login, repo: created.name },
            });
          }
        },
      },
    );
  }

  return (
    <form onSubmit={submit} className="flex min-w-0 flex-col gap-4">
      <DialogHeader>
        <DialogTitle>
          Fork {owner}/{repo}
        </DialogTitle>
        <DialogDescription>
          A fork is your own copy, where you can change things without affecting the original.
        </DialogDescription>
      </DialogHeader>
      <FieldGroup className="gap-4">
        <Field>
          <FieldLabel>Owner</FieldLabel>
          <OwnerPicker value={target} onChange={setLogin} exclude={owner} />
        </Field>
        <Field>
          <FieldLabel htmlFor={`${id}-name`}>Name</FieldLabel>
          <Input
            id={`${id}-name`}
            value={name}
            onChange={(e) => setName(e.target.value)}
            aria-invalid={!!problem}
            spellCheck={false}
            className="font-mono"
          />
          {problem && <FieldError>{problem}</FieldError>}
        </Field>
        <label htmlFor={`${id}-only`} className="flex items-start gap-2 text-ui">
          <Checkbox
            id={`${id}-only`}
            checked={defaultOnly}
            onCheckedChange={(next) => setDefaultOnly(next === true)}
            className="mt-0.5"
          />
          <span>
            Copy only <span className="font-mono text-caption">{defaultBranch}</span>
          </span>
        </label>
        {existing && (
          <p className="text-ui text-muted-foreground">
            {target} already has a fork,{" "}
            <Link to={`/${existing.fullName}/code` as string} className="text-foreground underline">
              {existing.fullName}
            </Link>
            . GitHub allows one per account.
          </p>
        )}
      </FieldGroup>
      {fork.error && (
        <p role="alert" className="text-ui text-destructive">
          {describeError(fork.error)}
        </p>
      )}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button
          type="submit"
          disabled={
            !target || !name.trim() || !!problem || !!existing || fork.isPending || !canMutate
          }
          title={reason}
        >
          {fork.isPending ? "Forking…" : "Create fork"}
        </Button>
      </DialogFooter>
    </form>
  );
}
