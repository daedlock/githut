import { Link } from "@tanstack/react-router";
import { ArrowDownWideNarrow, BookMarked, ChevronDown, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { EmptyState, ErrorState } from "@/app/components/PageState";
import { RepoRow } from "@/app/components/repo/RepoRow";
import { Button } from "@/app/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/app/components/ui/dropdown-menu";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/app/components/ui/input-group";
import { Skeleton, SkeletonGroup } from "@/app/components/ui/skeleton";
import type { Listed, ProfileRepo } from "../hooks";
import {
  isKind,
  listRepos,
  REPO_KINDS,
  REPO_SORTS,
  type RepoKind,
  type RepoSort,
} from "../repoList";
import { ProfileSectionHeader } from "./ProfileSectionHeader";
import type { SectionQuery } from "./SectionError";

const PAGE = 30;

export function ProfileRepos({
  login,
  isOrg,
  repos,
}: {
  login: string;
  isOrg: boolean;
  repos: SectionQuery<Listed<ProfileRepo>>;
}) {
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState<RepoKind>("all");
  const [sort, setSort] = useState<RepoSort>("recent");
  const [shown, setShown] = useState(PAGE);

  const all = repos.data?.items;
  const filtered = useMemo(
    () => listRepos(all ?? [], { query, kind, sort }),
    [all, query, kind, sort],
  );
  // Only the kinds this account has: "Private" on someone else's page is noise.
  const kinds = useMemo(
    () =>
      REPO_KINDS.map((option) => ({
        ...option,
        count: (all ?? []).filter((repo) => isKind(repo, option.id)).length,
      })).filter((option) => option.id === "all" || option.id === kind || option.count > 0),
    [all, kind],
  );
  const searchAll = `${query.trim()} ${isOrg ? "org" : "user"}:${login}`.trim();
  const searchLink = (
    <Button size="sm" variant="secondary" asChild>
      <Link to="/search" search={{ q: searchAll, type: "repositories" }}>
        <Search data-icon="inline-start" />
        Search all of {login}
      </Link>
    </Button>
  );
  const kindLabel = kinds.find((option) => option.id === kind)?.label ?? "All";
  const sortLabel = REPO_SORTS.find((option) => option.id === sort)?.label ?? "";

  return (
    <section aria-label="Repositories" className="flex flex-col gap-3">
      <ProfileSectionHeader
        title="Repositories"
        count={all && !repos.data?.more ? filtered.length : undefined}
        icon={<BookMarked className="size-3.5" />}
      />

      <div className="flex flex-wrap items-center gap-2 rounded-lg bg-muted p-2">
        <InputGroup className="h-7 min-w-48 flex-1 bg-background">
          <InputGroupAddon>
            <Search aria-hidden />
          </InputGroupAddon>
          <InputGroupInput
            type="search"
            aria-label="Find a repository"
            placeholder="Find a repository"
            autoComplete="off"
            spellCheck={false}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setShown(PAGE);
            }}
          />
        </InputGroup>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="sm" aria-label={`Type: ${kindLabel}`}>
              {kindLabel}
              <ChevronDown data-icon="inline-end" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuRadioGroup
              value={kind}
              onValueChange={(value) => {
                setKind(value as RepoKind);
                setShown(PAGE);
              }}
            >
              {kinds.map((option) => (
                <DropdownMenuRadioItem key={option.id} value={option.id}>
                  <span className="flex-1">{option.label}</span>
                  <span className="ml-4 font-mono text-caption tabular-nums text-muted-foreground">
                    {option.count}
                  </span>
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="sm" aria-label={`Sort: ${sortLabel}`}>
              <ArrowDownWideNarrow data-icon="inline-start" />
              {sortLabel}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuRadioGroup
              value={sort}
              onValueChange={(value) => setSort(value as RepoSort)}
            >
              {REPO_SORTS.map((option) => (
                <DropdownMenuRadioItem key={option.id} value={option.id}>
                  {option.label}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {!all && repos.error ? (
        <ErrorState
          title="Couldn't load repositories"
          error={repos.error}
          onRetry={() => void repos.refetch()}
        />
      ) : !all ? (
        <RepoListSkeleton />
      ) : filtered.length === 0 ? (
        all.length === 0 ? (
          <EmptyState
            icon={BookMarked}
            title="No repositories"
            description={`${login} has no repositories you can see.`}
          />
        ) : (
          <EmptyState
            icon={Search}
            title="No matching repositories"
            description={
              repos.data?.more
                ? `Only the ${all.length} most recently pushed are listed here.`
                : undefined
            }
            action={
              <div className="flex flex-wrap items-center justify-center gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setQuery("");
                    setKind("all");
                  }}
                >
                  Clear filters
                </Button>
                {repos.data?.more && searchLink}
              </div>
            }
          />
        )
      ) : (
        <>
          <div className="flex flex-col gap-1">
            {filtered.slice(0, shown).map((repo) => (
              <RepoRow key={repo.id} repo={repo} />
            ))}
          </div>
          {filtered.length > shown ? (
            <Button
              variant="secondary"
              size="sm"
              className="self-center"
              onClick={() => setShown((count) => count + PAGE)}
            >
              Show {Math.min(PAGE, filtered.length - shown)} more of {filtered.length}
            </Button>
          ) : (
            repos.data?.more && (
              <div className="flex flex-wrap items-center justify-center gap-3 py-2 text-ui text-muted-foreground">
                These are the {all.length} most recently pushed.
                {searchLink}
              </div>
            )
          )}
        </>
      )}
    </section>
  );
}

function RepoListSkeleton() {
  return (
    <SkeletonGroup label="Loading repositories" className="skeleton-fade flex flex-col gap-1">
      {[72, 58, 80, 46, 64].map((width) => (
        <div key={width} className="flex items-center gap-3 px-4 py-3">
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <Skeleton className="h-3.5" style={{ width: `${width / 2}%` }} />
            <Skeleton className="h-3" style={{ width: `${width}%` }} />
          </div>
          <Skeleton className="hidden h-3 w-16 @3xl/pane:block" />
        </div>
      ))}
    </SkeletonGroup>
  );
}
