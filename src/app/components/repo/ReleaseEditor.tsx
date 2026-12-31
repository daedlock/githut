import { Link, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, ExternalLink, Lock, Sparkles } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { EmptyState, ErrorState } from "@/app/components/PageState";
import { RefPicker } from "@/app/components/repo/RefPicker";
import { ReleaseSkeleton } from "@/app/components/repo/ReleaseCard";
import {
  originOf,
  type ReleaseFields,
  readReleaseDraft,
  releaseInput,
} from "@/app/components/repo/releaseDraft";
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
  releaseChanged,
  releaseSnapshot,
  useGenerateNotes,
  useLatestRelease,
  useRelease,
  useSaveRelease,
} from "@/app/hooks/useRepoReleases";
import { useCanMutate } from "@/app/lib/connectivity";
import { describeError, errorStatus } from "@/app/lib/github/errors";
import { draftKey, useDraft, useDraftsStore } from "@/app/stores/drafts";

type PageProps = { owner: string; repo: string };

export function NewReleasePage({ owner, repo, tag }: PageProps & { tag?: string }) {
  return (
    <WriteGate owner={owner} repo={repo} title="New release">
      <ReleaseForm owner={owner} repo={repo} initialTag={tag} />
    </WriteGate>
  );
}

export function EditReleasePage({
  owner,
  repo,
  tag,
  id,
}: PageProps & { tag: string; id?: number }) {
  const release = useRelease(owner, repo, tag, id);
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
  const saved = originOf(release, { tag: initialTag, isLatest });
  // Kept on this device until it is saved, like any other unsent text.
  const key = draftKey(
    `${owner}/${repo}/release/${release?.id ?? `new:${initialTag ?? ""}`}`,
    "edit",
  );
  const [stored, store, discard] = useDraft(key);
  const { fields: draft, origin, edited } = readReleaseDraft(stored, saved);
  /** The draft as it is now, for work that began in an earlier render. */
  const latestDraft = () =>
    readReleaseDraft(useDraftsStore.getState().drafts[key]?.body ?? "", saved);
  const set = (next: Partial<ReleaseFields>) => {
    const now = latestDraft();
    store(JSON.stringify({ ...now.fields, ...next, origin: now.origin }));
  };
  const moved =
    !!release && !!origin.release && releaseChanged(origin.release, releaseSnapshot(release));

  const save = useSaveRelease(owner, repo);
  const generate = useGenerateNotes(owner, repo);
  const [touched, setTouched] = useState(false);
  const [replacing, setReplacing] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  /** Generated notes that would overwrite something typed while they were made. */
  const [held, setHeld] = useState<{ name: string; body: string } | null>(null);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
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
        input: releaseInput(draft, origin, { asDraft, tagExists: exists, target }),
        original: origin.release,
      });
      discard();
      toast.success(asDraft ? "Draft saved" : published ? "Release updated" : `Published ${tag}`);
      void navigate({
        to: "/$owner/$repo/releases/tag/$tag",
        params: { owner, repo, tag: result.tag_name },
        search: { id: result.draft ? result.id : undefined },
        replace: true,
      });
    } catch {
      // Shown under the form, with everything still in place.
    }
  }

  const putNotes = (notes: { name: string; body: string }) =>
    set({ body: notes.body, name: latestDraft().fields.name || notes.name });

  async function writeNotes() {
    const before = latestDraft().fields;
    try {
      const notes = await generate.mutateAsync({
        tag_name: tag,
        ...(exists ? {} : { target_commitish: target }),
      });
      if (!mounted.current) return;
      const now = latestDraft().fields;
      if (now.body === before.body && now.tag === before.tag) putNotes(notes);
      else setHeld(notes);
    } catch (error) {
      toast.error("Couldn't write the notes", { description: describeError(error) });
    }
  }

  const busy = save.isPending || generate.isPending;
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
          <Button type="button" size="xs" variant="ghost" onClick={() => setDiscarding(true)}>
            Discard them
          </Button>
        </p>
      )}
      {moved && (
        <div
          role="status"
          className="flex flex-wrap items-center gap-2 rounded-md border border-border bg-muted px-3 py-2 text-ui"
        >
          <p className="min-w-0 flex-1 basis-60">
            Someone else changed this release after you began. Discard your changes to see theirs,
            or keep yours to replace theirs when you save.
          </p>
          <Button
            type="button"
            size="xs"
            variant="secondary"
            onClick={() => {
              save.reset();
              store(JSON.stringify({ ...latestDraft().fields, origin: saved }));
            }}
          >
            Keep mine
          </Button>
        </div>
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
              className="w-fit! max-w-full self-start"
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
              disabled={!!problem || busy || !canMutate}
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
          {save.isPending ? "Saving…" : published ? "Save changes" : "Publish release"}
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
              // GitHub gives a draft a link of its own, whatever its tag.
              href={release.html_url.replace("/releases/tag/", "/releases/edit/")}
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
      <ConfirmDialog
        open={!!held}
        onOpenChange={(open) => !open && setHeld(null)}
        title="Replace what you wrote?"
        description="You changed the release while the notes were being generated. Replacing puts them where your text is now."
        confirmLabel="Replace"
        cancelLabel="Keep mine"
        onConfirm={() => held && putNotes(held)}
      />
      <ConfirmDialog
        open={discarding}
        onOpenChange={setDiscarding}
        title="Discard your changes?"
        description="What you wrote here is gone for good."
        confirmLabel="Discard"
        destructive
        onConfirm={() => {
          save.reset();
          discard();
        }}
      />
    </form>
  );
}
