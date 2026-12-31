import { Link, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, ExternalLink, Lock, Sparkles } from "lucide-react";
import { type ReactNode, useState } from "react";
import { toast } from "sonner";
import { EmptyState, ErrorState } from "@/app/components/PageState";
import { RefPicker } from "@/app/components/repo/RefPicker";
import { ReleaseSkeleton } from "@/app/components/repo/ReleaseCard";
import { Button } from "@/app/components/ui/button";
import { ComposeBox } from "@/app/components/ui/ComposeBox";
import { Container } from "@/app/components/ui/Container";
import { Checkbox } from "@/app/components/ui/checkbox";
import { ConfirmDialog } from "@/app/components/ui/confirm-dialog";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/app/components/ui/field";
import { Input } from "@/app/components/ui/input";
import { useDebouncedValue } from "@/app/hooks/useDebouncedValue";
import { useRepo } from "@/app/hooks/useRepo";
import { refNameProblem, useRefSearch } from "@/app/hooks/useRepoRefs";
import {
  type Release,
  useGenerateNotes,
  useLatestRelease,
  useRelease,
  useSaveRelease,
} from "@/app/hooks/useRepoReleases";
import { useCanMutate } from "@/app/lib/connectivity";
import { describeError, errorStatus } from "@/app/lib/github/errors";
import { draftKey, useDraft } from "@/app/stores/drafts";

type PageProps = { owner: string; repo: string };

export function NewReleasePage({ owner, repo, tag }: PageProps & { tag?: string }) {
  return (
    <WriteGate owner={owner} repo={repo} title="New release">
      <ReleaseForm owner={owner} repo={repo} initialTag={tag} />
    </WriteGate>
  );
}

export function EditReleasePage({ owner, repo, tag }: PageProps & { tag: string }) {
  const release = useRelease(owner, repo, tag);
  const latest = useLatestRelease(owner, repo);
  return (
    <WriteGate owner={owner} repo={repo} title="Edit release">
      {release.data && !latest.isPending ? (
        <ReleaseForm
          key={release.data.id}
          owner={owner}
          repo={repo}
          release={release.data}
          isLatest={latest.data?.id === release.data.id}
        />
      ) : release.isError ? (
        <ErrorState
          title={
            errorStatus(release.error) === 404
              ? `No release for ${tag}`
              : "Couldn't load this release"
          }
          error={release.error}
          onRetry={() => void release.refetch()}
          className="py-16"
        />
      ) : (
        <ReleaseSkeleton />
      )}
    </WriteGate>
  );
}

function WriteGate({
  owner,
  repo,
  title,
  children,
}: PageProps & { title: string; children: ReactNode }) {
  const { data, error, refetch } = useRepo(owner, repo);
  return (
    <Container className="flex max-w-4xl flex-col gap-4 py-6">
      <Button asChild size="sm" variant="ghost" className="-ml-2 self-start">
        <Link to="/$owner/$repo/releases" params={{ owner, repo }}>
          <ArrowLeft data-icon="inline-start" />
          Releases
        </Link>
      </Button>
      <h1 className="text-heading font-semibold">{title}</h1>
      {!data ? (
        error ? (
          <ErrorState
            title={`Couldn't open ${owner}/${repo}`}
            error={error}
            onRetry={() => void refetch()}
            className="py-16"
          />
        ) : (
          <ReleaseSkeleton />
        )
      ) : data.archived || !data.permissions?.push ? (
        <EmptyState
          icon={Lock}
          title={
            data.archived
              ? "This repository is archived"
              : "You can't write releases for this repository"
          }
          description={
            data.archived
              ? "Its releases can be read but not changed."
              : "Releases need write access. Ask an owner of the repository for it."
          }
          className="py-16"
        />
      ) : (
        children
      )}
    </Container>
  );
}

type Draft = {
  tag: string;
  target?: string;
  name: string;
  body: string;
  prerelease: boolean;
  latest: boolean;
};

function parseDraft(text: string): Draft | null {
  if (!text) return null;
  try {
    return JSON.parse(text) as Draft;
  } catch {
    return null;
  }
}

function ReleaseForm({
  owner,
  repo,
  release,
  initialTag,
  isLatest,
}: PageProps & { release?: Release; initialTag?: string; isLatest?: boolean }) {
  const defaultBranch = useRepo(owner, repo).data?.default_branch;
  const navigate = useNavigate();
  const { canMutate, reason } = useCanMutate();
  const saved: Draft = {
    tag: release?.tag_name ?? initialTag ?? "",
    target: release?.draft ? release.target_commitish : undefined,
    name: release?.name ?? "",
    body: release?.body ?? "",
    prerelease: release?.prerelease ?? false,
    latest: release && !release.draft ? !!isLatest : true,
  };
  // Kept on this device until it is saved, like any other unsent text.
  const [stored, store, discard] = useDraft(
    draftKey(`${owner}/${repo}/release/${release?.id ?? `new:${initialTag ?? ""}`}`, "edit"),
  );
  const draft = parseDraft(stored) ?? saved;
  const edited = !!parseDraft(stored) && JSON.stringify(draft) !== JSON.stringify(saved);
  const set = (next: Partial<Draft>) => store(JSON.stringify({ ...draft, ...next }));

  const save = useSaveRelease(owner, repo);
  const generate = useGenerateNotes(owner, repo);
  const [touched, setTouched] = useState(false);
  const [replacing, setReplacing] = useState(false);
  const tag = draft.tag.trim();
  const problem = refNameProblem(tag);
  const searched = useDebouncedValue(tag, 250);
  const matches = useRefSearch(owner, repo, "tag", searched, !!searched && !problem);
  const exists = searched === tag && matches.data ? matches.data.names.includes(tag) : undefined;
  const published = !!release && !release.draft;
  const target = draft.target ?? defaultBranch;

  async function submit(asDraft: boolean) {
    setTouched(true);
    if (problem) return;
    try {
      const result = await save.mutateAsync({
        id: release?.id,
        input: {
          tag_name: tag,
          ...(exists ? {} : { target_commitish: target }),
          name: draft.name.trim(),
          body: draft.body,
          draft: asDraft,
          prerelease: draft.prerelease,
          // Neither a draft nor a prerelease can be the latest.
          make_latest: draft.latest && !draft.prerelease && !asDraft ? "true" : "false",
        },
      });
      discard();
      toast.success(asDraft ? "Draft saved" : published ? "Release updated" : `Published ${tag}`);
      void navigate({
        to: "/$owner/$repo/releases/tag/$tag",
        params: { owner, repo, tag: result.tag_name },
        replace: true,
      });
    } catch {
      // Shown under the form, with everything still in place.
    }
  }

  async function writeNotes() {
    try {
      const notes = await generate.mutateAsync({
        tag_name: tag,
        ...(exists ? {} : { target_commitish: target }),
      });
      set({ body: notes.body, name: draft.name || notes.name });
    } catch (error) {
      toast.error("Couldn't write the notes", { description: describeError(error) });
    }
  }

  const busy = save.isPending;
  return (
    <form
      className="flex min-w-0 flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        void submit(false);
      }}
    >
      {edited && (
        <p className="flex flex-wrap items-center gap-2 text-ui text-muted-foreground">
          Unsaved changes are kept on this device.
          <Button type="button" size="xs" variant="ghost" onClick={discard}>
            Discard them
          </Button>
        </p>
      )}
      <FieldGroup>
        <Field data-invalid={touched && !!problem}>
          <FieldLabel htmlFor="release-tag">Tag</FieldLabel>
          <Input
            id="release-tag"
            value={draft.tag}
            onChange={(e) => set({ tag: e.target.value })}
            placeholder="v1.0.0"
            list="release-tags"
            autoComplete="off"
            spellCheck={false}
            aria-invalid={touched && !!problem}
            className="font-mono"
          />
          <datalist id="release-tags">
            {matches.data?.names.map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>
          {touched && problem ? (
            <FieldError>{problem}</FieldError>
          ) : (
            <FieldDescription>
              {published
                ? "Changing it points this release at another tag."
                : exists
                  ? "Uses this existing tag."
                  : exists === false
                    ? "A new tag, made when you publish."
                    : "Pick an existing tag or type a new one."}
            </FieldDescription>
          )}
        </Field>
        {tag && exists === false && (
          <Field>
            <FieldLabel>Make the tag at</FieldLabel>
            <RefPicker
              owner={owner}
              repo={repo}
              value={target}
              defaultBranch={defaultBranch}
              kinds={["branch"]}
              onChange={(ref) => set({ target: ref })}
              className="max-w-full self-start"
            />
          </Field>
        )}
        <Field>
          <FieldLabel htmlFor="release-title">Title</FieldLabel>
          <Input
            id="release-title"
            value={draft.name}
            onChange={(e) => set({ name: e.target.value })}
            placeholder={tag || "Release title"}
            autoComplete="off"
          />
        </Field>
        <Field>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <FieldLabel>Notes</FieldLabel>
            <Button
              type="button"
              size="xs"
              variant="secondary"
              disabled={!!problem || generate.isPending || !canMutate}
              title={reason ?? (problem ? "Enter a tag first" : undefined)}
              onClick={() => (draft.body.trim() ? setReplacing(true) : void writeNotes())}
            >
              <Sparkles data-icon="inline-start" />
              {generate.isPending ? "Writing…" : "Generate notes"}
            </Button>
          </div>
          <ComposeBox
            owner={owner}
            repo={repo}
            value={draft.body}
            onChange={(body) => set({ body })}
            placeholder="What changed in this release"
            rows={12}
          />
        </Field>
        <Field orientation="horizontal">
          <Checkbox
            id="release-prerelease"
            checked={draft.prerelease}
            onCheckedChange={(checked) => set({ prerelease: checked === true })}
          />
          <FieldContent>
            <FieldLabel htmlFor="release-prerelease">Prerelease</FieldLabel>
            <FieldDescription>Not ready for production.</FieldDescription>
          </FieldContent>
        </Field>
        <Field orientation="horizontal" data-disabled={draft.prerelease}>
          <Checkbox
            id="release-latest"
            checked={draft.latest && !draft.prerelease}
            disabled={draft.prerelease}
            onCheckedChange={(checked) => set({ latest: checked === true })}
          />
          <FieldContent>
            <FieldLabel htmlFor="release-latest">Latest release</FieldLabel>
            <FieldDescription>Shown first on the repository's page.</FieldDescription>
          </FieldContent>
        </Field>
      </FieldGroup>
      {save.isError && (
        <FieldError>
          {published ? "Couldn't save the release." : "Couldn't save this."}{" "}
          {describeError(save.error)}
        </FieldError>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" disabled={busy || !canMutate} title={reason}>
          {busy ? "Saving…" : published ? "Save changes" : "Publish release"}
        </Button>
        {!published && (
          <Button
            type="button"
            variant="secondary"
            disabled={busy || !canMutate}
            title={reason}
            onClick={() => void submit(true)}
          >
            Save draft
          </Button>
        )}
        {release && (
          <Button asChild variant="ghost" className="ml-auto">
            <a
              href={`https://github.com/${owner}/${repo}/releases/edit/${encodeURIComponent(release.tag_name)}`}
              target="_blank"
              rel="noreferrer"
            >
              Attach files on GitHub
              <ExternalLink data-icon="inline-end" />
            </a>
          </Button>
        )}
      </div>
      <ConfirmDialog
        open={replacing}
        onOpenChange={setReplacing}
        title="Replace the notes?"
        description="The generated notes take the place of what you have written."
        confirmLabel="Replace"
        onConfirm={writeNotes}
      />
    </form>
  );
}
