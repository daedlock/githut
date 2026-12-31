import { useNavigate } from "@tanstack/react-router";
import { Play } from "lucide-react";
import { type FormEvent, useId, useState } from "react";
import { toast } from "sonner";
import { RefPicker } from "@/app/components/repo/RefPicker";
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
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/app/components/ui/field";
import { Input } from "@/app/components/ui/input";
import { Skeleton, SkeletonGroup } from "@/app/components/ui/skeleton";
import { useMe } from "@/app/hooks/useMe";
import type { RefKind } from "@/app/hooks/useRepoRefs";
import { errorStatus } from "@/app/lib/github/errors";
import { useActionsAccess, useEnvironments, useWorkflowDispatchSchema } from "../hooks";
import { dispatchError } from "../lib/dispatchError";
import {
  type DispatchEdits,
  type DispatchInput,
  editedValues,
  serializeInputs,
  validateInputs,
} from "../lib/parseDispatchInputs";
import { useDispatchWorkflow } from "../mutations";
import type { Workflow } from "../schemas";
import { QueryError } from "./Notice";
import { Picker } from "./Picker";

/** Starts a workflow by hand. The form is the one the file has at the chosen ref. */
export function DispatchDialog({
  owner,
  repo,
  workflow,
  defaultBranch,
  initialRef,
  onClose,
}: {
  owner: string;
  repo: string;
  workflow: Workflow;
  defaultBranch: string;
  initialRef?: string;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const id = useId();
  const [ref, setRef] = useState<{ name: string; kind: RefKind }>({
    name: initialRef ?? defaultBranch,
    kind: "branch",
  });
  // Only what was typed is kept, so another ref's defaults show through.
  const [edited, setEdited] = useState<DispatchEdits>({});
  const [tried, setTried] = useState(false);
  const { schema, isPending, error, refetch } = useWorkflowDispatchSchema(
    owner,
    repo,
    workflow.path,
    ref.name,
  );
  const me = useMe().data?.login;
  const { canWrite, reason } = useActionsAccess(owner, repo);
  const dispatch = useDispatchWorkflow(owner, repo, me);

  const inputs = schema?.dispatchable ? schema.inputs : [];
  const values = editedValues(inputs, edited);
  const errors = validateInputs(inputs, values);

  function submit(e: FormEvent) {
    e.preventDefault();
    setTried(true);
    if (!schema?.dispatchable || !canWrite || dispatch.isPending) return;
    const wrong = inputs.find((input) => errors[input.key]);
    if (wrong) {
      document.getElementById(`${id}-${wrong.key}`)?.focus();
      return;
    }
    dispatch.mutate(
      {
        workflowId: workflow.id,
        ref: ref.kind === "tag" ? `refs/tags/${ref.name}` : ref.name,
        inputs: serializeInputs(inputs, values),
      },
      {
        onSuccess: (runId) => {
          onClose();
          if (runId === null) {
            toast.success(`${workflow.name} started`, {
              description: "Its run will show up in the list shortly.",
            });
            return;
          }
          toast.success(`${workflow.name} started`);
          void navigate({
            to: "/$owner/$repo/actions/runs/$runId",
            params: { owner, repo, runId: String(runId) },
            search: {},
          });
        },
      },
    );
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-[520px]">
        <DialogHeader>
          <DialogTitle>Run {workflow.name}</DialogTitle>
          <DialogDescription>
            The workflow runs as it is written on the branch or tag you choose.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="flex flex-col gap-5" noValidate>
          <FieldGroup>
            <Field>
              <FieldLabel>Branch or tag</FieldLabel>
              <RefPicker
                owner={owner}
                repo={repo}
                value={ref.name}
                defaultBranch={defaultBranch}
                onChange={(name, kind) => {
                  setRef({ name, kind });
                  dispatch.reset();
                }}
                className="max-w-none [&>span]:flex-1 [&>span]:text-left"
              />
            </Field>
            {isPending ? (
              <SkeletonGroup label="Reading the workflow" className="flex flex-col gap-2">
                <Skeleton className="h-4 w-24" />
                <Skeleton className="h-8 w-full" />
              </SkeletonGroup>
            ) : error ? (
              <QueryError
                title={
                  errorStatus(error) === 404
                    ? `${ref.name} has no ${workflow.path}. Choose another branch or tag.`
                    : "Couldn't read the workflow file."
                }
                error={errorStatus(error) === 404 ? undefined : error}
                onRetry={errorStatus(error) === 404 ? undefined : () => void refetch()}
              />
            ) : schema?.error ? (
              <p role="alert" className="text-ui text-destructive wrap-anywhere">
                The workflow file on {ref.name} can't be read: {schema.error}
              </p>
            ) : schema && !schema.dispatchable ? (
              <p role="alert" className="text-ui text-destructive wrap-anywhere">
                The workflow on {ref.name} can't be run by hand. Add a workflow_dispatch trigger to
                it there, or choose another branch or tag.
              </p>
            ) : (
              inputs.map((input) => (
                <InputField
                  key={input.key}
                  id={`${id}-${input.key}`}
                  owner={owner}
                  repo={repo}
                  input={input}
                  value={values[input.key]}
                  error={tried ? errors[input.key] : undefined}
                  onChange={(value) =>
                    setEdited((prev) => ({ ...prev, [input.key]: { type: input.type, value } }))
                  }
                />
              ))
            )}
          </FieldGroup>
          {dispatch.isError ? (
            <p role="alert" className="text-ui text-destructive wrap-anywhere">
              {dispatchError(dispatch.error, ref.name)}
            </p>
          ) : reason ? (
            <p className="text-ui text-muted-foreground">{reason}</p>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={!schema?.dispatchable || !canWrite || dispatch.isPending}
            >
              <Play data-icon="inline-start" />
              {dispatch.isPending ? "Starting…" : "Run workflow"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function InputField({
  id,
  owner,
  repo,
  input,
  value,
  error,
  onChange,
}: {
  id: string;
  owner: string;
  repo: string;
  input: DispatchInput;
  value: string | boolean | undefined;
  error?: string;
  onChange: (value: string | boolean) => void;
}) {
  const environments = useEnvironments(owner, repo, input.type === "environment");
  // The description is what the author wrote for people; the key is its name in the file.
  const label = (
    <FieldLabel htmlFor={id} className="wrap-anywhere">
      <span>
        {input.description || <span className="font-mono">{input.key}</span>}
        {input.required ? (
          <span className="font-normal text-muted-foreground"> (required)</span>
        ) : null}
      </span>
    </FieldLabel>
  );
  const name = input.description ? (
    <FieldDescription className="font-mono text-caption">{input.key}</FieldDescription>
  ) : null;
  const text = String(value ?? "");

  if (input.type === "boolean")
    return (
      <Field orientation="horizontal">
        <Checkbox
          id={id}
          checked={value === true}
          onCheckedChange={(on) => onChange(on === true)}
        />
        <FieldContent>
          {label}
          {name}
        </FieldContent>
      </Field>
    );
  const options = input.type === "environment" ? (environments.data ?? []) : (input.options ?? []);
  return (
    <Field data-invalid={!!error}>
      {label}
      {input.type === "choice" || input.type === "environment" ? (
        <Picker
          id={id}
          field
          mono
          label={input.type === "choice" ? "Option" : "Environment"}
          value={text || undefined}
          options={options.map((o) => ({ value: o, label: o }))}
          onChange={(next) => onChange(next ?? "")}
          anyLabel={input.required ? undefined : "None"}
          custom={input.type === "environment" ? (typed) => `Use "${typed}"` : undefined}
          loading={input.type === "environment" && environments.isPending}
          error={input.type === "environment" ? environments.error : undefined}
          invalid={!!error}
        />
      ) : (
        <Input
          id={id}
          inputMode={input.type === "number" ? "decimal" : undefined}
          value={text}
          onChange={(e) => onChange(e.target.value)}
          aria-invalid={!!error || undefined}
          autoComplete="off"
        />
      )}
      {name}
      {error ? <FieldError>{error}</FieldError> : null}
    </Field>
  );
}
