/**
 * Overview (docs/design/projects.md §5.4, §5.5): README, progress from the
 * items already loaded, project updates, and a details rail.
 */
import { useQueryClient } from "@tanstack/react-query";
import {
  CalendarDays,
  FolderGit2,
  Pencil,
  Repeat2,
  Settings2,
  SquareKanban,
  Trash2,
} from "lucide-react";
import { useMemo, useState } from "react";
import { GithubMarkdown } from "@/app/components/GithubMarkdown";
import { RepoMark } from "@/app/components/shell/RepoMark";
import { Avatar } from "@/app/components/ui/avatar";
import { Button } from "@/app/components/ui/button";
import { ComposeBox } from "@/app/components/ui/ComposeBox";
import { Container } from "@/app/components/ui/Container";
import { Card } from "@/app/components/ui/card";
import { SectionEmpty, SectionHeader } from "@/app/components/ui/SectionHeader";
import { Skeleton, SkeletonGroup } from "@/app/components/ui/skeleton";
import { ToggleGroup, ToggleGroupItem } from "@/app/components/ui/toggle-group";
import { cn } from "@/app/lib/cn";
import { formatRelativeTime } from "@/app/lib/time";
import { deleteStatusUpdate, postStatusUpdate } from "../data/api";
import { patchMeta } from "../data/mutations";
import { projectKeys, useStatusUpdates } from "../data/queries";
import type { Health, Item, ProjectMeta, StatusUpdate } from "../data/types";
import { iterationPhase, optionColorVar, type ProjectSchema, statusKind } from "../model/schema";
import { DatePicker, fmtDate } from "./fields";
import { ProjectStatusIcon } from "./glyphs";
import { PropertyRow } from "./ItemPanel";
import { HEALTH, HealthPill } from "./ProjectHeader";

export function Overview({
  meta,
  schema,
  items,
  activeCount,
  canEdit,
  onUpdateProject,
  onSettings,
}: {
  meta: ProjectMeta;
  schema: ProjectSchema;
  items: Item[];
  /** Matches the toolbar's Active count; undefined while items stream. */
  activeCount: number | undefined;
  canEdit: boolean;
  onUpdateProject: (patch: { readme?: string }) => Promise<void> | void;
  onSettings: () => void;
}) {
  return (
    <Container className="pt-4 pb-24">
      <div className="flex flex-col gap-8 @5xl/page:flex-row">
        <div className="flex min-w-0 max-w-[72ch] flex-1 flex-col gap-8">
          <Readme meta={meta} canEdit={canEdit} onSave={(readme) => onUpdateProject({ readme })} />
          <Progress schema={schema} items={items} />
          <Updates meta={meta} canEdit={canEdit} />
        </div>
        <aside className="flex w-full shrink-0 flex-col gap-3 @5xl/page:ml-auto @5xl/page:w-72">
          <Card variant="surface" className="flex flex-col gap-1 p-3">
            <SectionHeader icon={<SquareKanban className="size-3" />} title="Details" />
            <div className="mt-1 flex flex-col">
              <PropertyRow label="Health">
                {meta.latestUpdate?.status ? (
                  <HealthPill update={meta.latestUpdate} />
                ) : (
                  <span className="text-ui text-muted-foreground">No updates</span>
                )}
              </PropertyRow>
              <PropertyRow label="Start">
                <span className="text-ui tabular-nums">
                  {meta.latestUpdate?.startDate ? fmtDate(meta.latestUpdate.startDate, true) : "—"}
                </span>
              </PropertyRow>
              <PropertyRow label="Target">
                <span className="text-ui tabular-nums">
                  {meta.latestUpdate?.targetDate
                    ? fmtDate(meta.latestUpdate.targetDate, true)
                    : "—"}
                </span>
              </PropertyRow>
              <PropertyRow label="Visibility">
                <span className="text-ui">{meta.public ? "Public" : "Private"}</span>
              </PropertyRow>
              <PropertyRow label="Active items">
                <span className="text-ui tabular-nums">
                  {activeCount != null ? activeCount.toLocaleString() : "—"}
                </span>
              </PropertyRow>
              {!!meta.archivedCount && (
                <PropertyRow label="Archived">
                  <span className="text-ui tabular-nums">
                    {meta.archivedCount.toLocaleString()}
                  </span>
                </PropertyRow>
              )}
            </div>
          </Card>
          <Card variant="surface" className="flex flex-col gap-2 p-3">
            <SectionHeader icon={<FolderGit2 className="size-3" />} title="Repositories" />
            {meta.linkedRepositories.length ? (
              meta.linkedRepositories.map((r) => (
                <div key={r.id} className="flex h-7 items-center gap-2 text-ui">
                  <RepoMark repo={r.nameWithOwner} size="sm" />
                  <span className="truncate">{r.nameWithOwner}</span>
                </div>
              ))
            ) : (
              <SectionEmpty>No linked repositories.</SectionEmpty>
            )}
          </Card>
          <Card variant="surface" className="flex flex-col gap-2 p-3">
            <SectionHeader
              icon={<Settings2 className="size-3" />}
              title="Fields"
              picker={
                <Button variant="link" size="xs" className="h-auto px-0" onClick={onSettings}>
                  Manage
                </Button>
              }
            />
            <span className="text-ui text-muted-foreground">
              {schema.custom.length} custom field{schema.custom.length === 1 ? "" : "s"} ·{" "}
              {meta.views.length} view{meta.views.length === 1 ? "" : "s"}
            </span>
          </Card>
        </aside>
      </div>
    </Container>
  );
}

function Readme({
  meta,
  canEdit,
  onSave,
}: {
  meta: ProjectMeta;
  canEdit: boolean;
  onSave: (readme: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const owner = meta.linkedRepositories[0]?.nameWithOwner.split("/")[0] ?? meta.owner.login;
  const repo = meta.linkedRepositories[0]?.name ?? "";
  if (editing)
    return (
      <ComposeBox
        owner={owner}
        repo={repo}
        value={draft}
        onChange={setDraft}
        autoFocus
        rows={10}
        submitLabel="Save README"
        onCancel={() => setEditing(false)}
        onSubmit={() => {
          onSave(draft);
          setEditing(false);
        }}
      />
    );
  return (
    <section aria-label="README" className="group/readme relative">
      {meta.readme?.trim() ? (
        <div className="readme-prose max-w-none text-body">
          <GithubMarkdown>{meta.readme}</GithubMarkdown>
        </div>
      ) : canEdit ? (
        <Button
          variant="link"
          size="sm"
          className="px-0"
          onClick={() => {
            setDraft("");
            setEditing(true);
          }}
        >
          Add a README
        </Button>
      ) : (
        <p className="text-body text-muted-foreground">This project has no README.</p>
      )}
      {canEdit && meta.readme?.trim() && (
        <span className="absolute -top-1 right-0 opacity-0 transition-opacity duration-120 group-hover/readme:opacity-100 focus-within:opacity-100 [@media(hover:none)]:opacity-100">
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label="Edit README"
            onClick={() => {
              setDraft(meta.readme ?? "");
              setEditing(true);
            }}
          >
            <Pencil />
          </Button>
        </span>
      )}
    </section>
  );
}

function Progress({ schema, items }: { schema: ProjectSchema; items: Item[] }) {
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
  if (!total) return null;
  return (
    <section aria-label="Progress" className="flex flex-col gap-3">
      <div className="flex items-baseline gap-2">
        <h2 className="text-title font-medium">Progress</h2>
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
            {segments.map((s) => (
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
        <div key={it.id} className="flex items-center gap-3 rounded-lg bg-muted/60 px-3 py-2">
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
            {finished}/{t} done{pts != null && pts > 0 ? ` · ${pts} pts` : ""}
          </span>
        </div>
      ))}
    </section>
  );
}

const HEALTHS: Health[] = ["ON_TRACK", "AT_RISK", "OFF_TRACK", "COMPLETE", "INACTIVE"];

function Updates({ meta, canEdit }: { meta: ProjectMeta; canEdit: boolean }) {
  const qc = useQueryClient();
  const updates = useStatusUpdates(meta.id);
  const [open, setOpen] = useState(false);
  const [health, setHealth] = useState<Health>("ON_TRACK");
  const [start, setStart] = useState<string | null>(meta.latestUpdate?.startDate ?? null);
  const [target, setTarget] = useState<string | null>(meta.latestUpdate?.targetDate ?? null);
  const [body, setBody] = useState("");
  const [posting, setPosting] = useState(false);
  const metaKey = projectKeys.meta(
    meta.owner.__typename === "Organization" ? "orgs" : "users",
    meta.owner.login,
    meta.number,
  );
  const post = async () => {
    setPosting(true);
    try {
      const u = await postStatusUpdate({
        projectId: meta.id,
        body,
        status: health,
        startDate: start,
        targetDate: target,
      });
      qc.setQueryData<StatusUpdate[]>(projectKeys.updates(meta.id), (prev) => [u, ...(prev ?? [])]);
      patchMeta(qc, metaKey, (m) => ({ ...m, latestUpdate: u }));
      setBody("");
      setOpen(false);
    } finally {
      setPosting(false);
    }
  };
  return (
    <section aria-label="Updates" className="flex flex-col gap-3">
      <h2 className="text-title font-medium">Updates</h2>
      {canEdit &&
        (open ? (
          <div className="flex flex-col gap-3 rounded-lg bg-muted/60 p-3">
            <div className="flex flex-wrap items-center gap-2">
              <ToggleGroup
                type="single"
                size="sm"
                variant="outline"
                value={health}
                onValueChange={(v) => v && setHealth(v as Health)}
                aria-label="Health"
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
                  <Button variant="ghost" size="sm" className="tabular-nums">
                    Start {start ? fmtDate(start) : "—"}
                  </Button>
                }
              />
              <DatePicker
                label="Target date"
                value={target}
                onChange={setTarget}
                trigger={
                  <Button variant="ghost" size="sm" className="tabular-nums">
                    Target {target ? fmtDate(target) : "—"}
                  </Button>
                }
              />
            </div>
            <ComposeBox
              owner={meta.owner.login}
              repo={meta.linkedRepositories[0]?.name ?? ""}
              value={body}
              onChange={setBody}
              autoFocus
              rows={5}
              placeholder="What changed, what's next, what's blocked?"
              submitLabel="Post update"
              submitDisabled={!body.trim()}
              submitPending={posting}
              onCancel={() => setOpen(false)}
              onSubmit={() => void post()}
            />
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="flex h-10 items-center rounded-lg bg-muted/60 px-3 text-left text-ui text-muted-foreground outline-none transition-colors duration-120 hover:bg-muted focus-visible:ring-1 focus-visible:ring-foreground/15"
          >
            Write a project update…
          </button>
        ))}
      {updates.isPending ? (
        <SkeletonGroup className="flex flex-col gap-2" label="Loading">
          <Skeleton className="h-4 w-40" />
          <Skeleton className="h-16 w-full" />
        </SkeletonGroup>
      ) : updates.data?.length ? (
        <ol className="flex flex-col gap-4">
          {updates.data.map((u) => (
            <li
              key={u.id}
              className="flex flex-col gap-2 motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-top-1 motion-safe:duration-160"
            >
              <div className="flex flex-wrap items-center gap-2 text-caption text-muted-foreground">
                {u.creator && (
                  <Avatar login={u.creator.login} avatarUrl={u.creator.avatarUrl} size="sm" />
                )}
                <span className="text-ui font-medium text-foreground">
                  {u.creator?.login ?? "Someone"}
                </span>
                {u.status && <HealthPill update={u} />}
                <span>{formatRelativeTime(u.createdAt)}</span>
                {canEdit && (
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    className="ml-auto"
                    aria-label="Delete update"
                    onClick={async () => {
                      await deleteStatusUpdate(u.id);
                      qc.setQueryData<StatusUpdate[]>(projectKeys.updates(meta.id), (prev) =>
                        prev?.filter((x) => x.id !== u.id),
                      );
                    }}
                  >
                    <Trash2 />
                  </Button>
                )}
              </div>
              <div className={cn("readme-prose max-w-none rounded-lg bg-muted/40 p-3 text-body")}>
                <GithubMarkdown>{u.body}</GithubMarkdown>
              </div>
            </li>
          ))}
        </ol>
      ) : (
        <p className="text-ui text-muted-foreground">No updates yet.</p>
      )}
    </section>
  );
}
