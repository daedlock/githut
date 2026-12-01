/**
 * Project toolbar (docs/design/projects.md §3): state tabs, search, filter,
 * display, save-view controls and New item. Recedes, never dominates.
 */
import {
  Archive,
  ArrowDownUp,
  ChevronDown,
  CircleDot,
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
import { StateTab } from "@/app/features/issues/components/StateTab";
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
      <span>Differs from GitHub · this device</span>
      <Button variant="link" size="xs" className="h-auto px-0" onClick={onReset}>
        Reset
      </Button>
    </div>
  );
}

export function ProjectToolbar({
  state,
  archived,
  onArchived,
  activeCount,
  archivedCount,
  searchText,
  onSearch,
  filterFields,
  pills,
  onPills,
  dirty,
  onReset,
  onSaveView,
  onSaveAsNew,
  onCopyFilter,
  loadingCaption,
  canEdit,
  onNewItem,
  display,
  readOnlyReason,
}: {
  state: ProjectViewState;
  archived: boolean;
  onArchived: (archived: boolean) => void;
  activeCount: number | undefined;
  archivedCount: number | undefined;
  searchText: string;
  onSearch: (q: string) => void;
  filterFields: FilterFieldDef[];
  pills: ActiveFilter[];
  onPills: (next: ActiveFilter[]) => void;
  dirty: boolean;
  onReset: () => void;
  onSaveView: () => void;
  onSaveAsNew: () => void;
  onCopyFilter: () => void;
  loadingCaption: string | null;
  canEdit: boolean;
  onNewItem: () => void;
  display: ReactNode;
  readOnlyReason: string | null;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 rounded-lg bg-muted p-2">
      <div className="flex items-center">
        <StateTab
          icon={CircleDot}
          label="Active"
          activeTone="text-[var(--color-success)]"
          count={activeCount}
          isActive={!archived}
          onClick={() => onArchived(false)}
        />
        <StateTab
          icon={Archive}
          label="Archived"
          count={archivedCount}
          isActive={archived}
          onClick={() => onArchived(true)}
        />
      </div>
      <div className="flex min-w-0 flex-1 items-center justify-end gap-2 @max-[640px]/page:basis-full">
        {loadingCaption && (
          <span
            className="flex items-center gap-1.5 text-caption tabular-nums text-muted-foreground"
            role="status"
          >
            <span
              className="size-3 animate-spin rounded-full border border-current border-t-transparent"
              aria-hidden
            />
            {loadingCaption}
          </span>
        )}
        <div className="relative min-w-0 @max-[640px]/page:flex-1">
          <Search
            className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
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
            placeholder="Search…"
            className="h-7 w-44 pl-8 text-ui @max-[640px]/page:w-full"
          />
        </div>
        <FilterTrigger fields={filterFields} active={pills} onChange={onPills} />
        {display}
        {dirty && canEdit && (
          <>
            <Button variant="ghost" size="sm" onClick={onReset}>
              Reset
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm">
                  Save view
                  <ChevronDown data-icon="inline-end" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuItem onSelect={onSaveView}>
                  Save to “{state.view?.name}”
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={onSaveAsNew}>Save as new view…</DropdownMenuItem>
                <DropdownMenuItem onSelect={onCopyFilter}>Copy filter</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        )}
        {readOnlyReason ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <Badge variant="secondary" tabIndex={0}>
                Read only
              </Badge>
            </TooltipTrigger>
            <TooltipContent>{readOnlyReason}</TooltipContent>
          </Tooltip>
        ) : (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button size="sm" onClick={onNewItem} aria-keyshortcuts="C" disabled={archived}>
                <Plus data-icon="inline-start" />
                <span className="@max-[640px]/page:sr-only">New item</span>
              </Button>
            </TooltipTrigger>
            <TooltipContent>
              New item <Kbd>C</Kbd>
            </TooltipContent>
          </Tooltip>
        )}
      </div>
    </div>
  );
}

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
  const groupable = schema.custom.filter(
    (f) => f.dataType === "SINGLE_SELECT" || f.dataType === "ITERATION",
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
  const visible = new Set(state.visibleFieldIds);
  const toggleable = schema.fields.filter((f) => f.dataType !== "TITLE");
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
        value: sortOptions.some((o) => o.value === sortValue) ? sortValue : "manual",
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
                  "h-6 rounded-md px-2 text-caption outline-none transition-colors duration-120 focus-visible:ring-1 focus-visible:ring-foreground/15",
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
