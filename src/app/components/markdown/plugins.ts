import type { Element, Root as HastRoot } from "hast";
import type { Blockquote, ListItem, Root } from "mdast";
import type { PluggableList } from "unified";
import { visit } from "unist-util-visit";

export const ALERT_KINDS = ["note", "tip", "important", "warning", "caution"] as const;
export type AlertKind = (typeof ALERT_KINDS)[number];

const MARKER = /^\[!(note|tip|important|warning|caution)\][ \t]*(?:\n|$)/i;

/** `> [!NOTE]` blockquotes become alerts (`data-alert`), as on GitHub. */
export function remarkAlerts() {
  return (tree: Root) => {
    visit(tree, "blockquote", (node: Blockquote) => {
      const paragraph = node.children[0];
      const text = paragraph?.type === "paragraph" ? paragraph.children[0] : undefined;
      if (paragraph?.type !== "paragraph" || text?.type !== "text") return;
      const match = MARKER.exec(text.value);
      // `[!NOTE] and more on the same line` is an ordinary quote.
      if (
        !match ||
        (match[0].length === text.value.length && paragraph.children[1]?.type === "text")
      )
        return;
      text.value = text.value.slice(match[0].length);
      if (!text.value) paragraph.children.shift();
      if (paragraph.children[0]?.type === "break") paragraph.children.shift();
      if (paragraph.children.length === 0) node.children.shift();
      node.data = { ...node.data, hProperties: { dataAlert: match[1]!.toLowerCase() } };
    });
  };
}

/** Marks each task with where it starts in the source, so ticking it can edit it. */
export function remarkTaskOffsets() {
  return (tree: Root) => {
    visit(tree, "listItem", (node: ListItem) => {
      const offset = node.position?.start.offset;
      if (typeof node.checked !== "boolean" || offset === undefined) return;
      node.data = { ...node.data, hProperties: { dataTask: String(offset) } };
    });
  };
}

/** The source with the task starting at `offset` ticked or cleared. */
export function toggleTask(source: string, offset: number): string {
  const rest = source.slice(offset);
  const box = /^(\s*(?:[-*+]|\d+[.)])\s+\[)([ xX])(?=\])/.exec(rest);
  if (!box) return source;
  const mark = box[2] === " " ? "x" : " ";
  return source.slice(0, offset) + box[1] + mark + rest.slice(box[0].length);
}

/** Heading anchors, so a table of contents and `#section` links land. */
export function rehypeHeadingIds() {
  return (tree: HastRoot) => {
    const seen = new Map<string, number>();
    visit(tree, "element", (node: Element) => {
      if (!/^h[1-6]$/.test(node.tagName)) return;
      let text = "";
      visit(node, "text", (t) => {
        text += t.value;
      });
      const slug = text
        .trim()
        .toLowerCase()
        .replace(/[^\p{L}\p{N}\p{M}\s_-]/gu, "")
        .replace(/\s/g, "-");
      if (!slug) return;
      const used = seen.get(slug) ?? 0;
      seen.set(slug, used + 1);
      node.properties.id = `user-content-${used ? `${slug}-${used}` : slug}`;
    });
  };
}

export type Extras = { remark: PluggableList; rehype: PluggableList };
export const NO_EXTRAS: Extras = { remark: [], rehype: [] };

// GitHub's rule for `$…$`: it hugs its content and isn't followed by a digit,
// so prices stay prices.
const MATH = /\$\$|```math|\$`|(?:^|[\s(])\$[^\s$](?:[^$\n]*[^\s$])?\$(?![\d\w])/m;
const EMOJI = /:[a-z\d_+-]+:/i;

export type ExtraName = "math" | "emoji";

/** Which on-demand plugins a source needs. Most comments need none. */
export function extrasFor(source: string): ExtraName[] {
  const names: ExtraName[] = [];
  if (MATH.test(source)) names.push("math");
  if (EMOJI.test(source)) names.push("emoji");
  return names;
}

const loaders: Record<ExtraName, () => Promise<Extras>> = {
  math: async () => {
    const [{ default: remarkMath }, { default: rehypeKatex }] = await Promise.all([
      import("remark-math"),
      import("rehype-katex"),
      import("katex/dist/katex.min.css"),
    ]);
    return { remark: [remarkMath], rehype: [[rehypeKatex, { throwOnError: false, trust: false }]] };
  },
  emoji: async () => {
    const { nameToEmoji } = await import("gemoji");
    return {
      remark: [
        () => (tree: Root) => {
          visit(tree, "text", (node) => {
            node.value = node.value.replace(
              /:([a-z\d_+-]+):/gi,
              (all, name: string) => nameToEmoji[name.toLowerCase()] ?? all,
            );
          });
        },
      ],
      rehype: [],
    };
  },
};

const loaded = new Map<ExtraName, Extras>();

export function loadedExtras(names: ExtraName[]): Extras | null {
  const all = names.map((n) => loaded.get(n));
  if (all.some((e) => !e)) return null;
  return {
    remark: all.flatMap((e) => e!.remark),
    rehype: all.flatMap((e) => e!.rehype),
  };
}

export async function loadExtras(names: ExtraName[]): Promise<void> {
  await Promise.all(
    names.map(async (name) => {
      if (!loaded.has(name)) loaded.set(name, await loaders[name]());
    }),
  );
}
