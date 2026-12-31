import { useNavigate } from "@tanstack/react-router";
import { type ReactNode, type SyntheticEvent, useCallback } from "react";
import type { MarkdownAssetContext } from "@/app/components/GithubMarkdown";
import { relativeLinkHref } from "@/app/components/repo/markupLinks";

/**
 * Relative links in a repository document (`../guide.md`) point at files, not
 * at pages of this app. They are resolved when someone reaches for one, before
 * any click, so opening in a new tab or to the side works as well.
 */
export function RepoLinks({
  context,
  children,
}: {
  context: MarkdownAssetContext;
  children: ReactNode;
}) {
  const navigate = useNavigate();
  const { owner, repo, ref, basePath } = context;

  const resolve = useCallback(
    (event: SyntheticEvent): string | null => {
      if (!(event.target instanceof Element)) return null;
      const link = event.target.closest("a");
      const written = link?.getAttribute("href");
      if (!link || !written) return null;
      if (link.dataset.repoLink === written) return written;
      const href = relativeLinkHref(written, { owner, repo, ref, basePath });
      if (!href) return null;
      link.setAttribute("href", href);
      link.removeAttribute("target");
      link.dataset.repoLink = href;
      return href;
    },
    [owner, repo, ref, basePath],
  );

  return (
    <div
      className="contents"
      onPointerOverCapture={resolve}
      onFocusCapture={resolve}
      onClickCapture={(event) => {
        const href = resolve(event);
        const modified = event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;
        if (!href || modified || event.button !== 0) return;
        event.preventDefault();
        event.stopPropagation();
        void navigate({ href });
      }}
    >
      {children}
    </div>
  );
}
