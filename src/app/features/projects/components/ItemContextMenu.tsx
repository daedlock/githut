/**
 * Right-click (or ⇧F10 / the ContextMenu key on a focused row) menu for an
 * item: the same verbs as the panel's ⋯ menu plus quick field changes
 * (docs/design/projects.md §5.1). Built on the shared ContextMenu primitive.
 */
import {
  AppWindow,
  Archive,
  ArchiveRestore,
  ArrowDownToLine,
  ArrowUpToLine,
  CircleDot,
  Copy,
  ExternalLink,
  FolderGit2,
  ListChecks,
  PanelRight,
  Tag,
  Trash2,
  UserRound,
} from "lucide-react";
import type { ReactNode } from "react";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuRadioGroup,
  ContextMenuRadioItem,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from "@/app/components/ui/context-menu";
import { useBulkRow } from "@/app/features/repo/components/BulkSelection";
import type { Field, FieldValue, Item } from "../data/types";
import type { ProjectSchema } from "../model/schema";
import { OptionGlyph } from "./fields";
import type { EditTarget } from "./ItemRow";

export interface ItemMenuActions {
  open: (item: Item) => void;
  setField: (item: Item, field: Field, value: FieldValue | null) => void;
  edit: (item: Item, target: EditTarget, anchor: HTMLElement) => void;
  copyLink: (item: Item) => void;
  move: (item: Item, where: "top" | "bottom") => void;
  archive: (item: Item) => void;
  remove: (item: Item) => void;
  /** Archived view only. */
  restore?: (item: Item) => void;
  /** Issues and pull requests: their page in a new workspace tab. */
  openInNewTab: (item: Item) => void;
  /** Drafts: convert into an issue in one of the project's linked repositories. */
  convert: (item: Item, repositoryId: string) => void;
  convertRepos: { id: string; nameWithOwner: string }[];
}

function FieldSub({
  schema,
  field,
  item,
  onSet,
}: {
  schema: ProjectSchema;
  field: Field;
  item: Item;
  onSet: (value: FieldValue | null) => void;
}) {
  const v = item.values[field.id];
  const current = v?.kind === "option" ? v.optionId : v?.kind === "iteration" ? v.iterationId : "";
  const options =
    field.dataType === "SINGLE_SELECT"
      ? (field.options ?? []).map((o) => ({ id: o.id, label: o.name }))
      : [
          ...(field.configuration?.iterations ?? []),
          // A finished iteration stays listed while the item is in it.
          ...(field.configuration?.completedIterations ?? []).filter((it) => it.id === current),
        ].map((it) => ({ id: it.id, label: it.title }));
  return (
    <ContextMenuSub>
      <ContextMenuSubTrigger>
        <OptionGlyph
          schema={schema}
          field={field}
          optionId={field.dataType === "SINGLE_SELECT" ? current || undefined : undefined}
        />
        {field.name}
      </ContextMenuSubTrigger>
      <ContextMenuSubContent className="w-48">
        <ContextMenuRadioGroup
          value={current}
          onValueChange={(id) =>
            onSet(
              id === ""
                ? null
                : field.dataType === "ITERATION"
                  ? { kind: "iteration", iterationId: id }
                  : { kind: "option", optionId: id },
            )
          }
        >
          {options.map((o) => (
            <ContextMenuRadioItem key={o.id} value={o.id}>
              {field.dataType === "SINGLE_SELECT" && (
                <OptionGlyph schema={schema} field={field} optionId={o.id} />
              )}
              {o.label}
            </ContextMenuRadioItem>
          ))}
          <ContextMenuRadioItem value="">No {field.name.toLowerCase()}</ContextMenuRadioItem>
        </ContextMenuRadioGroup>
      </ContextMenuSubContent>
    </ContextMenuSub>
  );
}

export function ItemContextMenu({
  item,
  schema,
  canEdit,
  manualOrder,
  actions,
  children,
}: {
  item: Item;
  schema: ProjectSchema;
  canEdit: boolean;
  manualOrder: boolean;
  actions: ItemMenuActions;
  children: ReactNode;
}) {
  const c = item.content;
  const bulk = useBulkRow(c.type === "Redacted" ? -1 : item.key);
  if (c.type === "Redacted") return <>{children}</>;
  const fields = [schema.status, schema.priority, schema.iteration].filter((f): f is Field => !!f);
  const rowAnchor = () =>
    document.querySelector<HTMLElement>(`[data-item-row="${CSS.escape(item.id)}"]`) ??
    document.body;
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
      <ContextMenuContent className="w-56">
        {canEdit && (
          <>
            {fields.map((f) => (
              <FieldSub
                key={f.id}
                schema={schema}
                field={f}
                item={item}
                onSet={(v) => actions.setField(item, f, v)}
              />
            ))}
            {c.type !== "DraftIssue" && (
              <>
                <ContextMenuItem
                  onSelect={() => actions.edit(item, { kind: "assignees" }, rowAnchor())}
                >
                  <UserRound />
                  Assign…
                </ContextMenuItem>
                <ContextMenuItem
                  onSelect={() => actions.edit(item, { kind: "labels" }, rowAnchor())}
                >
                  <Tag />
                  Labels…
                </ContextMenuItem>
              </>
            )}
            <ContextMenuSeparator />
          </>
        )}
        <ContextMenuItem onSelect={() => actions.open(item)}>
          <PanelRight />
          Open
        </ContextMenuItem>
        {c.type !== "DraftIssue" && c.repository && c.number != null && (
          <ContextMenuItem onSelect={() => actions.openInNewTab(item)}>
            <AppWindow />
            Open in new tab
          </ContextMenuItem>
        )}
        {c.url && (
          <ContextMenuItem asChild>
            <a href={c.url} target="_blank" rel="noreferrer">
              <ExternalLink />
              Open in GitHub
            </a>
          </ContextMenuItem>
        )}
        {canEdit && c.type === "DraftIssue" && (
          <ContextMenuSub>
            <ContextMenuSubTrigger>
              <CircleDot />
              Convert to issue
            </ContextMenuSubTrigger>
            <ContextMenuSubContent className="w-56">
              {actions.convertRepos.length ? (
                actions.convertRepos.map((r) => (
                  <ContextMenuItem key={r.id} onSelect={() => actions.convert(item, r.id)}>
                    <FolderGit2 />
                    <span className="truncate font-mono text-code">{r.nameWithOwner}</span>
                  </ContextMenuItem>
                ))
              ) : (
                // No linked repository: the panel's converter picks from all of yours.
                <ContextMenuItem onSelect={() => actions.open(item)}>
                  <PanelRight />
                  Choose a repository…
                </ContextMenuItem>
              )}
            </ContextMenuSubContent>
          </ContextMenuSub>
        )}
        {actions.restore && (
          <ContextMenuItem onSelect={() => actions.restore?.(item)}>
            <ArchiveRestore />
            Restore
          </ContextMenuItem>
        )}
        {bulk && (
          <ContextMenuItem onSelect={bulk.toggle}>
            <ListChecks />
            {bulk.selected ? "Deselect" : "Select"}
          </ContextMenuItem>
        )}
        <ContextMenuItem onSelect={() => actions.copyLink(item)}>
          <Copy />
          Copy link
        </ContextMenuItem>
        {canEdit && manualOrder && (
          <>
            <ContextMenuItem onSelect={() => actions.move(item, "top")}>
              <ArrowUpToLine />
              Move to top
            </ContextMenuItem>
            <ContextMenuItem onSelect={() => actions.move(item, "bottom")}>
              <ArrowDownToLine />
              Move to bottom
            </ContextMenuItem>
          </>
        )}
        {canEdit && (
          <>
            <ContextMenuSeparator />
            <ContextMenuItem onSelect={() => actions.archive(item)}>
              <Archive />
              Archive
            </ContextMenuItem>
            <ContextMenuItem variant="destructive" onSelect={() => actions.remove(item)}>
              <Trash2 />
              Remove from project
            </ContextMenuItem>
          </>
        )}
      </ContextMenuContent>
    </ContextMenu>
  );
}
