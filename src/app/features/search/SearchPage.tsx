import { useNavigate } from "@tanstack/react-router";
import {
  ArrowDownWideNarrow,
  ChevronLeft,
  ChevronRight,
  ListFilterPlus,
  Search,
  SearchX,
  X,
} from "lucide-react";
import { type FormEvent, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { EmptyState, ErrorState } from "@/app/components/PageState";
import { Button } from "@/app/components/ui/button";
import { Container } from "@/app/components/ui/Container";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/app/components/ui/dropdown-menu";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/app/components/ui/input-group";
import { Skeleton, SkeletonGroup } from "@/app/components/ui/skeleton";
import { ToggleGroup, ToggleGroupItem } from "@/app/components/ui/toggle-group";
import { DashRow } from "@/app/features/dashboard/components/DashRow";
import { type DashboardItem, useWorkMeta } from "@/app/features/dashboard/hooks";
import { useKeybindings } from "@/app/hooks/useKeybindings";
import { useListNavigation } from "@/app/hooks/useListNavigation";
import { errorStatus } from "@/app/lib/github/errors";
import {
  type SearchResults,
  type UserHit,
  useSearchCounts,
  useSearchResults,
  useUserDetails,
} from "./api";
import {
  pageCount,
  QUALIFIERS,
  queryTokens,
  SEARCH_TYPES,
  type SearchType,
  SORTS,
  searchScope,
  TYPE_LABELS,
  withoutToken,
} from "./query";
import { CodeResult, CommitResult, RepositoryResult, TopicResult, UserResult } from "./rows";

export type SearchParams = { type?: SearchType; q?: string; sort?: string; p?: number };

const compact = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });

export function SearchPage({ type = "repositories", q: rawQuery = "", sort, p = 1 }: SearchParams) {
  const navigate = useNavigate();
  const q = rawQuery.trim();
  // A sort from another kind of result means nothing here.
  const order = SORTS[type].some((option) => option.value === sort) ? sort : undefined;
  const go = (next: SearchParams) =>
    void navigate({ to: "/search", search: { type, q: q || undefined, sort: order, ...next } });
  const results = useSearchResults({ type, q, sort: order, page: p });
  const counts = useSearchCounts(q);
  const scope = searchScope(q);
  useListNavigation(results.isSuccess);

  return (
    <div className="min-h-full min-w-0 pb-24">
      <Container className="flex flex-col gap-3 pt-6">
        <h1 className="text-heading font-semibold">Search GitHub</h1>
        <SearchForm key={`${type} ${q}`} type={type} q={q} onSearch={(next) => go({ q: next })}>
          {SORTS[type].length > 0 && (
            <SortMenu type={type} sort={order} onChange={(next) => go({ sort: next })} />
          )}
        </SearchForm>
        <ToggleGroup
          type="single"
          size="sm"
          value={type}
          onValueChange={(next) => next && go({ type: next as SearchType, sort: undefined })}
          aria-label="What to search"
          className="max-w-full overflow-x-auto [scrollbar-width:none]"
        >
          {SEARCH_TYPES.map((option) => {
            const count =
              option === type && results.data && !results.isPlaceholderData
                ? results.data.total
                : q
                  ? counts?.[option]
                  : undefined;
            return (
              <ToggleGroupItem key={option} value={option}>
                {TYPE_LABELS[option]}
                {count !== undefined && (
                  <span className="font-mono text-caption tabular-nums text-muted-foreground">
                    {compact.format(count)}
                  </span>
                )}
              </ToggleGroupItem>
            );
          })}
        </ToggleGroup>
        {scope && (
          <div className="flex items-center gap-2 px-1 text-ui text-muted-foreground">
            <span>
              Only in <span className="font-mono text-foreground">{scope.name}</span>
            </span>
            <Button
              size="xs"
              variant="ghost"
              onClick={() => go({ q: withoutToken(q, scope.token) || undefined })}
            >
              <X data-icon="inline-start" />
              Search everywhere
            </Button>
          </div>
        )}
        <Results
          type={type}
          q={q}
          results={results}
          onExample={(next) => go({ q: next })}
          pager={
            results.data && (
              <Pager
                page={p}
                pages={pageCount(results.data.total)}
                total={results.data.total}
                loading={results.isPlaceholderData}
                onPage={(next) => go({ p: next === 1 ? undefined : next })}
              />
            )
          }
        />
      </Container>
    </div>
  );
}

function SearchForm({
  type,
  q,
  onSearch,
  children,
}: {
  type: SearchType;
  q: string;
  onSearch: (q: string | undefined) => void;
  children: ReactNode;
}) {
  const [text, setText] = useState(q);
  const input = useRef<HTMLInputElement>(null);
  // Arriving with nothing to search means the next thing is typing.
  useEffect(() => {
    if (!q) input.current?.focus({ preventScroll: true });
  }, [q]);
  useKeybindings(
    useMemo(
      () => ({
        "/": () => {
          input.current?.focus();
          input.current?.select();
        },
      }),
      [],
    ),
  );
  const submit = (event: FormEvent) => {
    event.preventDefault();
    onSearch(text.trim() || undefined);
  };
  const insert = (qualifier: string) => {
    const next = [...queryTokens(text).filter((token) => token !== qualifier), qualifier].join(" ");
    // A finished filter runs at once; `language:` waits for its value.
    if (!qualifier.endsWith(":")) return onSearch(next);
    setText(next);
    requestAnimationFrame(() => {
      input.current?.focus();
      input.current?.setSelectionRange(next.length, next.length);
    });
  };
  return (
    <form
      onSubmit={submit}
      aria-label="Search"
      className="flex flex-wrap items-center gap-2 rounded-lg bg-muted p-2"
    >
      <InputGroup className="h-7 min-w-48 flex-1 bg-background">
        <InputGroupAddon>
          <Search aria-hidden />
        </InputGroupAddon>
        <InputGroupInput
          ref={input}
          type="search"
          value={text}
          onChange={(event) => setText(event.target.value)}
          aria-label="Search GitHub"
          aria-keyshortcuts="/"
          placeholder={`Search ${TYPE_LABELS[type].toLowerCase()}`}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
        />
      </InputGroup>
      <Button type="submit" size="sm">
        Search
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button type="button" variant="ghost" size="sm">
            <ListFilterPlus data-icon="inline-start" />
            Filter
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          className="w-80 max-w-[calc(100vw-2rem)]"
          onCloseAutoFocus={(event) => event.preventDefault()}
        >
          <DropdownMenuLabel>Add to your search</DropdownMenuLabel>
          {QUALIFIERS[type].map((qualifier) => (
            <DropdownMenuItem key={qualifier.insert} onSelect={() => insert(qualifier.insert)}>
              <span className="min-w-0 flex-1">{qualifier.label}</span>
              <span className="font-mono text-caption text-muted-foreground">
                {qualifier.insert}
              </span>
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      {children}
    </form>
  );
}

function SortMenu({
  type,
  sort,
  onChange,
}: {
  type: SearchType;
  sort: string | undefined;
  onChange: (sort: string | undefined) => void;
}) {
  const label = SORTS[type].find((option) => option.value === sort)?.label ?? "Best match";
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="ghost" size="sm" aria-label={`Sort: ${label}`}>
          <ArrowDownWideNarrow data-icon="inline-start" />
          {label}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuRadioGroup
          value={sort ?? ""}
          onValueChange={(next) => onChange(next || undefined)}
        >
          <DropdownMenuRadioItem value="">Best match</DropdownMenuRadioItem>
          {SORTS[type].map((option) => (
            <DropdownMenuRadioItem key={option.value} value={option.value}>
              {option.label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const EXAMPLES: Record<SearchType, string[]> = {
  repositories: ["language:rust stars:>1000", "topic:design-system", "user:@me"],
  code: ["useSyncExternalStore repo:react/react", "filename:biome.json"],
  issues: ["is:open assignee:@me", 'label:"good first issue" language:typescript is:open'],
  pulls: ["is:open review-requested:@me", "is:merged author:@me"],
  users: ["type:org location:berlin", "followers:>10000"],
  commits: ["fix author:@me", "release repo:react/react"],
  topics: ["react", "is:featured"],
};

function Results({
  type,
  q,
  results,
  pager,
  onExample,
}: {
  type: SearchType;
  q: string;
  results: ReturnType<typeof useSearchResults>;
  pager: ReactNode;
  onExample: (q: string) => void;
}) {
  if (!q)
    return (
      <div className="flex flex-col items-start gap-1 px-1 pt-2">
        <p className="mb-1 text-ui text-muted-foreground">
          Type what to look for, or start from one of these.
        </p>
        {EXAMPLES[type].map((example) => (
          <Button
            key={example}
            size="sm"
            variant="ghost"
            className="font-mono"
            onClick={() => onExample(example)}
          >
            {example}
          </Button>
        ))}
      </div>
    );
  if (results.isPending)
    return (
      <SkeletonGroup label="Searching" className="flex flex-col gap-1">
        {[0, 1, 2, 3, 4, 5].map((index) => (
          <div key={index} className="flex gap-3 px-4 py-2.5">
            <Skeleton className="mt-0.5 size-4 rounded-sm" />
            <div className="flex flex-1 flex-col gap-2 pt-0.5">
              <Skeleton className="h-4 w-2/5" />
              <Skeleton className="h-3 w-3/5" />
            </div>
          </div>
        ))}
      </SkeletonGroup>
    );
  if (results.isError)
    return (
      <ErrorState
        title={
          errorStatus(results.error) === 422
            ? "GitHub couldn't run this search"
            : "Couldn't search GitHub"
        }
        error={results.error}
        onRetry={() => void results.refetch()}
      />
    );
  const { data } = results;
  if (data.items.length === 0)
    return data.incomplete ? (
      <ErrorState
        title="GitHub ran out of time"
        error={
          new Error(
            "It stopped before finding anything. Trying again often works, and so does a repo: or org: filter.",
          )
        }
        onRetry={() => void results.refetch()}
      />
    ) : (
      <EmptyState
        icon={SearchX}
        title={`No ${TYPE_LABELS[type].toLowerCase()} match`}
        description={
          type === "code"
            ? "GitHub searches the default branch only, and skips files over 384 KB."
            : "Try fewer words, or another kind of result."
        }
      />
    );
  return (
    <div className="flex flex-col gap-3">
      {data.incomplete && (
        <p role="status" className="px-4 text-ui text-muted-foreground">
          GitHub's search timed out, so some results may be missing.
        </p>
      )}
      <ul aria-label={TYPE_LABELS[type]} className="flex flex-col gap-1">
        <ResultRows data={data} q={q} />
      </ul>
      {pager}
    </div>
  );
}

function ResultRows({ data, q }: { data: SearchResults; q: string }) {
  switch (data.type) {
    case "repositories":
      return data.items.map((repo) => (
        <li key={repo.id}>
          <RepositoryResult repo={repo} />
        </li>
      ));
    case "code":
      return data.items.map((hit) => (
        <li key={`${hit.repository.full_name}:${hit.path}`}>
          <CodeResult hit={hit} q={q} />
        </li>
      ));
    case "issues":
    case "pulls":
      return <Conversations items={data.items} />;
    case "users":
      return <Users users={data.items} />;
    case "commits":
      return data.items.map((hit) => (
        <li key={`${hit.repository.full_name}:${hit.sha}`}>
          <CommitResult hit={hit} />
        </li>
      ));
    case "topics":
      return data.items.map((topic) => (
        <li key={topic.name}>
          <TopicResult topic={topic} />
        </li>
      ));
  }
}

function Conversations({ items }: { items: DashboardItem[] }) {
  const meta = useWorkMeta(items);
  return items.map((item) => (
    <li key={item.id}>
      <DashRow item={item} meta={meta.get(item.node_id)} />
    </li>
  ));
}

function Users({ users }: { users: UserHit[] }) {
  const details = useUserDetails(users);
  return users.map((user) => (
    <li key={user.id}>
      <UserResult user={user} detail={details?.get(user.node_id)} />
    </li>
  ));
}

function Pager({
  page,
  pages,
  total,
  loading,
  onPage,
}: {
  page: number;
  pages: number;
  total: number;
  loading: boolean;
  onPage: (page: number) => void;
}) {
  return (
    <nav
      aria-label="Result pages"
      className="flex flex-wrap items-center justify-between gap-2 px-4"
    >
      <span role="status" className="text-ui tabular-nums text-muted-foreground">
        {total.toLocaleString()} {total === 1 ? "result" : "results"}
        {total > 1000 && ", the first 1,000 can be opened"}
      </span>
      {pages > 1 && (
        <div className="flex items-center gap-1">
          <Button
            size="sm"
            variant="ghost"
            disabled={page <= 1 || loading}
            onClick={() => onPage(page - 1)}
          >
            <ChevronLeft data-icon="inline-start" />
            Previous
          </Button>
          <span className="px-1 text-ui tabular-nums text-muted-foreground">
            {page} of {pages}
          </span>
          <Button
            size="sm"
            variant="ghost"
            disabled={page >= pages || loading}
            onClick={() => onPage(page + 1)}
          >
            Next
            <ChevronRight data-icon="inline-end" />
          </Button>
        </div>
      )}
    </nav>
  );
}
