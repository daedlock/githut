import { X } from "lucide-react";
import { Button } from "@/app/components/ui/button";
import { StatusIcon } from "@/app/components/ui/StatusPill";
import { useMe } from "@/app/hooks/useMe";
import { useRepoContributors } from "@/app/hooks/useRepoContributors";
import {
  EVENT_NAMES,
  eventLabel,
  hasFilters,
  type RunsSearch,
  STATUS_LABELS,
} from "../lib/runFilters";
import { toUiStatus } from "../lib/statusMap";
import { BranchPicker, Picker } from "./Picker";

const LIVE = new Set(["in_progress", "queued", "waiting", "pending", "requested"]);
const STATUS_OPTIONS = Object.entries(STATUS_LABELS)
  // These three only repeat others under a name nobody looks for.
  .filter(([value]) => !["pending", "requested", "stale"].includes(value))
  .map(([value, label]) => ({
    value,
    label,
    icon:
      value === "completed" ? (
        <span className="size-4" />
      ) : (
        <StatusIcon
          variant={
            (LIVE.has(value) ? toUiStatus(value, null) : toUiStatus("completed", value)).kind
          }
        />
      ),
  }));

export function RunFilters({
  owner,
  repo,
  search,
  onChange,
}: {
  owner: string;
  repo: string;
  search: RunsSearch;
  onChange: (filters: Partial<RunsSearch>) => void;
}) {
  const me = useMe().data?.login;
  const contributors = useRepoContributors(owner, repo);
  const people = [
    ...new Set(
      [me, ...(contributors.data ?? []).map((c) => c.login)].filter((l) => l !== undefined),
    ),
  ];
  return (
    <div className="flex items-center gap-1 overflow-x-auto rounded-lg bg-muted p-2">
      <Picker
        label="Status"
        value={search.status}
        options={STATUS_OPTIONS}
        onChange={(status) => onChange({ status: status as RunsSearch["status"] })}
        anyLabel="Any status"
      />
      <BranchPicker
        owner={owner}
        repo={repo}
        value={search.branch}
        onChange={(branch) => onChange({ branch })}
      />
      <Picker
        label="Event"
        value={search.event}
        options={EVENT_NAMES.map((name) => ({ value: name, label: eventLabel(name), hint: name }))}
        onChange={(event) => onChange({ event })}
        anyLabel="Any event"
        custom={(name) => `Use "${name}"`}
      />
      <Picker
        label="Actor"
        value={search.actor}
        options={people.map((login) => ({
          value: login,
          label: login,
          hint: login === me ? "You" : undefined,
        }))}
        onChange={(actor) => onChange({ actor })}
        anyLabel="Anyone"
        custom={(login) => `Use "${login}"`}
        loading={contributors.isPending}
      />
      {hasFilters(search) ? (
        <Button
          size="sm"
          variant="ghost"
          className="ml-auto shrink-0"
          onClick={() =>
            onChange({ status: undefined, branch: undefined, event: undefined, actor: undefined })
          }
        >
          <X data-icon="inline-start" />
          Clear
        </Button>
      ) : null}
    </div>
  );
}
