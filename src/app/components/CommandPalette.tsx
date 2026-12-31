import { useRouterState } from "@tanstack/react-router";
import { defaultFilter } from "cmdk";
import {
  BookMarked,
  CheckCircle2,
  CircleDot,
  Code2,
  Command as CommandIcon,
  FilePlus,
  FileText,
  Folder,
  FolderKanban,
  GitBranch,
  GitCommitHorizontal,
  GitPullRequest,
  Home,
  Inbox,
  Keyboard,
  LogOut,
  type LucideIcon,
  Palette as PaletteIcon,
  Play,
  Plus,
  Search,
  Settings,
  Tag,
  Trash2,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandShortcut,
} from "@/app/components/ui/command";
import { Kbd } from "@/app/components/ui/kbd";
import {
  parsePaletteQuery,
  rankRepoPaths,
  useCodeSearch,
  useCommandPaletteSearch,
  useRecentItems,
  useRepoTree,
} from "@/app/hooks/useCommandPaletteItems";
import { useEntityPaletteCommands } from "@/app/hooks/useEntityPaletteCommands";
import { useKeybindings } from "@/app/hooks/useKeybindings";
import { useRepos } from "@/app/hooks/useRepos";
import { useWorkspacePaletteCommands } from "@/app/hooks/useWorkspacePaletteCommands";
import { track } from "@/app/lib/analytics";
import { logout } from "@/app/lib/auth";
import { cn } from "@/app/lib/cn";
import { paletteTarget } from "@/app/lib/paletteTarget";
import { clearRecentItems, pushRecentItem, type RecentItem } from "@/app/lib/recentItems";
import { MOD_KEY } from "@/app/lib/shortcuts";
import { openOrJump, openToSide, replaceFocusedTab } from "@/app/lib/tabActions";
import { THEME_OPTIONS } from "@/app/lib/themeCatalog";
import { formatRelativeTime } from "@/app/lib/time";
import { useCommandPalette, useCommandPaletteStore } from "@/app/stores/commandPalette";
import { useKeyboardHelpStore } from "@/app/stores/keyboardHelp";
import { useThemeStore } from "@/app/stores/theme";

// ─── Types ───────────────────────────────────────────────────────────────────

type PaletteCommand = {
  id: string;
  label: string;
  icon: LucideIcon;
  keywords?: string[];
  shortcut?: string;
  run: () => void;
  disabled?: boolean;
  /** Dynamic layout destinations must never enter ordinary page-aware telemetry. */
  workspace?: boolean;
};

type RepoContext = { owner: string; repo: string } | null;

// ─── Command builder ─────────────────────────────────────────────────────────
// Returns a flat array of all available commands. cmdk handles the filtering.

type NavigationIntent = "jump" | "side" | "replace";

function repoCodeHref(
  owner: string,
  repo: string,
  path: string,
  kind: "file" | "dir",
  query?: string,
) {
  const params = new URLSearchParams();
  if (path) params.set("path", path);
  if (kind === "file") params.set("view", "blob");
  if (query?.trim()) params.set("q", query.trim());
  const qs = params.toString();
  return `/${owner}/${repo}/code${qs ? `?${qs}` : ""}`;
}

function buildCommands(
  close: () => void,
  repoContext: RepoContext,
  navigateTo: (href: string) => void,
): { actions: PaletteCommand[]; themes: PaletteCommand[] } {
  const goTo = (path: string) => () => {
    close();
    navigateTo(path);
  };
  const r = repoContext;
  const base = r ? `/${r.owner}/${r.repo}` : null;
  const repoKw = r ? [r.owner, r.repo] : [];

  const actions: PaletteCommand[] = [
    {
      id: "nav:home",
      label: "Inbox",
      icon: Inbox,
      keywords: ["home", "notifications"],
      shortcut: "g h",
      run: goTo("/"),
    },
    {
      id: "nav:your-work",
      label: "Your work",
      icon: Home,
      keywords: ["assigned", "review requests", "my pull requests", "dashboard"],
      run: goTo("/?view=work"),
    },
    {
      id: "nav:search",
      label: "Search GitHub",
      icon: Search,
      keywords: ["find", "repositories", "code", "people"],
      shortcut: "g s",
      run: goTo("/search"),
    },
    {
      id: "nav:projects",
      label: "All projects",
      icon: FolderKanban,
      keywords: ["planning", "tasks"],
      run: goTo("/projects"),
    },
    {
      id: "nav:settings",
      label: "Settings",
      icon: Settings,
      keywords: ["preferences", "theme", "account"],
      run: goTo("/settings"),
    },
    ...(r && base
      ? [
          {
            id: "nav:repo-projects",
            label: "Repository projects",
            icon: FolderKanban,
            keywords: ["planning", ...repoKw],
            run: goTo(`${base}/projects`),
          },
          {
            id: "nav:issues",
            label: "Issues",
            icon: CircleDot,
            keywords: ["bugs", ...repoKw],
            shortcut: "g i",
            run: goTo(`${base}/issues`),
          },
          {
            id: "nav:pulls",
            label: "Pull requests",
            icon: GitPullRequest,
            keywords: ["prs", "merge", ...repoKw],
            shortcut: "g p",
            run: goTo(`${base}/pulls`),
          },
          {
            id: "nav:code",
            label: "Code",
            icon: Code2,
            keywords: ["source", "files", "tree", ...repoKw],
            shortcut: "g c",
            run: goTo(`${base}/code`),
          },
          {
            id: "action:new-issue",
            label: `New issue in ${r.owner}/${r.repo}`,
            icon: FilePlus,
            keywords: ["create", "bug", "report"],
            run: goTo(`${base}/issues/new`),
          },
          ...(
            [
              ["commits", "Commits", GitCommitHorizontal, "history log"],
              ["branches", "Branches", GitBranch, "refs"],
              ["actions", "Actions", Play, "workflows runs ci checks"],
              ["releases", "Releases", Tag, "tags versions"],
              ["compare/", "New pull request", GitPullRequest, "create compare open pr"],
            ] as const
          ).map(([path, label, icon, words]) => ({
            id: `nav:${path}`,
            label,
            icon,
            keywords: [...words.split(" "), ...repoKw],
            run: goTo(`${base}/${path}`),
          })),
        ]
      : []),
    {
      id: "nav:new-repo",
      label: "New repository",
      icon: Plus,
      keywords: ["create"],
      run: goTo("/new"),
    },
    {
      id: "action:shortcuts",
      label: "Keyboard shortcuts",
      icon: Keyboard,
      keywords: ["help", "keys"],
      shortcut: "?",
      run: () => {
        close();
        useKeyboardHelpStore.getState().setOpen(true);
      },
    },
    {
      id: "action:clear-recent",
      label: "Clear recent items",
      icon: Trash2,
      keywords: ["history", "reset"],
      run: () => {
        void clearRecentItems();
        close();
      },
    },
    {
      id: "action:sign-out",
      label: "Sign out",
      icon: LogOut,
      keywords: ["logout", "exit"],
      run: () => {
        close();
        logout();
      },
    },
  ];

  const themes: PaletteCommand[] = THEME_OPTIONS.map((t) => ({
    id: `theme:${t.id}`,
    label: t.name,
    icon: PaletteIcon,
    keywords: ["theme", "appearance", "color", ...t.keywords],
    run: () => {
      useThemeStore.getState().setTheme(t.palette, t.preference);
      close();
    },
  }));

  return { actions, themes };
}

// ─── Component ───────────────────────────────────────────────────────────────

export function CommandPalette() {
  const open = useCommandPaletteStore((s) => s.open);
  const setOpen = useCommandPaletteStore((s) => s.setOpen);
  const { close, toggle } = useCommandPalette();
  const navigationIntent = useRef<NavigationIntent>("jump");
  const navigateTo = useCallback((href: string) => {
    const intent = navigationIntent.current;
    navigationIntent.current = "jump";
    if (intent === "side") openToSide(href);
    else if (intent === "replace") replaceFocusedTab(href);
    else openOrJump(href);
  }, []);

  // Close on route change
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  // Files are searched on the branch the page shows.
  const branch = useRouterState({
    select: (s) => {
      const value = (s.location.search as { branch?: unknown }).branch;
      return value == null || value === "" ? "HEAD" : String(value);
    },
  });
  const prevPath = useRef(pathname);
  useEffect(() => {
    if (prevPath.current !== pathname) {
      prevPath.current = pathname;
      useCommandPaletteStore.getState().closePalette();
    }
  }, [pathname]);

  // Repo context from URL
  const repoContext = useMemo<RepoContext>(() => {
    const parts = pathname.split("/").filter(Boolean);
    if (parts.length < 2) return null;
    if (pathname.startsWith("/projects/users/") || pathname.startsWith("/projects/orgs/"))
      return null;
    if (["login", "new", "playground", "projects", "search", "settings", "w"].includes(parts[0]!))
      return null;
    return { owner: parts[0]!, repo: parts[1]! };
  }, [pathname]);

  // ⌘K + vim-style navigation shortcuts
  const shortcuts = useMemo(
    () => ({
      "⌘k": toggle,
      "g h": () => openOrJump("/"),
      "g s": () => openOrJump("/search"),
      "g i": () => {
        if (repoContext) openOrJump(`/${repoContext.owner}/${repoContext.repo}/issues`);
      },
      "g p": () => {
        if (repoContext) openOrJump(`/${repoContext.owner}/${repoContext.repo}/pulls`);
      },
      "g c": () => {
        if (repoContext) openOrJump(`/${repoContext.owner}/${repoContext.repo}/code`);
      },
    }),
    [toggle, repoContext],
  );
  useKeybindings(shortcuts);

  // Query + mode
  const [query, setQuery] = useState("");
  const mode = parsePaletteQuery(query);
  const hasQuery = query.trim().length > 0;

  // Data sources
  const recent = useRecentItems(5);
  const repos = useRepos();
  const issueQuery = mode.kind === "issues" ? mode.query : "";
  const fileQuery = mode.kind === "files" ? mode.query : "";
  const issueSearchEnabled = mode.kind === "issues";
  const codeSearchEnabled = mode.kind === "files";
  const search = useCommandPaletteSearch(issueQuery, {
    enabled: issueSearchEnabled,
    repoContext: repoContext,
  });
  const repoTree = useRepoTree(repoContext?.owner ?? "", repoContext?.repo ?? "", branch, {
    enabled: !!repoContext && codeSearchEnabled && fileQuery.length > 0,
  });
  const fileResults = useMemo(
    () => rankRepoPaths(repoTree.data, fileQuery, 12),
    [repoTree.data, fileQuery],
  );
  const codeSearch = useCodeSearch(fileQuery, repoContext, { enabled: codeSearchEnabled });
  const repoItems = useMemo(() => {
    const data = repos.data ?? [];
    return hasQuery ? data : data.slice(0, 50);
  }, [repos.data, hasQuery]);
  const { actions, themes } = useMemo(
    () => buildCommands(close, repoContext, navigateTo),
    [close, repoContext, navigateTo],
  );
  const layoutActions = useWorkspacePaletteCommands(open, close);
  const entityActions = useEntityPaletteCommands(open, pathname, close, navigateTo);
  const target = mode.kind === "all" ? paletteTarget(query) : null;
  // Layout commands rank below pages, repos and search results, so a word
  // like "island" or "tab" never pushes the content being looked for away.
  const filter = useMemo(() => {
    const layout = new Set(layoutActions.map(commandValue));
    const themeValues = new Set(themes.map(commandValue));
    return (value: string, search: string, keywords?: string[]) => {
      // Scattered letters match nearly any theme ("readme" → "Ember Dark").
      if (themeValues.has(value)) {
        const text = [value, ...(keywords ?? [])].join(" ").toLowerCase();
        if (
          !search
            .toLowerCase()
            .split(/\s+/)
            .every((word) => text.includes(word))
        )
          return 0;
      }
      const score = defaultFilter(value, search, keywords);
      return layout.has(value) ? score * 0.25 : score;
    };
  }, [layoutActions, themes]);

  // Track opens + reset query on close.
  const wasOpen = useRef(open);
  useEffect(() => {
    if (open && !wasOpen.current) track("command_palette_opened", { hasRepo: !!repoContext });
    wasOpen.current = open;
    if (!open) setQuery("");
  }, [open, repoContext]);

  // Navigation helper — push to recents + open tab
  const go = useCallback(
    (item: Omit<RecentItem, "visitedAt">) => {
      track("command_palette_result_selected", { kind: item.kind });
      void pushRecentItem(item);
      close();
      navigateTo(item.href);
    },
    [close, navigateTo],
  );

  const jumpToNumber = useCallback(
    (num: number) => {
      if (!repoContext) return;
      go({
        id: `issue:${repoContext.owner}/${repoContext.repo}#${num}`,
        kind: "issue",
        label: `#${num}`,
        href: `/${repoContext.owner}/${repoContext.repo}/issues/${num}`,
        meta: `${repoContext.owner}/${repoContext.repo}`,
      });
    },
    [repoContext, go],
  );

  // Section visibility
  const numberMode = mode.kind === "number";
  const fileMode = mode.kind === "files";
  const showRecent = mode.kind === "all" && recent.length > 0 && !hasQuery;
  const showCommands = mode.kind === "all" || mode.kind === "actions";
  const showThemes = mode.kind === "actions" || (mode.kind === "all" && hasQuery);
  const searchQuery = mode.kind === "number" || mode.kind === "actions" ? "" : mode.query;
  const searchLinks = useMemo(() => {
    const q = searchQuery;
    if (!q) return [];
    const link = (type: string, text: string) =>
      `/search?${new URLSearchParams({ type, q: text })}`;
    const here = repoContext ? `repo:${repoContext.owner}/${repoContext.repo}` : "";
    const where = repoContext?.repo;
    if (mode.kind === "files")
      return [
        ...(here ? [{ label: `Search code in ${where}`, href: link("code", `${q} ${here}`) }] : []),
        { label: "Search code on GitHub", href: link("code", q) },
      ];
    if (mode.kind === "issues")
      return [
        ...(here
          ? [{ label: `Search issues in ${where}`, href: link("issues", `${q} ${here}`) }]
          : []),
        { label: "Search issues on GitHub", href: link("issues", q) },
        { label: "Search pull requests on GitHub", href: link("pulls", q) },
      ];
    if (mode.kind === "repos")
      return [{ label: "Search repositories on GitHub", href: link("repositories", q) }];
    return [
      { label: "Search GitHub", href: link("repositories", q) },
      ...(here ? [{ label: `Search code in ${where}`, href: link("code", `${q} ${here}`) }] : []),
    ];
  }, [mode.kind, searchQuery, repoContext]);
  const showRepos = mode.kind === "all" || mode.kind === "repos";
  const showFilePaths =
    fileMode &&
    !!repoContext &&
    (fileResults.length > 0 || repoTree.isFetching || repoTree.isError);
  const showCodeMatches =
    fileMode &&
    !!repoContext &&
    fileQuery.length >= 3 &&
    ((codeSearch.data?.length ?? 0) > 0 || codeSearch.isFetching || codeSearch.isError);
  const showSearch = issueSearchEnabled && issueQuery.length >= 2;
  const shouldFilter = mode.kind === "all" || mode.kind === "actions" || mode.kind === "repos";
  const searchAnnouncement =
    mode.kind === "issues"
      ? search.isFetching
        ? "Searching issues and pull requests…"
        : `${search.data?.length ?? 0} issue and pull request results`
      : mode.kind === "files"
        ? repoTree.isFetching || codeSearch.isFetching
          ? "Searching files and code…"
          : `${fileResults.length + (codeSearch.data?.length ?? 0)} file and code results`
        : "";

  return (
    <CommandDialog
      open={open}
      onOpenChange={setOpen}
      title="Command palette"
      description="Search, navigate, or run a command"
      shouldFilter={shouldFilter}
      filter={filter}
    >
      <div
        onKeyDownCapture={(e) => {
          if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
          navigationIntent.current =
            e.metaKey || e.ctrlKey ? "replace" : e.altKey ? "side" : "jump";
          // Keep the intent through React's separate capture/bubble listeners.
          // A microtask can run before cmdk's bubble handler selects the result.
          setTimeout(() => {
            navigationIntent.current = "jump";
          });
          if (numberMode) {
            e.preventDefault();
            e.stopPropagation();
            jumpToNumber(mode.number);
          }
        }}
        onClickCapture={(e) => {
          navigationIntent.current =
            e.metaKey || e.ctrlKey ? "replace" : e.altKey ? "side" : "jump";
          setTimeout(() => {
            navigationIntent.current = "jump";
          });
        }}
      >
        <CommandInput
          value={query}
          onValueChange={setQuery}
          placeholder={
            repoContext
              ? "Search, > commands, @ repos, # issues, / code…"
              : "Search, > commands, @ repos, # issues…"
          }
        />
        <span className="sr-only" aria-live="polite" aria-atomic="true">
          {searchAnnouncement}
        </span>

        <CommandList>
          <CommandEmpty>
            {numberMode
              ? repoContext
                ? `Press ↵ to open #${mode.number} in ${repoContext.owner}/${repoContext.repo}`
                : "Open a repo first to jump to an issue number."
              : fileMode && !repoContext
                ? "Open a repo first to search files and code."
                : mode.kind === "issues" && mode.query.length < 2
                  ? "Type at least 2 characters to search issues and PRs."
                  : fileMode && fileQuery.length < 1
                    ? "Type a file path or code term."
                    : mode.kind === "all" && hasQuery
                      ? "No commands or repos found. Use # for issues/PRs or / for code."
                      : "No results found."}
          </CommandEmpty>

          {/* ── Recent ── */}
          {showRecent && (
            <CommandGroup heading="Recent">
              {recent.map((item) => (
                <CommandItem
                  key={`recent-${item.id}`}
                  value={`recent ${item.label} ${item.href} ${item.kind}`}
                  onSelect={() => go(item)}
                >
                  <RecentIcon kind={item.kind} />
                  <span
                    className={cn(
                      "min-w-0 flex-1 truncate",
                      // Repo names, paths and bare numbers are identifiers; page, issue and PR labels are titles.
                      (item.kind === "file" || /^[^\s/]+\/[^\s/]+$|^#\d+$/.test(item.label)) &&
                        "font-mono tabular-nums",
                    )}
                  >
                    {item.label}
                  </span>
                  <CommandShortcut>
                    {formatRelativeTime(new Date(item.visitedAt).toISOString())}
                  </CommandShortcut>
                </CommandItem>
              ))}
            </CommandGroup>
          )}

          {/* ── A page the query names outright ── */}
          {target && (
            <CommandGroup heading="Open">
              <CommandItem
                value={query.trim()}
                onSelect={() => {
                  track("command_palette_command_selected", { id: "open-target" });
                  close();
                  navigateTo(target.href);
                }}
              >
                <BookMarked />
                <span className="min-w-0 flex-1 truncate font-mono">{target.label}</span>
              </CommandItem>
            </CommandGroup>
          )}

          {showCommands && entityActions.length > 0 && (
            <CommandGroup heading="This page">
              {entityActions.map((cmd) => (
                <CommandRow key={cmd.id} cmd={cmd} />
              ))}
            </CommandGroup>
          )}

          {/* ── Commands ── */}
          {showCommands && (
            <CommandGroup heading="Commands">
              {actions.map((cmd) => (
                <CommandRow key={cmd.id} cmd={cmd} />
              ))}
            </CommandGroup>
          )}
          {showCommands && (
            <CommandGroup heading="Layout">
              {layoutActions.map((cmd) => (
                <CommandRow key={cmd.id} cmd={cmd} />
              ))}
            </CommandGroup>
          )}

          {/* ── Themes — only with a query or in > mode ── */}
          {showThemes && (
            <CommandGroup heading="Themes">
              {themes.map((cmd) => (
                <CommandRow key={cmd.id} cmd={cmd} />
              ))}
            </CommandGroup>
          )}

          {/* ── File paths ── */}
          {showFilePaths && repoContext && (
            <CommandGroup
              forceMount
              heading={
                <span className="flex items-center justify-between">
                  <span>Files</span>
                  {repoTree.isFetching && (
                    <span className="motion-safe:animate-pulse text-micro uppercase tracking-widest text-muted-foreground">
                      indexing…
                    </span>
                  )}
                </span>
              }
            >
              {repoTree.isFetching && fileResults.length === 0 && (
                <StatusCommandItem icon={Folder} label="Indexing repository tree…" />
              )}
              {repoTree.isError && (
                <StatusCommandItem icon={Folder} label="Couldn't list the repository's files." />
              )}
              {fileResults.map((hit) => (
                <CommandItem
                  key={`file-${hit.sha}-${hit.path}`}
                  forceMount
                  value={`/ ${hit.path} ${repoContext.owner}/${repoContext.repo}`}
                  onSelect={() =>
                    go({
                      id: `file:${repoContext.owner}/${repoContext.repo}:${hit.path}`,
                      kind: "file",
                      label: hit.path,
                      href: repoCodeHref(repoContext.owner, repoContext.repo, hit.path, hit.kind),
                      meta: `${repoContext.owner}/${repoContext.repo}`,
                    })
                  }
                >
                  {hit.kind === "dir" ? <Folder /> : <FileText />}
                  <span className="min-w-0 flex-1 truncate font-mono text-caption">{hit.path}</span>
                  <CommandShortcut>{hit.kind === "dir" ? "folder" : "file"}</CommandShortcut>
                </CommandItem>
              ))}
            </CommandGroup>
          )}

          {/* ── Code matches ── */}
          {showCodeMatches && repoContext && (
            <CommandGroup
              forceMount
              heading={
                <span className="flex items-center justify-between">
                  <span>Code matches</span>
                  {codeSearch.isFetching && (
                    <span className="motion-safe:animate-pulse text-micro uppercase tracking-widest text-muted-foreground">
                      searching…
                    </span>
                  )}
                </span>
              }
            >
              {codeSearch.isFetching && !codeSearch.data?.length && (
                <StatusCommandItem icon={Code2} label="Searching code…" />
              )}
              {codeSearch.isError && (
                <StatusCommandItem icon={Code2} label="Couldn't search code." />
              )}
              {(codeSearch.data ?? []).map((hit) => (
                <CommandItem
                  key={`code-${hit.id}`}
                  forceMount
                  value={`/ code ${hit.path} ${hit.name} ${hit.repositoryFullName}`}
                  onSelect={() =>
                    go({
                      id: `file:${hit.repositoryFullName}:${hit.path}`,
                      kind: "file",
                      label: hit.path,
                      href: repoCodeHref(
                        repoContext.owner,
                        repoContext.repo,
                        hit.path,
                        "file",
                        fileQuery,
                      ),
                      meta: hit.repositoryFullName,
                    })
                  }
                >
                  <Code2 />
                  <span className="min-w-0 flex-1 truncate font-mono text-caption">{hit.path}</span>
                  <CommandShortcut>{hit.repositoryFullName}</CommandShortcut>
                </CommandItem>
              ))}
            </CommandGroup>
          )}

          {/* ── Repos ── */}
          {showRepos && repos.isError && !repos.data && (
            <CommandGroup forceMount heading="Repos">
              <StatusCommandItem icon={BookMarked} label="Couldn't load your repositories." />
            </CommandGroup>
          )}
          {showRepos && repoItems.length > 0 && (
            <CommandGroup heading="Repos">
              {repoItems.map((r) => (
                <CommandItem
                  key={`repo-${r.id}`}
                  value={`@ ${r.fullName} ${r.language ?? ""}`}
                  onSelect={() =>
                    go({
                      id: `repo:${r.fullName}`,
                      kind: "repo",
                      label: r.fullName,
                      href: `/${r.owner.login}/${r.name}`,
                      meta: r.language ?? undefined,
                    })
                  }
                >
                  <BookMarked />
                  <span className="min-w-0 flex-1 truncate font-mono tabular-nums">
                    {r.fullName}
                  </span>
                  <CommandShortcut>{r.language ?? formatRelativeTime(r.pushedAt)}</CommandShortcut>
                </CommandItem>
              ))}
            </CommandGroup>
          )}

          {/* ── Search results ── */}
          {showSearch && (
            <CommandGroup
              forceMount
              heading={
                <span className="flex items-center justify-between">
                  <span>
                    {repoContext && mode.kind === "issues"
                      ? "Current repo issues & PRs"
                      : "Issues & PRs"}
                  </span>
                  {search.isFetching && (
                    <span className="motion-safe:animate-pulse text-micro uppercase tracking-widest text-muted-foreground">
                      searching…
                    </span>
                  )}
                </span>
              }
            >
              {search.isFetching && !search.data?.length && (
                <StatusCommandItem icon={CircleDot} label="Searching issues and PRs…" />
              )}
              {search.isError && (
                <StatusCommandItem icon={CircleDot} label="Couldn't search issues and PRs." />
              )}
              {(search.data ?? []).map((hit) => {
                const Icon =
                  hit.kind === "pr"
                    ? GitPullRequest
                    : hit.state === "open"
                      ? CircleDot
                      : CheckCircle2;
                return (
                  <CommandItem
                    key={`hit-${hit.id}`}
                    forceMount
                    value={`${hit.repoFullName} #${hit.number} ${hit.title}`}
                    onSelect={() =>
                      go({
                        id: `${hit.kind}:${hit.repoFullName}#${hit.number}`,
                        kind: hit.kind,
                        label: hit.title,
                        href: hit.href,
                        meta: `${hit.repoFullName} · #${hit.number}`,
                      })
                    }
                  >
                    <Icon
                      className={cn(
                        hit.state === "open" ? "text-success" : "text-muted-foreground",
                      )}
                    />
                    <span className="font-mono text-caption tabular-nums text-muted-foreground">
                      #{hit.number}
                    </span>
                    <span className="min-w-0 flex-1 truncate">{hit.title}</span>
                    <CommandShortcut>{hit.repoFullName}</CommandShortcut>
                  </CommandItem>
                );
              })}
            </CommandGroup>
          )}

          {/* ── Search on GitHub ── */}
          {searchLinks.length > 0 && (
            <CommandGroup forceMount heading="Search">
              {searchLinks.map((item) => (
                <CommandItem
                  key={item.label}
                  forceMount
                  value={`search-page ${item.href}`}
                  onSelect={() => {
                    track("command_palette_command_selected", { id: "search-page" });
                    close();
                    navigateTo(item.href);
                  }}
                >
                  <Search />
                  <span className="shrink-0">{item.label}</span>
                  <span className="min-w-0 flex-1 truncate text-muted-foreground">
                    “{searchQuery}”
                  </span>
                </CommandItem>
              ))}
            </CommandGroup>
          )}
        </CommandList>

        {/* ── Footer ── */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-border px-3 py-2">
          <FooterHint keys={["↵"]} label="open or jump" />
          <FooterHint keys={["Alt", "↵"]} label="to side" />
          <FooterHint keys={[MOD_KEY, "↵"]} label="replace" />
          <span className="flex-1" />
          <FooterHint keys={[">"]} label="commands" />
          <FooterHint keys={["@"]} label="repos" />
          <FooterHint keys={["#"]} label="issues" />
          {repoContext && <FooterHint keys={["/"]} label="code" />}
          <FooterHint keys={["esc"]} label="close" />
        </div>
      </div>
    </CommandDialog>
  );
}

// ─── Subcomponents ───────────────────────────────────────────────────────────

function commandValue(cmd: PaletteCommand): string {
  return `> ${cmd.label} ${cmd.keywords?.join(" ") ?? ""}`;
}

function CommandRow({ cmd }: { cmd: PaletteCommand }) {
  const Icon = cmd.icon;
  return (
    <CommandItem
      aria-label={cmd.label}
      disabled={cmd.disabled}
      value={commandValue(cmd)}
      onSelect={() => {
        if (!cmd.workspace) track("command_palette_command_selected", { id: cmd.id });
        cmd.run();
      }}
    >
      <Icon />
      <span className="min-w-0 flex-1 truncate">{cmd.label}</span>
      {cmd.shortcut && (
        <CommandShortcut>
          <ShortcutKeys chord={cmd.shortcut} />
        </CommandShortcut>
      )}
    </CommandItem>
  );
}

function StatusCommandItem({ icon: Icon, label }: { icon: LucideIcon; label: string }) {
  return (
    <CommandItem forceMount disabled value={`status ${label}`}>
      <Icon />
      <span className="min-w-0 flex-1 truncate text-muted-foreground">{label}</span>
    </CommandItem>
  );
}

const RECENT_ICONS: Record<string, LucideIcon> = {
  pr: GitPullRequest,
  issue: CircleDot,
  action: CommandIcon,
  repo: BookMarked,
  file: FileText,
};

function RecentIcon({ kind }: { kind: RecentItem["kind"] }) {
  const Icon = RECENT_ICONS[kind] ?? CommandIcon;
  return <Icon />;
}

function ShortcutKeys({ chord }: { chord: string }) {
  return (
    <span className="inline-flex items-center gap-0.75">
      {chord.split(" ").map((k) => (
        <Kbd key={k}>{k === "⌘" ? MOD_KEY : k}</Kbd>
      ))}
    </span>
  );
}

function FooterHint({ keys, label }: { keys: string[]; label: string }) {
  return (
    <span className="inline-flex items-center gap-1 text-muted-foreground">
      {keys.map((k) => (
        <Kbd key={k}>{k}</Kbd>
      ))}
      <span className="whitespace-nowrap text-micro">{label}</span>
    </span>
  );
}
