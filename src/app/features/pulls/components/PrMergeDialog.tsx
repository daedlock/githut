import { useState } from "react";
import { Button } from "@/app/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/app/components/ui/dialog";
import { Field, FieldLabel } from "@/app/components/ui/field";
import { Input } from "@/app/components/ui/input";
import { RadioGroup, RadioGroupItem } from "@/app/components/ui/radio-group";
import { Textarea } from "@/app/components/ui/textarea";
import { useMergeDefaults } from "@/app/features/pulls/actions";
import type { MergeMethod } from "@/app/features/pulls/hooks";
import { type MergeText, mergeText } from "@/app/features/pulls/lib/mergeText";
import type { PullRequest } from "@/app/features/pulls/schemas";
import { cn } from "@/app/lib/cn";
import { useCanMutate } from "@/app/lib/connectivity";
import { describeError } from "@/app/lib/github/errors";

const METHODS: { id: MergeMethod; label: string; hint: string; action: string }[] = [
  {
    id: "merge",
    label: "Merge commit",
    hint: "Keeps every commit and adds one that joins the branches.",
    action: "Merge",
  },
  {
    id: "squash",
    label: "Squash",
    hint: "Combines all commits into one.",
    action: "Squash and merge",
  },
  {
    id: "rebase",
    label: "Rebase",
    hint: "Adds each commit on top of the base, without a merge commit.",
    action: "Rebase and merge",
  },
];

export type MergeIntent = "merge" | "auto-merge" | "bypass";

/** Picks the merge method and the commit text, then confirms. */
export function PrMergeDialog({
  open,
  onOpenChange,
  owner,
  repo,
  pr,
  intent,
  allowedMethods,
  unmet,
  isPending,
  error,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  owner: string;
  repo: string;
  pr: PullRequest;
  intent: MergeIntent;
  allowedMethods: MergeMethod[];
  /** Requirements a bypass would skip, by name. */
  unmet: string[];
  isPending: boolean;
  error: unknown;
  onConfirm: (vars: { method: MergeMethod; commitTitle?: string; commitMessage?: string }) => void;
}) {
  const { canMutate, reason } = useCanMutate();
  const defaults = useMergeDefaults(owner, repo, pr.number, open);
  const [picked, setPicked] = useState<MergeMethod>();
  // Only what was typed. The rest follows GitHub's text, which can change
  // while this is open (a new commit, an edited description).
  const [edits, setEdits] = useState<Partial<Record<"merge" | "squash", Partial<MergeText>>>>({});

  const methods = METHODS.filter((m) => allowedMethods.includes(m.id));
  const method =
    methods.find((m) => m.id === picked) ??
    methods.find((m) => m.id === defaults.data?.method) ??
    methods[0];
  if (!method) return null;

  const textMethod = method.id === "rebase" ? null : method.id;
  const text = textMethod && mergeText(edits[textMethod], defaults.data?.text[textMethod]);
  const edit = (change: Partial<MergeText>) =>
    textMethod &&
    setEdits((prev) => ({ ...prev, [textMethod]: { ...prev[textMethod], ...change } }));

  const base = <span className="font-mono text-foreground">{pr.base.ref}</span>;
  return (
    <Dialog open={open} onOpenChange={(next) => !isPending && onOpenChange(next)}>
      <DialogContent className="sm:max-w-[560px]">
        <DialogHeader>
          <DialogTitle>
            {intent === "auto-merge"
              ? "Merge when ready"
              : intent === "bypass"
                ? "Bypass rules and merge"
                : "Merge pull request"}
          </DialogTitle>
          <DialogDescription>
            {intent === "auto-merge" ? (
              <>GitHub merges this into {base} once every requirement is met.</>
            ) : intent === "bypass" ? (
              <>
                This merges into {base} without waiting for:{" "}
                {unmet.length ? unmet.join(", ").toLowerCase() : "GitHub's conflict check"}. GitHub
                refuses if your account can't bypass.
              </>
            ) : (
              <>
                Merges <span className="font-mono text-foreground">{pr.head.ref}</span> into {base}.
              </>
            )}
          </DialogDescription>
        </DialogHeader>

        {methods.length > 1 && (
          <RadioGroup
            value={method.id}
            onValueChange={(value) => setPicked(value as MergeMethod)}
            aria-label="Merge method"
            className="gap-0 overflow-hidden rounded-lg border border-border"
          >
            {methods.map((m) => (
              <label
                key={m.id}
                htmlFor={`merge-method-${m.id}`}
                className={cn(
                  "flex cursor-pointer items-start gap-2.5 border-border px-3 py-2 transition-colors not-first:border-t",
                  m.id === method.id ? "bg-accent" : "hover:bg-muted",
                )}
              >
                <RadioGroupItem id={`merge-method-${m.id}`} value={m.id} className="mt-0.5" />
                <span className="flex min-w-0 flex-col">
                  <span className="text-ui font-medium text-foreground">{m.label}</span>
                  <span className="text-caption text-muted-foreground">{m.hint}</span>
                </span>
              </label>
            ))}
          </RadioGroup>
        )}

        {text && (
          <>
            <Field>
              <FieldLabel htmlFor="merge-title">Commit title</FieldLabel>
              <Input
                id="merge-title"
                value={text.title ?? ""}
                placeholder={defaults.isPending ? "Loading" : `${pr.title} (#${pr.number})`}
                onChange={(e) => edit({ title: e.target.value })}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="merge-message">Commit message</FieldLabel>
              <Textarea
                id="merge-message"
                value={text.body ?? ""}
                placeholder={
                  defaults.isPending
                    ? "Loading"
                    : text.body === undefined
                      ? "GitHub writes one if you leave this empty"
                      : "Optional"
                }
                onChange={(e) => edit({ body: e.target.value })}
                rows={5}
                className="max-h-60 overflow-y-auto font-mono text-code"
              />
            </Field>
          </>
        )}

        {error != null && (
          <p role="alert" className="text-ui text-destructive">
            {describeError(error)}
          </p>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={isPending}>
            Cancel
          </Button>
          <Button
            variant={intent === "bypass" ? "destructive" : "default"}
            disabled={isPending || !canMutate || (textMethod !== null && defaults.isPending)}
            title={reason}
            onClick={() =>
              onConfirm({
                method: method.id,
                // An empty title makes GitHub write its own, as it does on its site.
                commitTitle: text?.title?.trim() || undefined,
                // Undefined does the same here; an empty message would stay empty.
                commitMessage: text?.body,
              })
            }
          >
            {intent === "auto-merge"
              ? "Merge when ready"
              : intent === "bypass"
                ? `Bypass and ${method.action.toLowerCase()}`
                : method.action}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
