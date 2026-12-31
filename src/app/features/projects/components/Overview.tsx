/**
 * Overview (docs/design/projects.md §5.4, §5.5): one column with what the
 * project is, how far along it is, its README and its updates. Only
 * properties that have a value are listed; what's missing is one row of
 * "add" buttons.
 */
import { useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { CalendarDays, Pencil, Repeat2, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { GithubMarkdown } from "@/app/components/GithubMarkdown";
import { ErrorState } from "@/app/components/PageState";
import { RepoMark } from "@/app/components/shell/RepoMark";
import { Avatar } from "@/app/components/ui/avatar";
import { Button } from "@/app/components/ui/button";
import { ComposeBox } from "@/app/components/ui/ComposeBox";
import { Container } from "@/app/components/ui/Container";
import { Skeleton, SkeletonGroup } from "@/app/components/ui/skeleton";
import { ToggleGroup, ToggleGroupItem } from "@/app/components/ui/toggle-group";
import { ProfileLink } from "@/app/components/user/ProfileLink";
import { TipButton } from "@/app/features/pulls/components/TipButton";
import { formatRelativeTime } from "@/app/lib/time";
import { useDraft } from "@/app/stores/drafts";
import { deleteStatusUpdate, editStatusUpdate, postStatusUpdate } from "../data/api";
import { errorText, explain } from "../data/errors";
import { patchMeta } from "../data/mutations";
import { projectKeys, useStatusUpdates } from "../data/queries";
import type { Health, Item, ProjectMeta, StatusUpdate } from "../data/types";
import { iterationPhase, optionColorVar, type ProjectSchema, statusKind } from "../model/schema";
import { DatePicker, fmtDate } from "./fields";
import { ProjectStatusIcon } from "./glyphs";
import { AddButton, PropertyRow } from "./ItemProperties";
import { HEALTH, HealthPill } from "./ProjectHeader";
import { useConfirm } from "./ProjectStates";

export function Overview({
  meta,
  schema,
  items,
  activeCount,
  itemsFailed,
  canEdit,
  onUpdateProject,
  onSettings,
}: {
  meta: ProjectMeta;
  schema: ProjectSchema;
  items: Item[];
  /** Matches the toolbar's Active count; undefined while items stream. */
  activeCount: number | undefined;
  itemsFailed: boolean;
  canEdit: boolean;
  /** Rejects when GitHub refuses the change. */
  onUpdateProject: (patch: { readme?: string }) => Promise<unknown>;
  onSettings: () => void;
}) {
  const [readmeOpen, setReadmeOpen] = useState(false);
  const [updateOpen, setUpdateOpen] = useState(false);
  const latest = meta.latestUpdate;
  const hasReadme = !!meta.readme?.trim();
  return (
    <Container className="pt-6 pb-24">
      <div className="mx-auto flex max-w-[45rem] flex-col gap-8">
        <div className="flex flex-col gap-4">
          {meta.shortDescription && (
            <p className="text-body-lg text-foreground">{meta.shortDescription}</p>
          )}
          <div className="flex flex-col">
            {latest?.status && (
              <PropertyRow label="Health">
                <HealthPill update={{ ...latest, targetDate: null }} className="h-5" />
              </PropertyRow>
            )}
            {(latest?.startDate || latest?.targetDate) && (
              <PropertyRow label={latest.startDate ? "Dates" : "Target"}>
                <span className="tabular-nums">
                  {[latest.startDate, latest.targetDate]
                    .map((d) => d && fmtDate(d, true))
                    .filter(Boolean)
                    .join(" – ")}
                  {!latest.targetDate && " onwards"}
                </span>
              </PropertyRow>
            )}
            <PropertyRow label="Items">
              <span className="tabular-nums">
                {activeCount == null ? (
                  <span className="text-muted-foreground">
                    {itemsFailed ? "Couldn't load" : "Counting…"}
                  </span>
                ) : (
                  `${activeCount.toLocaleString()} active`
                )}
                {!!meta.archivedCount && (
                  <span className="text-muted-foreground">
                    , {meta.archivedCount.toLocaleString()} archived
                  </span>
                )}
              </span>
            </PropertyRow>
            <PropertyRow label="Visibility">{meta.public ? "Public" : "Private"}</PropertyRow>
            {meta.linkedRepositories.length > 0 && (
              <PropertyRow
                label={meta.linkedRepositories.length === 1 ? "Repository" : "Repositories"}
              >
                <span className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
                  {meta.linkedRepositories.map((r) => (
                    <Link
                      key={r.id}
                      to="/$owner/$repo"
                      params={{ owner: r.nameWithOwner.split("/")[0]!, repo: r.name }}
                      className="inline-flex min-w-0 items-center gap-1.5 rounded-sm outline-none hover:underline focus-visible:ring-1 focus-visible:ring-ring"
                    >
                      <RepoMark repo={r.nameWithOwner} size="sm" />
                      <span className="truncate">{r.nameWithOwner}</span>
                    </Link>
                  ))}
                </span>
              </PropertyRow>
            )}
          </div>
          {canEdit && (
            <div className="-ml-2 flex flex-wrap items-center gap-1">
              {!updateOpen && <AddButton onClick={() => setUpdateOpen(true)}>Update</AddButton>}
              {!hasReadme && !readmeOpen && (
                <AddButton onClick={() => setReadmeOpen(true)}>README</AddButton>
              )}
              {!meta.shortDescription && <AddButton onClick={onSettings}>Description</AddButton>}
              {!meta.linkedRepositories.length && (
                <AddButton onClick={onSettings}>Repository</AddButton>
              )}
            </div>
          )}
        </div>
        {updateOpen && canEdit && (
          <UpdateComposer meta={meta} previous={latest} onClose={() => setUpdateOpen(false)} />
        )}
        {!(itemsFailed && activeCount == null) && (
          <Progress schema={schema} items={items} loading={activeCount == null} />
        )}
        {(hasReadme || readmeOpen) && (
          <Readme
            meta={meta}
            canEdit={canEdit}
            editing={readmeOpen}
            onEditing={setReadmeOpen}
            onSave={(readme) => onUpdateProject({ readme })}
          />
        )}
        <Updates meta={meta} canEdit={canEdit} />
      </div>
    </Container>
  );
}

const metaKeyOf = (meta: ProjectMeta) =>
  projectKeys.meta(
    meta.owner.__typename === "Organization" ? "orgs" : "users",
    meta.owner.login,
    meta.number,
  );

function Readme({
  meta,
  canEdit,
  editing,
  onEditing,
  onSave,
}: {
  meta: ProjectMeta;
  canEdit: boolean;
  editing: boolean;
  onEditing: (open: boolean) => void;
  onSave: (readme: string) => Promise<unknown>;
}) {
  const [draft, setDraft, discard] = useDraft(`projects/${meta.id}#readme`);
  // Null until the first keystroke, so clearing the box isn't undone by the fallback.
  const [text, setText] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const value = text ?? (draft || (meta.readme ?? ""));
  const close = () => {
    discard();
    setText(null);
    onEditing(false);
  };
  if (editing && canEdit)
    return (
      <section aria-label="README" className="flex flex-col gap-3">
        <h2 className="text-ui font-medium">README</h2>
        <ComposeBox
          owner={meta.linkedRepositories[0]?.nameWithOwner.split("/")[0] ?? meta.owner.login}
          repo={meta.linkedRepositories[0]?.name ?? ""}
          value={value}
          onChange={(next) => {
            setText(next);
            setDraft(next);
          }}
          autoFocus
          rows={10}
          submitLabel="Save README"
          submitPending={saving}
          onCancel={close}
          onSubmit={async () => {
            setSaving(true);
            try {
              await onSave(value);
              close();
            } catch (e) {
              toast.error(errorText(e, "Couldn't save the README"));
            } finally {
              setSaving(false);
            }
          }}
        />
      </section>
    );
  return (
    <section aria-label="README" className="group/readme flex flex-col gap-2">
      <div className="flex h-6 items-center justify-between">
        <h2 className="text-ui font-medium">README</h2>
        {canEdit && (
          <TipButton
            icon={Pencil}
            label="Edit README"
            className="text-muted-foreground opacity-0 transition-opacity duration-120 group-hover/readme:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100"
            onClick={() => onEditing(true)}
          />
        )}
      </div>
      <div className="readme-prose max-w-none text-body">
        <GithubMarkdown>{meta.readme ?? ""}</GithubMarkdown>
      </div>
    </section>
  );
}

function Progress({
  schema,
  items,
  loading,
}: {
  schema: ProjectSchema;
  items: Item[];
  /** Shares of a half-loaded list would be wrong, so they wait for all of it. */
  loading: boolean;
}) {
  const status = schema.status;
  const segments = useMemo(() => {
    if (!status) return [];
    const counts = new Map<string, number>();
    let none = 0;
    for (const i of items) {
      const v = i.values[status.id];
      if (v?.kind === "option") counts.set(v.optionId, (counts.get(v.optionId) ?? 0) + 1);
      else none++;
    }
    const segs = (status.options ?? []).map((o) => ({
      id: o.id,
      name: o.name,
      color: o.color,
      count: counts.get(o.id) ?? 0,
    }));
    return none
      ? [
          {
            id: undefined as string | undefined,
            name: `No ${status.name}`,
            color: "GRAY" as const,
            count: none,
          },
          ...segs,
        ]
      : segs;
  }, [status, items]);
  const total = items.length;
  const done = status
    ? items.filter((i) => {
        const v = i.values[status.id];
        return statusKind(status, v?.kind === "option" ? v.optionId : undefined).kind === "done";
      }).length
    : items.filter((i) => i.content.state === "CLOSED" || i.content.state === "MERGED").length;
  const iter = schema.iteration;
  const iterations = useMemo(() => {
    if (!iter) return [];
    return (iter.configuration?.iterations ?? [])
      .map((it) => ({ it, phase: iterationPhase(iter, it.id) }))
      .filter((x) => x.phase === "current" || x.phase === "next")
      .map(({ it, phase }) => {
        const members = items.filter((i) => {
          const v = i.values[iter.id];
          return v?.kind === "iteration" && v.iterationId === it.id;
        });
        const finished = status
          ? members.filter((i) => {
              const v = i.values[status.id];
              return (
                statusKind(status, v?.kind === "option" ? v.optionId : undefined).kind === "done"
              );
            }).length
          : 0;
        const pts = schema.sum
          ? members.reduce(
              (s, i) =>
                s +
                (i.values[schema.sum!.id]?.kind === "number"
                  ? (i.values[schema.sum!.id] as { number: number }).number
                  : 0),
              0,
            )
          : null;
        return { it, phase, total: members.length, finished, pts };
      });
  }, [iter, items, status, schema.sum]);
  if (loading)
    return (
      <SkeletonGroup className="flex flex-col gap-3" label="Loading progress">
        <Skeleton className="h-4 w-40" />
        <Skeleton className="h-2 w-full" />
        <Skeleton className="h-4 w-64" />
      </SkeletonGroup>
    );
  if (!total) return null;
  return (
    <section aria-label="Progress" className="flex flex-col gap-3">
      <div className="flex items-baseline gap-2">
        <h2 className="text-ui font-medium">Progress</h2>
        <span className="text-caption tabular-nums text-muted-foreground">
          {done} of {total} done · {Math.round((done / total) * 100)}%
        </span>
      </div>
      {segments.length > 0 && (
        <>
          <div
            className="flex h-2 w-full gap-0.5 overflow-hidden rounded-full"
            role="img"
            aria-label={segments.map((s) => `${s.name} ${s.count}`).join(", ")}
          >
            {segments
              .filter((s) => s.count)
              .map((s) => (
                <span
                  key={s.id ?? "none"}
                  className="h-full first:rounded-l-full last:rounded-r-full"
                  style={{
                    flexGrow: s.count,
                    backgroundColor: s.id ? optionColorVar(s.color) : "var(--color-fg-faint)",
                    opacity: s.id ? 1 : 0.5,
                  }}
                />
              ))}
          </div>
          <ul className="flex flex-wrap gap-x-4 gap-y-1.5">
            {segments
              .filter((s) => s.count)
              .map((s) => (
                <li
                  key={s.id ?? "none"}
                  className="flex items-center gap-1.5 text-caption tabular-nums text-muted-foreground"
                >
                  {status && <ProjectStatusIcon field={status} optionId={s.id} />}
                  <span className="text-foreground">{s.name}</span>
                  {s.count} · {Math.round((s.count / total) * 100)}%
                </li>
              ))}
          </ul>
        </>
      )}
      {iterations.map(({ it, phase, total: t, finished, pts }) => (
        <div key={it.id} className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <Repeat2 className="size-3.5 shrink-0 text-(--color-fg-faint)" aria-hidden />
          <span className="text-ui font-medium">
            {phase === "current" ? "Current" : "Next"} · {it.title}
          </span>
          <span className="text-caption text-muted-foreground">
            <CalendarDays className="mr-1 inline size-3" aria-hidden />
            {fmtDate(it.startDate)} –{" "}
            {fmtDate(
              new Date(
                Date.parse(`${it.startDate}T00:00:00Z`) + (it.duration - 1) * 86_400_000,
              ).toISOString(),
            )}
          </span>
          <span className="ml-auto text-caption tabular-nums text-muted-foreground">
            {finished}/{t} done
            {pts != null && pts > 0 ? ` · ${pts} ${schema.sum?.name.toLowerCase() ?? ""}` : ""}
          </span>
        </div>
      ))}
    </section>
  );
}

const HEALTHS: Health[] = ["ON_TRACK", "AT_RISK", "OFF_TRACK", "COMPLETE", "INACTIVE"];

/** Writes a new update, or edits `editing`. Text survives a failed save and a closed tab. */
function UpdateComposer({
  meta,
  editing,
  previous,
  onClose,
}: {
  meta: ProjectMeta;
  editing?: StatusUpdate;
  /** A new update starts from the last one's dates, as GitHub's does. */
  previous?: StatusUpdate | null;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const from = editing ?? previous;
  const [health, setHealth] = useState<Health | null>(editing ? editing.status : "ON_TRACK");
  const [start, setStart] = useState<string | null>(from?.startDate ?? null);
  const [target, setTarget] = useState<string | null>(from?.targetDate ?? null);
  const [draft, setDraft, discard] = useDraft(`projects/${meta.id}#update-${editing?.id ?? "new"}`);
  const [text, setText] = useState<string | null>(null);
  const body = text ?? (draft || (editing?.body ?? ""));
  const [saving, setSaving] = useState(false);
  const backwards = !!start && !!target && target < start;
  const save = async () => {
    setSaving(true);
    try {
      const input = { body, status: health, startDate: start, targetDate: target };
      const u = editing
        ? await editStatusUpdate(editing.id, input)
        : await postStatusUpdate({ projectId: meta.id, ...input });
      qc.setQueryData<StatusUpdate[]>(projectKeys.updates(meta.id), (prev) =>
        editing ? prev?.map((x) => (x.id === u.id ? u : x)) : prev && [u, ...prev],
      );
      patchMeta(qc, metaKeyOf(meta), (m) => ({
        ...m,
        latestUpdate: !editing || m.latestUpdate?.id === u.id ? u : m.latestUpdate,
      }));
      discard();
      onClose();
    } catch (e) {
      toast.error(errorText(e, editing ? "Couldn't save the update" : "Couldn't post the update"));
    } finally {
      setSaving(false);
    }
  };
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <ToggleGroup
          type="single"
          size="sm"
          variant="outline"
          value={health ?? ""}
          onValueChange={(v) => setHealth((v || null) as Health | null)}
          aria-label="Health"
          className="flex-wrap"
        >
          {HEALTHS.map((h) => (
            <ToggleGroupItem key={h} value={h} className="gap-1.5">
              <span
                aria-hidden
                className="size-1.5 rounded-full"
                style={{ backgroundColor: HEALTH[h].tone }}
              />
              {HEALTH[h].label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <DatePicker
          label="Start date"
          value={start}
          onChange={setStart}
          trigger={
            <Button variant="ghost" size="sm" className="tabular-nums text-muted-foreground">
              <CalendarDays data-icon="inline-start" />
              {start ? `Starts ${fmtDate(start)}` : "Start date"}
            </Button>
          }
        />
        <DatePicker
          label="Target date"
          value={target}
          onChange={setTarget}
          trigger={
            <Button variant="ghost" size="sm" className="tabular-nums text-muted-foreground">
              <CalendarDays data-icon="inline-start" />
              {target ? `Target ${fmtDate(target)}` : "Target date"}
            </Button>
          }
        />
      </div>
      {backwards && (
        <p role="alert" className="text-caption text-destructive">
          The target date is before the start date.
        </p>
      )}
      <ComposeBox
        owner={meta.owner.login}
        repo={meta.linkedRepositories[0]?.name ?? ""}
        value={body}
        onChange={(next) => {
          setText(next);
          setDraft(next);
        }}
        autoFocus
        rows={5}
        placeholder="What changed, what's next, what's blocked?"
        submitLabel={editing ? "Save update" : "Post update"}
        submitDisabled={!body.trim() || backwards}
        submitPending={saving}
        onCancel={() => {
          discard();
          onClose();
        }}
        onSubmit={() => void save()}
      />
    </div>
  );
}

function Updates({ meta, canEdit }: { meta: ProjectMeta; canEdit: boolean }) {
  const qc = useQueryClient();
  const updates = useStatusUpdates(meta.id);
  const [editing, setEditing] = useState<string | null>(null);
  const { confirm, dialog } = useConfirm();
  const remove = async (u: StatusUpdate) => {
    await deleteStatusUpdate(u.id);
    const key = projectKeys.updates(meta.id);
    qc.setQueryData<StatusUpdate[]>(key, (prev) => prev?.filter((x) => x.id !== u.id));
    // The project's health and dates come from whichever update is newest now.
    const next = qc.getQueryData<StatusUpdate[]>(key)?.[0] ?? null;
    patchMeta(qc, metaKeyOf(meta), (m) =>
      m.latestUpdate?.id === u.id ? { ...m, latestUpdate: next } : m,
    );
  };
  // Nothing posted: the "Update" button above already says how to start.
  if (updates.isSuccess && !updates.data.length) return null;
  if (updates.isPending && !meta.latestUpdate) return null;
  return (
    <section aria-label="Updates" className="flex flex-col gap-4">
      <h2 className="text-ui font-medium">Updates</h2>
      {updates.isPending ? (
        <SkeletonGroup className="flex flex-col gap-2" label="Loading updates">
          <Skeleton className="h-4 w-40" />
          <Skeleton className="h-16 w-full" />
        </SkeletonGroup>
      ) : updates.isError ? (
        <ErrorState
          title="Couldn't load the updates"
          error={new Error(explain(updates.error))}
          onRetry={() => updates.refetch()}
        />
      ) : (
        <ol className="flex flex-col gap-6">
          {updates.data.map((u) =>
            editing === u.id ? (
              <li key={u.id}>
                <UpdateComposer meta={meta} editing={u} onClose={() => setEditing(null)} />
              </li>
            ) : (
              <li key={u.id} className="group/update flex flex-col gap-1.5">
                <div className="flex min-h-6 flex-wrap items-center gap-x-2 text-caption text-muted-foreground">
                  {u.creator ? (
                    <ProfileLink
                      login={u.creator.login}
                      className="inline-flex items-center gap-2 text-ui font-medium text-foreground"
                    >
                      <Avatar login={u.creator.login} avatarUrl={u.creator.avatarUrl} size="sm" />
                      {u.creator.login}
                    </ProfileLink>
                  ) : (
                    <span className="text-ui font-medium text-foreground">Deleted user</span>
                  )}
                  <span>{formatRelativeTime(u.createdAt)}</span>
                  <HealthPill update={u} className="h-6" />
                  {canEdit && (
                    <span className="ml-auto flex opacity-0 transition-opacity duration-120 group-hover/update:opacity-100 focus-within:opacity-100 [@media(hover:none)]:opacity-100">
                      <TipButton
                        icon={Pencil}
                        label="Edit update"
                        onClick={() => setEditing(u.id)}
                      />
                      <TipButton
                        icon={Trash2}
                        label="Delete update"
                        onClick={() =>
                          confirm({
                            title: "Delete this update?",
                            body: "It's removed from the project for everyone. This can't be undone.",
                            action: "Delete update",
                            destructive: true,
                            run: () => remove(u),
                          })
                        }
                      />
                    </span>
                  )}
                </div>
                <div className="readme-prose max-w-none pl-7 text-body">
                  <GithubMarkdown>{u.body}</GithubMarkdown>
                </div>
              </li>
            ),
          )}
        </ol>
      )}
      {dialog}
    </section>
  );
}
