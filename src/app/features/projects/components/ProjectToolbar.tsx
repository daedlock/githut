/**
 * Project toolbar (docs/design/projects.md §3): search, filter, display and
 * New item, plus the controls for a view's unsaved changes.
 */
import {
  ArrowDownUp,
  ChevronDown,
  Columns3,
  Eye,
  Layers3,
  Plus,
  Search,
  Sigma,
} from "lucide-react";
import type { ReactNode } from "react";
import { Badge } from "@/app/components/ui/badge";
import { Button } from "@/app/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/app/components/ui/dropdown-menu";
import {
  type ActiveFilter,
  type FilterFieldDef,
  FilterTrigger,
} from "@/app/components/ui/filter-bar";
import { Input } from "@/app/components/ui/input";
import { Kbd } from "@/app/components/ui/kbd";
import { Separator } from "@/app/components/ui/separator";
import { Switch } from "@/app/components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/app/components/ui/toggle-group";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/app/components/ui/tooltip";
import {
  type DisplayOption,
  DisplaySelect,
  ListDisplayMenu,
} from "@/app/features/repo/components/ListDisplayMenu";
import { cn } from "@/app/lib/cn";
import type { Field, Layout } from "../data/types";
import { groupByKey } from "../model/grouping";
import type { ProjectSchema } from "../model/schema";
import type { ProjectViewState, Zoom } from "../useProjectView";
import { LAYOUT_ICON, LAYOUT_LABEL } from "./ViewTabs";

function DeviceNote({ onReset }: { onReset: () => void }) {
  return (
    <div className="-mt-1 flex items-center justify-between gap-2 pl-5.5 text-caption text-muted-foreground">
      <span>Only on this device</span>
      <Button variant="link" size="xs" className="h-auto px-0" onClick={onReset}>
        Reset
      </Button>
    </div>
  );
}

/** Search, filter, display and New item: the right end of the header row. */
export function ProjectToolbar({
  searchText,
  onSearch,
  filterFields,
  pills,
  onPills,
  loadingCaption,
  archived,
  onNewItem,
  display,
  readOnlyReason,
  before,
  menu,
}: {
  searchText: string;
  onSearch: (q: string) => void;
  filterFields: FilterFieldDef[];
  pills: ActiveFilter[];
  onPills: (next: ActiveFilter[]) => void;
  loadingCaption: string | null;
  archived: boolean;
  onNewItem: () => void;
  display: ReactNode;
  readOnlyReason: string | null;
  before?: ReactNode;
  menu?: ReactNode;
}) {
  return (
    <div className="flex min-w-0 shrink-0 items-center gap-1 @max-[860px]/page:w-full">
      {loadingCaption && (
        <span
          className="flex items-center gap-1.5 px-1 text-caption tabular-nums text-muted-foreground @max-[640px]/page:sr-only"
          role="status"
        >
          <span
            className="size-3 animate-spin rounded-full border border-current border-t-transparent"
            aria-hidden
          />
          {loadingCaption}
        </span>
      )}
      {before}
      <div className="relative mr-1 min-w-0 @max-[860px]/page:flex-1">
        <Search
          className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
          aria-hidden
        />
        <Input
          type="search"
          name="project-search"
          aria-label="Search items"
          aria-keyshortcuts="/"
          autoComplete="off"
          data-project-search
          value={searchText}
          onChange={(e) => onSearch(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape" && searchText) {
              e.stopPropagation();
              onSearch("");
            }
          }}
          placeholder="Search"
          className="h-7 w-44 pl-7 text-ui @max-[860px]/page:w-full"
        />
      </div>
      <FilterTrigger fields={filterFields} active={pills} onChange={onPills} />
      {display}
      {menu}
      {readOnlyReason ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <Badge variant="secondary" tabIndex={0} className="ml-1">
              Read only
            </Badge>
          </TooltipTrigger>
          <TooltipContent>{readOnlyReason}</TooltipContent>
        </Tooltip>
      ) : (
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              size="sm"
              className="ml-1"
              onClick={onNewItem}
              aria-label="New item"
              aria-keyshortcuts="C"
              disabled={archived}
            >
              <Plus data-icon="inline-start" />
              New
            </Button>
          </TooltipTrigger>
          <TooltipContent>
            New item <Kbd>C</Kbd>
          </TooltipContent>
        </Tooltip>
      )}
    </div>
  );
}

/** Discard or keep changes to a view's filter and properties. */
export function ViewChanges({
  viewName,
  canEdit,
  saving,
  onDiscard,
  onSave,
  onSaveAsNew,
  onCopyFilter,
}: {
  viewName: string | undefined;
  canEdit: boolean;
  saving: boolean;
  onDiscard: () => void;
  onSave: () => void;
  onSaveAsNew: () => void;
  onCopyFilter: () => void;
}) {
  return (
    <div className="ml-auto flex shrink-0 items-center gap-1">
      <Button variant="ghost" size="xs" onClick={onDiscard} disabled={saving}>
        Discard changes
      </Button>
      {canEdit && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="secondary" size="xs" disabled={saving}>
              {saving ? "Saving" : "Save view"}
              <ChevronDown data-icon="inline-end" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            {viewName && (
              <DropdownMenuItem onSelect={onSave}>
                <span className="truncate">Save to “{viewName}”</span>
              </DropdownMenuItem>
            )}
            <DropdownMenuItem onSelect={onSaveAsNew}>Save as new view</DropdownMenuItem>
            <DropdownMenuItem onSelect={onCopyFilter}>Copy filter</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );
}

/** Properties a row or card can show; the rest have no place in GitHut's layouts. */
const SHOWABLE = new Set([
  "ASSIGNEES",
  "LABELS",
  "MILESTONE",
  "LINKED_PULL_REQUESTS",
  "SUB_ISSUES_PROGRESS",
  "TEXT",
  "NUMBER",
  "DATE",
  "SINGLE_SELECT",
  "MULTI_SELECT",
  "ITERATION",
]);

const SORTABLE = new Set(["NUMBER", "DATE", "SINGLE_SELECT", "ITERATION", "TEXT"]);

/** The Display menu's project sections, built on the shared ListDisplayMenu. */
export function ProjectDisplayMenu({
  state,
  schema,
  groupKeys,
  collapsed,
  onCollapse,
  onGroup,
  onSubGroup,
  onSort,
  onSum,
  onZoom,
  onDates,
  onShowEmpty,
  onToggleField,
  onLayout,
  onResetDevice,
  canEdit,
}: {
  state: ProjectViewState;
  schema: ProjectSchema;
  groupKeys: string[];
  collapsed: ReadonlySet<string>;
  onCollapse: (keys: string[], collapsed: boolean) => void;
  onGroup: (key: string) => void;
  onSubGroup: (key: string) => void;
  onSort: (key: string) => void;
  onSum: (fieldId: string) => void;
  onZoom: (zoom: Zoom) => void;
  onDates: (which: "start" | "target", fieldId: string) => void;
  onShowEmpty: (on: boolean) => void;
  onToggleField: (field: Field, on: boolean) => void;
  onLayout: (layout: Layout) => void;
  onResetDevice: (keys: ("groupBy" | "subGroupBy" | "sort")[]) => void;
  canEdit: boolean;
}) {
  // Columns and swimlanes need a value to drop onto; a list can group by any field.
  const groupable = schema.custom.filter(
    (f) =>
      f.dataType === "SINGLE_SELECT" ||
      f.dataType === "ITERATION" ||
      (state.layout === "TABLE_LAYOUT" && f.dataType !== "MULTI_SELECT"),
  );
  const groupOptions: DisplayOption<string>[] = [
    { value: "none", label: "No grouping" },
    ...groupable.map((f) => ({ value: `field:${f.id}`, label: f.name })),
    { value: "assignee", label: "Assignee" },
    { value: "repository", label: "Repository" },
    { value: "milestone", label: "Milestone" },
  ];
  const sortOptions: DisplayOption<string>[] = [
    { value: "manual", label: "Manual" },
    { value: "title:ASC", label: "Title" },
    { value: "updated:DESC", label: "Last updated" },
    { value: "created:DESC", label: "Created" },
    ...schema.custom
      .filter((f) => SORTABLE.has(f.dataType))
      .flatMap((f) => [
        { value: `${f.id}:ASC`, label: `${f.name} ↑` },
        { value: `${f.id}:DESC`, label: `${f.name} ↓` },
      ]),
  ];
  const sortValue = state.sort ? `${state.sort.fieldId}:${state.sort.direction}` : "manual";
  // A saved view can sort by things this menu has no entry for.
  if (state.sort && !sortOptions.some((o) => o.value === sortValue)) {
    const { fieldId, direction } = state.sort;
    const name =
      schema.byId.get(fieldId)?.name ??
      sortOptions.find((o) => o.value.startsWith(`${fieldId}:`))?.label ??
      "Another field";
    sortOptions.push({ value: sortValue, label: `${name} ${direction === "ASC" ? "↑" : "↓"}` });
  }
  const visible = new Set(state.visibleFieldIds);
  const toggleable = schema.fields.filter((f) => SHOWABLE.has(f.dataType));
  const isBoard = state.layout === "BOARD_LAYOUT";
  const isRoadmap = state.layout === "ROADMAP_LAYOUT";
  return (
    <ListDisplayMenu<string, string>
      groupBy={groupByKey(state.groupBy)}
      onGroupByChange={onGroup}
      groupingOptions={groupOptions}
      groupingNote={
        state.groupDiffers ? <DeviceNote onReset={() => onResetDevice(["groupBy"])} /> : undefined
      }
      groupKeys={groupKeys}
      collapsedGroups={collapsed}
      onGroupsCollapsed={onCollapse}
      ordering={{
        value: sortValue,
        options: sortOptions,
        onChange: onSort,
      }}
      contentClassName="w-80"
    >
      {state.sortDiffers && <DeviceNote onReset={() => onResetDevice(["sort"])} />}
      {isBoard && (
        <DisplaySelect
          label="Swimlanes"
          icon={Columns3}
          value={groupByKey(state.subGroupBy)}
          options={groupOptions.map((o) => (o.value === "none" ? { ...o, label: "None" } : o))}
          onChange={onSubGroup}
        />
      )}
      {schema.numbers.length > 0 && (
        <DisplaySelect
          label="Sum"
          icon={Sigma}
          value={state.sumFieldId ?? "none"}
          options={[
            { value: "none", label: "None" },
            ...schema.numbers.map((f) => ({ value: f.id, label: f.name })),
          ]}
          onChange={onSum}
        />
      )}
      {isRoadmap && (
        <>
          <div className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-2 text-ui text-muted-foreground">
              <Layers3 className="size-3.5" aria-hidden />
              Zoom
            </span>
            <ToggleGroup
              type="single"
              size="sm"
              variant="outline"
              value={state.zoom}
              onValueChange={(v) => v && onZoom(v as Zoom)}
            >
              <ToggleGroupItem value="week">Week</ToggleGroupItem>
              <ToggleGroupItem value="month">Month</ToggleGroupItem>
              <ToggleGroupItem value="quarter">Quarter</ToggleGroupItem>
            </ToggleGroup>
          </div>
          {schema.dates.length > 0 && (
            <>
              <DisplaySelect
                label="Start"
                icon={ArrowDownUp}
                value={state.startFieldId ?? "none"}
                options={[
                  { value: "none", label: "None" },
                  ...schema.dates.map((f) => ({ value: f.id, label: f.name })),
                ]}
                onChange={(v) => onDates("start", v)}
              />
              <DisplaySelect
                label="Target"
                icon={ArrowDownUp}
                value={state.targetFieldId ?? "none"}
                options={[
                  { value: "none", label: "None" },
                  ...schema.dates.map((f) => ({ value: f.id, label: f.name })),
                ]}
                onChange={(v) => onDates("target", v)}
              />
            </>
          )}
        </>
      )}
      {!isRoadmap && (
        <div className="flex items-center justify-between gap-4 text-ui text-muted-foreground">
          <span id="show-empty-label" className="flex items-center gap-2">
            <Eye className="size-3.5" aria-hidden />
            Show empty groups
          </span>
          <Switch
            aria-labelledby="show-empty-label"
            checked={state.showEmpty}
            onCheckedChange={onShowEmpty}
          />
        </div>
      )}
      <Separator className="h-px" />
      <div className="flex flex-col gap-2">
        <span className="text-caption font-medium text-muted-foreground">Properties</span>
        <div className="flex flex-wrap gap-1">
          {toggleable.map((f) => {
            const on = visible.has(f.id);
            return (
              <button
                key={f.id}
                type="button"
                aria-pressed={on}
                onClick={() => onToggleField(f, !on)}
                className={cn(
                  "h-6 rounded-md px-2 text-caption outline-none transition-colors duration-120 focus-visible:ring-1 focus-visible:ring-ring",
                  on
                    ? "bg-accent text-foreground"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                {f.name}
              </button>
            );
          })}
        </div>
      </div>
      {canEdit && state.view && (
        <>
          <Separator className="h-px" />
          <div className="flex items-center justify-between gap-4">
            <span className="text-ui text-muted-foreground">Layout</span>
            <ToggleGroup
              type="single"
              size="sm"
              variant="outline"
              value={state.layout}
              onValueChange={(v) => v && onLayout(v as Layout)}
            >
              {(["TABLE_LAYOUT", "BOARD_LAYOUT", "ROADMAP_LAYOUT"] as const).map((l) => {
                const I = LAYOUT_ICON[l];
                return (
                  <ToggleGroupItem key={l} value={l} aria-label={LAYOUT_LABEL[l]}>
                    <I />
                  </ToggleGroupItem>
                );
              })}
            </ToggleGroup>
          </div>
        </>
      )}
    </ListDisplayMenu>
  );
}
