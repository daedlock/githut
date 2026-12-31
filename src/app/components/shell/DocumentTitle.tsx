import { useRouterState } from "@tanstack/react-router";
import { useEffect } from "react";
import { getDocumentTitle } from "@/app/lib/tabMeta";
import { useTabTitlesStore } from "@/app/stores/tabTitles";

/** The browser tab says what the page is: a pull request by its title, once known. */
export function DocumentTitle() {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const [, owner, repo, kind, number] =
    /^\/([^/]+)\/([^/]+)\/(pull|pr|review|issues)\/(\d+)/.exec(pathname) ?? [];
  const key = number ? `${owner}/${repo}/${kind === "issues" ? "issue" : "pull"}/${number}` : "";
  const title = useTabTitlesStore((state) =>
    key ? state.entries[key]?.split("\u0000")[1] : undefined,
  );

  useEffect(() => {
    document.title = title
      ? `${title} · ${owner}/${repo}#${number} · GitHut`
      : getDocumentTitle(pathname);
  }, [pathname, title, owner, repo, number]);

  return null;
}
