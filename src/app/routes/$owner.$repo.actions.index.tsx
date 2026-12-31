import { createFileRoute } from "@tanstack/react-router";
import { Database } from "lucide-react";
import { Container } from "@/app/components/ui/Container";
import { CacheList } from "@/app/features/actions/components/CacheList";
import { QueryError } from "@/app/features/actions/components/Notice";
import { Picker } from "@/app/features/actions/components/Picker";
import { RunList } from "@/app/features/actions/components/RunList";
import { sortWorkflows, WorkflowSidebar } from "@/app/features/actions/components/WorkflowSidebar";
import { useWorkflows, workflowRunsQueryOptions } from "@/app/features/actions/hooks";
import {
  type RunsSearch,
  runsSearchSchema,
  toFilters,
} from "@/app/features/actions/lib/runFilters";

export const Route = createFileRoute("/$owner/$repo/actions/")({
  validateSearch: runsSearchSchema,
  loaderDeps: ({ search }) => search,
  // Not awaited, so a filter shows at once and the list fills in after it.
  loader: ({ context, params, deps }) => {
    if (deps.view !== "caches")
      void context.queryClient.prefetchInfiniteQuery(
        workflowRunsQueryOptions(params.owner, params.repo, toFilters(deps)),
      );
  },
  component: ActionsPage,
});

function ActionsPage() {
  const { owner, repo } = Route.useParams();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const workflows = useWorkflows(owner, repo);
  const change = (next: Partial<RunsSearch>) =>
    void navigate({ search: (prev) => ({ ...prev, ...next }), replace: "key" in next });

  return (
    <Container className="py-6">
      <div className="flex flex-col gap-4 @3xl/pane:flex-row @3xl/pane:items-start @3xl/pane:gap-8">
        <div className="hidden w-56 shrink-0 @3xl/pane:sticky @3xl/pane:top-6 @3xl/pane:block">
          <WorkflowSidebar
            owner={owner}
            repo={repo}
            workflows={workflows.data}
            error={workflows.error}
            onRetry={() => void workflows.refetch()}
            search={search}
          />
        </div>
        <div className="flex flex-col gap-3 @3xl/pane:hidden">
          <Picker
            field
            label="Workflow"
            value={search.view ?? String(search.workflow ?? "all")}
            options={[
              { value: "all", label: "All workflows" },
              ...sortWorkflows(workflows.data ?? []).map((w) => ({
                value: String(w.id),
                label: w.name,
                hint: w.state === "active" ? undefined : "Off",
              })),
              {
                value: "caches",
                label: "Caches",
                icon: <Database className="text-muted-foreground" />,
              },
            ]}
            onChange={(value) =>
              void navigate({
                search:
                  value === "caches"
                    ? { view: "caches" }
                    : { workflow: value === "all" ? undefined : Number(value) },
              })
            }
          />
          {workflows.error ? (
            <QueryError
              title="Couldn't load the workflows."
              error={workflows.error}
              onRetry={() => void workflows.refetch()}
            />
          ) : null}
        </div>
        <div className="min-w-0 flex-1">
          {search.view === "caches" ? (
            <CacheList owner={owner} repo={repo} search={search} onChange={change} />
          ) : (
            <RunList
              owner={owner}
              repo={repo}
              search={search}
              workflows={workflows.data}
              onChange={change}
            />
          )}
        </div>
      </div>
    </Container>
  );
}
