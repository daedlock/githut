import { useRouterState } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/app/components/ui/dialog";
import { Input } from "@/app/components/ui/input";
import { Kbd } from "@/app/components/ui/kbd";
import { useKeybindings } from "@/app/hooks/useKeybindings";
import { MOD_KEY } from "@/app/lib/shortcuts";
import { useKeyboardHelpStore } from "@/app/stores/keyboardHelp";

type Scope = "global" | "palette" | "tabs" | "diff" | "list" | "inbox" | "writing" | "projects";

type Shortcut = {
  /** Keys separated by spaces; `⌘` stands for the platform's main modifier. */
  chord: string;
  label: string;
  scope: Scope;
};

const SHORTCUTS: readonly Shortcut[] = [
  { chord: "⌘ K", label: "Open the command palette", scope: "global" },
  { chord: "⌘ B", label: "Show or hide the sidebar", scope: "global" },
  { chord: "?", label: "Show these shortcuts", scope: "global" },
  { chord: "g h", label: "Go to Inbox", scope: "global" },
  { chord: "g s", label: "Go to Search", scope: "global" },
  { chord: "g c", label: "Go to the repository's code", scope: "global" },
  { chord: "g i", label: "Go to the repository's issues", scope: "global" },
  { chord: "g p", label: "Go to the repository's pull requests", scope: "global" },

  { chord: "Enter", label: "Open, or go to the tab that has it", scope: "palette" },
  { chord: "Alt Enter", label: "Open to the side", scope: "palette" },
  { chord: "⌘ Enter", label: "Open in the current tab", scope: "palette" },
  { chord: ">", label: "Commands only", scope: "palette" },
  { chord: "@", label: "Repositories only", scope: "palette" },
  { chord: "#", label: "Issues and pull requests, or a number", scope: "palette" },
  { chord: "/", label: "Files and code in the repository", scope: "palette" },

  { chord: "⇧ Click", label: "Open a link in a new tab", scope: "tabs" },
  { chord: "Alt Click", label: "Open a link to the side", scope: "tabs" },
  { chord: "Alt W", label: "Close the tab", scope: "tabs" },
  { chord: "Alt ⇧ T", label: "Reopen the last closed tab", scope: "tabs" },
  { chord: "Alt [", label: "Previous tab", scope: "tabs" },
  { chord: "Alt ]", label: "Next tab", scope: "tabs" },
  { chord: "Alt 1–8", label: "Go to tab 1 to 8", scope: "tabs" },
  { chord: "Alt 9", label: "Go to the last tab", scope: "tabs" },
  { chord: "Alt \\", label: "Split the island to the right", scope: "tabs" },
  { chord: "Alt ⇧ ←↑↓→", label: "Focus the neighbouring island", scope: "tabs" },
  { chord: "←↑↓→", label: "Resize the focused gap (⇧ for larger steps)", scope: "tabs" },
  { chord: "⌘ Z", label: "Undo a layout change", scope: "tabs" },
  { chord: "⌘ ⇧ Z", label: "Redo a layout change", scope: "tabs" },

  { chord: "j", label: "Next file", scope: "diff" },
  { chord: "k", label: "Previous file", scope: "diff" },
  { chord: "n", label: "Next comment", scope: "diff" },
  { chord: "p", label: "Previous comment", scope: "diff" },
  { chord: "[", label: "Show or hide the file tree", scope: "diff" },
  { chord: "/", label: "Filter files", scope: "diff" },

  { chord: "j", label: "Move down", scope: "list" },
  { chord: "k", label: "Move up", scope: "list" },
  { chord: "Enter", label: "Open", scope: "list" },
  { chord: "/", label: "Search the list", scope: "list" },
  { chord: "c", label: "New issue (in the issue list)", scope: "list" },
  { chord: "x", label: "Select", scope: "list" },
  { chord: "⇧ X", label: "Extend the selection", scope: "list" },
  { chord: "⌘ A", label: "Select all", scope: "list" },
  { chord: "Esc", label: "Clear the selection", scope: "list" },
  { chord: "s", label: "Change the status of the selection", scope: "list" },
  { chord: "l", label: "Label the selection", scope: "list" },
  { chord: "a", label: "Assign the selection", scope: "list" },
  { chord: "⇧ V", label: "Display options", scope: "list" },
  { chord: "t", label: "Collapse the group (Alt T for all)", scope: "list" },

  { chord: "e", label: "Done", scope: "inbox" },
  { chord: "u", label: "Read or unread", scope: "inbox" },
  { chord: "/", label: "Filter", scope: "inbox" },
  { chord: "Alt E", label: "On an opened notification: done", scope: "inbox" },
  { chord: "Alt J", label: "On an opened notification: next", scope: "inbox" },
  { chord: "Alt K", label: "On an opened notification: previous", scope: "inbox" },

  { chord: "⌘ Enter", label: "Send the comment or review", scope: "writing" },

  // Projects (docs/design/projects.md §12)
  { chord: "j", label: "Next item (also in the item panel)", scope: "projects" },
  { chord: "k", label: "Previous item", scope: "projects" },
  { chord: "Enter", label: "Open the item panel", scope: "projects" },
  { chord: "Space", label: "Peek: toggle the panel, keep focus on the row", scope: "projects" },
  { chord: "c", label: "New item in the focused group or lane", scope: "projects" },
  { chord: "s", label: "Status of the focused or selected items", scope: "projects" },
  { chord: "p", label: "Priority", scope: "projects" },
  { chord: "i", label: "Iteration", scope: "projects" },
  { chord: "a", label: "Assign", scope: "projects" },
  { chord: "l", label: "Labels", scope: "projects" },
  { chord: "d", label: "Target date", scope: "projects" },
  { chord: "e", label: "Edit the summed number (e.g. Estimate)", scope: "projects" },
  { chord: "Alt ↑↓", label: "Reorder (manual order)", scope: "projects" },
  { chord: "← →", label: "Board: move between lanes", scope: "projects" },
  { chord: "⇧ ← →", label: "Board: move the card to the previous or next lane", scope: "projects" },
  { chord: "→", label: "Roadmap: from a row to its bar (or schedule it)", scope: "projects" },
  {
    chord: "← →",
    label: "Roadmap bar: shift a day (⇧ a week; Alt resizes the end)",
    scope: "projects",
  },
  { chord: "⇧ T", label: "Roadmap: scroll to today", scope: "projects" },
  { chord: "- =", label: "Roadmap: zoom out / in", scope: "projects" },
  { chord: "g 1–9", label: "Go to view n", scope: "projects" },
  { chord: "g 0", label: "Go to Overview", scope: "projects" },
  { chord: "/", label: "Search items", scope: "projects" },
  { chord: "f", label: "Add a filter", scope: "projects" },
  { chord: "⇧ V", label: "Display options", scope: "projects" },
  { chord: "t", label: "Toggle the focused group (Alt T: all)", scope: "projects" },
  { chord: "⇧ F10", label: "Context menu for the focused item", scope: "projects" },
  { chord: "⌘ ,", label: "Project settings", scope: "projects" },
];

const SCOPE_TITLES: Record<Scope, string> = {
  global: "Everywhere",
  palette: "Command palette",
  tabs: "Tabs and islands",
  diff: "Diffs",
  list: "Lists",
  inbox: "Inbox",
  writing: "Writing",
  projects: "Projects",
};

const ORDER = Object.keys(SCOPE_TITLES) as Scope[];

/** The page you're on comes first. The Inbox is a list, so its list keys follow. */
function orderFor(pathname: string): Scope[] {
  const first: Scope[] =
    pathname === "/"
      ? ["inbox", "list"]
      : /^\/projects\/|^\/[^/]+\/[^/]+\/projects\/./.test(pathname)
        ? ["projects"]
        : /^\/[^/]+\/[^/]+\/(review|commit|compare)\//.test(pathname)
          ? ["diff", "writing"]
          : /^\/[^/]+\/[^/]+\/(pull|pr|issues)\/[^/]+/.test(pathname)
            ? ["writing"]
            : /^\/search$|^\/[^/]+\/[^/]+\/(pulls|issues|commits)(\/|$)/.test(pathname)
              ? ["list"]
              : [];
  return [...first, ...ORDER.filter((scope) => !first.includes(scope))];
}

function renderChord(chord: string): React.ReactNode {
  const tokens = chord.split(/\s+/).filter(Boolean);
  return (
    <span className="inline-flex items-center gap-[3px]">
      {tokens.map((token) => (
        <Kbd key={token}>{token === "⌘" ? MOD_KEY : token === "Enter" ? "↵" : token}</Kbd>
      ))}
    </span>
  );
}

export function KeyboardHelp() {
  const open = useKeyboardHelpStore((s) => s.open);
  const setOpen = useKeyboardHelpStore((s) => s.setOpen);

  useKeybindings(
    useMemo(
      () => ({
        "?": () => useKeyboardHelpStore.getState().toggle(),
      }),
      [],
    ),
  );

  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const [query, setQuery] = useState("");
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const groups = orderFor(pathname)
    .map((scope) => ({
      scope,
      items: SHORTCUTS.filter((shortcut) => {
        if (shortcut.scope !== scope) return false;
        const text = [
          shortcut.label,
          SCOPE_TITLES[scope],
          shortcut.chord,
          shortcut.chord.replaceAll("⌘", MOD_KEY).replaceAll("⇧", "shift"),
        ]
          .join(" ")
          .toLowerCase();
        return words.every((word) => text.includes(word));
      }),
    }))
    .filter((group) => group.items.length > 0);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) setQuery("");
        setOpen(next);
      }}
    >
      <DialogContent className="flex max-h-[min(40rem,calc(100dvh-2rem))] w-[calc(100%-2rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-[35rem]">
        <DialogHeader className="px-4 pt-4 pb-3">
          <DialogTitle>Keyboard shortcuts</DialogTitle>
          <DialogDescription className="sr-only">
            The keys GitHut answers to, with the ones for this page first.
          </DialogDescription>
          <Input
            type="search"
            aria-label="Find a shortcut"
            placeholder="Find a shortcut"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            className="mt-2 h-8"
          />
        </DialogHeader>
        <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto border-t border-border px-4 py-4">
          {groups.length === 0 && (
            <p className="text-ui text-muted-foreground">No shortcut matches “{query.trim()}”.</p>
          )}
          {groups.map(({ scope, items }) => (
            <section key={scope} aria-labelledby={`shortcuts-${scope}`}>
              <h3
                id={`shortcuts-${scope}`}
                className="pb-2 text-caption font-medium text-muted-foreground"
              >
                {SCOPE_TITLES[scope]}
              </h3>
              <dl className="flex flex-col gap-1.5">
                {items.map((item) => (
                  <div
                    key={`${item.chord}-${item.label}`}
                    className="flex flex-row-reverse items-center justify-between gap-4"
                  >
                    <dt className="shrink-0">{renderChord(item.chord)}</dt>
                    <dd className="min-w-0 text-ui text-foreground">{item.label}</dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
