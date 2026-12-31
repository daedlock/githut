import { useNavigate } from "@tanstack/react-router";
import { Users } from "lucide-react";
import { type KeyboardEvent, useId, useMemo, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/app/components/ui/button";
import { ComposeBox } from "@/app/components/ui/ComposeBox";
import { Card } from "@/app/components/ui/card";
import { Checkbox } from "@/app/components/ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/app/components/ui/dropdown-menu";
import { Field, FieldError, FieldLabel } from "@/app/components/ui/field";
import { Input } from "@/app/components/ui/input";
import { LabelPill } from "@/app/features/issues/components/LabelPill";
import {
  type BranchComparison,
  type PrTemplate,
  useCreatePull,
} from "@/app/features/pulls/compare/data";
import {
  AssigneesPicker,
  LabelsPicker,
  MilestonePicker,
  ReviewersPicker,
} from "@/app/features/pulls/components/PropertyPickers";
import { Person, Property } from "@/app/features/pulls/components/PrSidebar";
import { type CompareHead, formatCompareRange } from "@/app/features/pulls/lib/compareRange";
import { prefillPr } from "@/app/features/pulls/lib/prPrefill";
import {
  type PullFields as Fields,
  patchDraft,
  readDraft,
} from "@/app/features/pulls/lib/pullDraft";
import { reviewerAvatarForLogin, useRepoLabels } from "@/app/features/pulls/pickers";
import { useMe } from "@/app/hooks/useMe";
import { useRepo } from "@/app/hooks/useRepo";
import { useCanMutate } from "@/app/lib/connectivity";
import { describeError } from "@/app/lib/github/errors";
import { draftKey, draftPage, sentDraft, useDraft, useDraftsStore } from "@/app/stores/drafts";

const toggled = <T,>(list: T[], item: T, on: boolean, same = (a: T) => a === item) =>
  on ? [...list.filter((x) => !same(x)), item] : list.filter((x) => !same(x));

export function CreatePullForm({
  owner,
  repo,
  base,
  head,
  commits,
  templates,
}: {
  owner: string;
  repo: string;
  base: string;
  head: CompareHead;
  commits: BranchComparison["commits"];
  templates: PrTemplate[];
}) {
  const id = useId();
  const navigate = useNavigate();
  const me = useMe().data;
  const permissions = useRepo(owner, repo).data?.permissions;
  const { canMutate, reason } = useCanMutate();
  const create = useCreatePull(owner, repo);
  const canSet = !!permissions?.triage || !!permissions?.push;

  const key = draftKey(draftPage(owner, repo, 0), `compare:${formatCompareRange(base, head)}`);
  const [stored, setStored, discard] = useDraft(key);
  const start = useMemo((): Fields => {
    const messages = commits.map((commit) => commit.commit.message);
    return {
      ...prefillPr({ messages, branch: head.ref, template: templates[0]?.body ?? "" }),
      reviewers: [],
      teams: [],
      assignees: [],
      labels: [],
      milestone: null,
      maintainerCanModify: true,
    };
  }, [commits, head.ref, templates]);
  const fields = { ...start, ...readDraft(stored) };
  // Read when called: an Undo can be clicked long after this render.
  const current = () => useDraftsStore.getState().drafts[key]?.body ?? "";
  const change = (patch: Partial<Fields>) => setStored(patchDraft(current(), patch));

  const [tried, setTried] = useState(false);
  const titleError = tried && !fields.title.trim() ? "Give the pull request a title." : undefined;

  function submit(draft: boolean) {
    if (create.isPending || !canMutate) return;
    if (!fields.title.trim()) {
      setTried(true);
      document.getElementById(`${id}-title`)?.focus();
      return;
    }
    create.mutate(
      {
        ...fields,
        base,
        head,
        draft,
        milestone: fields.milestone?.number ?? null,
        sent: sentDraft(key, stored),
      },
      {
        onSuccess: ({ number }) =>
          void navigate({
            to: "/$owner/$repo/pull/$number",
            params: { owner, repo, number },
            replace: true,
          }),
      },
    );
  }

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== "Enter") return;
    if (e.metaKey || e.ctrlKey) {
      e.preventDefault();
      submit(false);
    } else if (e.target instanceof HTMLInputElement) {
      // Enter in the title shouldn't send a half-written pull request.
      e.preventDefault();
    }
  };

  const target = { owner, repo };
  const disabled = create.isPending || !canMutate;
  const allLabels = useRepoLabels(owner, repo).data;

  return (
    <form
      noValidate
      onKeyDown={onKeyDown}
      onSubmit={(e) => {
        e.preventDefault();
        submit(false);
      }}
      className="flex flex-col gap-6 @3xl/pane:flex-row @3xl/pane:gap-8"
    >
      <div className="flex min-w-0 flex-1 flex-col gap-5">
        <Field data-invalid={!!titleError || undefined}>
          <FieldLabel htmlFor={`${id}-title`}>Title</FieldLabel>
          <Input
            id={`${id}-title`}
            value={fields.title}
            maxLength={256}
            aria-required
            aria-invalid={!!titleError || undefined}
            aria-describedby={titleError && `${id}-title-error`}
            onChange={(e) => change({ title: e.target.value })}
          />
          {titleError && <FieldError id={`${id}-title-error`}>{titleError}</FieldError>}
        </Field>
        <Field>
          <div className="flex items-center justify-between gap-2">
            <FieldLabel htmlFor={`${id}-body`}>Description</FieldLabel>
            {templates.length > 1 && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button type="button" variant="ghost" size="xs">
                    Use a template
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  {templates.map((template) => (
                    <DropdownMenuItem
                      key={template.name}
                      onSelect={() => {
                        // Undefined if untouched, which Undo makes it again.
                        const { body } = readDraft(current());
                        change({ body: template.body });
                        toast(`Description replaced with ${template.name}`, {
                          action: {
                            label: "Undo",
                            onClick: () => {
                              // Nothing left to undo in one that was sent or discarded.
                              if (current()) change({ body });
                            },
                          },
                        });
                      }}
                    >
                      {template.name}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
          <ComposeBox
            id={`${id}-body`}
            owner={owner}
            repo={repo}
            value={fields.body}
            onChange={(body) => change({ body })}
            placeholder="What does this change, and why?"
            rows={12}
          />
        </Field>

        {head.owner && (
          <Field orientation="horizontal">
            <Checkbox
              id={`${id}-modify`}
              checked={fields.maintainerCanModify}
              onCheckedChange={(on) => change({ maintainerCanModify: on === true })}
            />
            <FieldLabel htmlFor={`${id}-modify`} className="font-normal">
              Let maintainers of {owner}/{repo} push to this branch
            </FieldLabel>
          </Field>
        )}

        {create.isError && (
          <p role="alert" className="text-ui text-destructive">
            Couldn't create the pull request. {describeError(create.error)}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" disabled={disabled} title={reason}>
            {create.isPending ? "Creating…" : "Create pull request"}
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={disabled}
            title={reason}
            onClick={() => submit(true)}
          >
            Create as draft
          </Button>
          {stored && !create.isPending && (
            <Button
              type="button"
              variant="ghost"
              className="ml-auto text-muted-foreground"
              onClick={() => {
                discard();
                setTried(false);
                toast("Changes discarded", {
                  action: { label: "Undo", onClick: () => setStored(stored) },
                });
              }}
            >
              Discard changes
            </Button>
          )}
        </div>
      </div>

      {canSet && (
        <aside aria-label="Pull request properties" className="w-full shrink-0 @3xl/pane:w-64">
          <Card variant="surface" className="gap-0 divide-y divide-border p-0">
            <Property
              title="Reviewers"
              empty="No one"
              picker={
                <ReviewersPicker
                  {...target}
                  author={me?.login}
                  reviewers={fields.reviewers}
                  teams={fields.teams}
                  onReviewer={(login, on) =>
                    change({ reviewers: toggled(fields.reviewers, login, on) })
                  }
                  onTeam={(team, on) =>
                    change({ teams: toggled(fields.teams, team, on, (t) => t.slug === team.slug) })
                  }
                />
              }
            >
              {fields.reviewers.length + fields.teams.length > 0 && (
                <>
                  {fields.reviewers.map((login) => (
                    <Person key={login} login={login} avatarUrl={reviewerAvatarForLogin(login)} />
                  ))}
                  {fields.teams.map((team) => (
                    <div key={team.slug} className="flex min-h-6 items-center gap-2 text-ui">
                      <Users className="size-3.5 text-muted-foreground" aria-hidden />
                      <span className="min-w-0 truncate">{team.name}</span>
                    </div>
                  ))}
                </>
              )}
            </Property>
            <Property
              title="Assignees"
              empty="No one"
              picker={
                <AssigneesPicker
                  {...target}
                  selected={fields.assignees}
                  onToggle={(login, on) =>
                    change({ assignees: toggled(fields.assignees, login, on) })
                  }
                />
              }
            >
              {fields.assignees.length > 0 &&
                fields.assignees.map((login) => (
                  <Person key={login} login={login} avatarUrl={reviewerAvatarForLogin(login)} />
                ))}
            </Property>
            <Property
              title="Labels"
              empty="None"
              picker={
                <LabelsPicker
                  {...target}
                  selected={fields.labels}
                  onToggle={(name, on) => change({ labels: toggled(fields.labels, name, on) })}
                />
              }
            >
              {fields.labels.length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {fields.labels.map((name) => (
                    <LabelPill
                      key={name}
                      size="sm"
                      label={
                        allLabels?.find((label) => label.name === name) ?? {
                          name,
                          color: "888888",
                          description: null,
                        }
                      }
                    />
                  ))}
                </div>
              )}
            </Property>
            <Property
              title="Milestone"
              empty="None"
              picker={
                <MilestonePicker
                  {...target}
                  selectedId={fields.milestone?.id}
                  onChange={(milestone) => change({ milestone })}
                />
              }
            >
              {fields.milestone && <span className="text-ui">{fields.milestone.title}</span>}
            </Property>
          </Card>
        </aside>
      )}
    </form>
  );
}
