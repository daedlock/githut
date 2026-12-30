import { describe, expect, test } from "bun:test";
import type { Root } from "mdast";
import { renderToStaticMarkup } from "react-dom/server";
import { visit } from "unist-util-visit";
import { remarkMentions } from "@/app/lib/remarkMentions";
import { GithubMarkdown, sameMarkdownInputs } from "./GithubMarkdown";

function render(markdown: string) {
  return renderToStaticMarkup(<GithubMarkdown>{markdown}</GithubMarkdown>);
}

describe("comment videos", () => {
  test.each([
    "https://example.com/demo.mp4",
    "https://example.com/demo.WEBM?download=1#t=2",
    "https://user-images.githubusercontent.com/123/demo.mov",
    "https://github.com/user-attachments/assets/01234567-89ab-cdef-0123-456789abcdef",
    "https://github.com/daedlock/githut/assets/123/01234567-89ab-cdef-0123-456789abcdef",
  ])("embeds %s with native playback and fullscreen controls", (url) => {
    const html = render(url);
    expect(html).toContain("<video");
    expect(html).toContain(`src="${url.replaceAll("&", "&amp;")}"`);
    expect(html).toContain('controls=""');
    expect(html).toContain('playsInline=""');
    expect(html).toContain('preload="metadata"');
    expect(html).not.toContain("autoPlay");
    expect(html).not.toContain("nofullscreen");
  });

  test("embeds named video links and keeps their accessible fallback", () => {
    const html = render("[Screen recording](https://example.com/demo.mp4)");
    expect(html).toContain("<video");
    expect(html).toContain('href="https://example.com/demo.mp4"');
    expect(html).toContain("Screen recording");
  });

  test("leaves ordinary links, images, and inline code alone", () => {
    const html = render(
      [
        "[Docs](https://example.com/docs?file=demo.mp4)",
        "[File](https://github.com/user-attachments/files/123/report.pdf)",
        "![Image](https://example.com/image.png)",
        "`https://example.com/demo.mp4`",
      ].join("\n\n"),
    );
    expect(html).not.toContain("<video");
    expect(html).toContain("<img");
    expect(html).toContain("<code");
    expect(html).toContain(">Docs</a>");
    expect(html).toContain(">File</a>");
  });

  test("supports sanitized HTML videos without enabling scripts or autoplay", () => {
    const html = render(
      '<video src="https://example.com/demo.mp4" autoplay onerror="alert(1)"></video>',
    );
    expect(html).toContain("<video");
    expect(html).toContain('controls=""');
    expect(html).not.toMatch(/autoplay|onerror|alert\(/i);
    expect(render('<video src="javascript:alert(1)"></video>')).not.toContain("javascript:");
    expect(
      render('<video src="https://example.com/demo.mp4" poster="javascript:alert(1)"></video>'),
    ).not.toContain("javascript:");
  });

  test("keeps linked thumbnails intact", () => {
    const html = render(
      "[![Watch demo](https://example.com/poster.png)](https://example.com/demo.mp4)",
    );
    expect(html).not.toContain("<video");
    expect(html).toContain('<img src="https://example.com/poster.png"');
  });

  test("resolves repository-relative video assets", () => {
    const html = renderToStaticMarkup(
      <GithubMarkdown
        assetContext={{ owner: "daedlock", repo: "githut", ref: "main", basePath: "docs" }}
      >
        {"[Demo](./media/demo.mp4)"}
      </GithubMarkdown>,
    );
    expect(html).toContain(
      'src="https://raw.githubusercontent.com/daedlock/githut/main/docs/media/demo.mp4"',
    );
  });
});

describe("re-rendering", () => {
  test("the same source and contexts, even as fresh object literals, skip re-parsing", () => {
    expect(
      sameMarkdownInputs(
        { children: "# hi", repoContext: { owner: "a", repo: "b" } },
        { children: "# hi", repoContext: { owner: "a", repo: "b" } },
      ),
    ).toBe(true);
    expect(
      sameMarkdownInputs(
        { children: "x", assetContext: { owner: "a", repo: "b", ref: "main", basePath: "docs" } },
        { children: "x", assetContext: { owner: "a", repo: "b", ref: "main", basePath: "docs" } },
      ),
    ).toBe(true);
    expect(sameMarkdownInputs({ children: "x" }, { children: "x" })).toBe(true);
  });

  test("a changed source or context re-renders", () => {
    expect(sameMarkdownInputs({ children: "a" }, { children: "b" })).toBe(false);
    expect(
      sameMarkdownInputs(
        { children: "x", repoContext: { owner: "a", repo: "b" } },
        { children: "x", repoContext: { owner: "a", repo: "c" } },
      ),
    ).toBe(false);
    expect(
      sameMarkdownInputs(
        { children: "x", assetContext: { owner: "a", repo: "b", ref: "main" } },
        { children: "x", assetContext: { owner: "a", repo: "b", ref: "dev" } },
      ),
    ).toBe(false);
    expect(
      sameMarkdownInputs(
        { children: "x" },
        { children: "x", repoContext: { owner: "a", repo: "b" } },
      ),
    ).toBe(false);
  });
});

describe("GitHub shorthand", () => {
  test("an email is not a mention", () => {
    const html = render("Write to someone@example.com, or noreply@github.com.");
    expect(html).not.toContain('href="https://github.com/example');
    expect(html).not.toContain('href="https://github.com/github');
  });

  test("links people, teams, other repos and commits", () => {
    const sha = "0123456789abcdef0123456789abcdef01234567";
    const tree: Root = {
      type: "root",
      children: [
        {
          type: "paragraph",
          children: [{ type: "text", value: `@octocat @org/core a/b#12 #7 GH-8 ${sha} x@y.z` }],
        },
      ],
    };
    remarkMentions({ owner: "o", repo: "r" })()(tree);
    const urls: string[] = [];
    visit(tree, "link", (l) => {
      urls.push(l.url.replace("https://github.com/", ""));
    });
    expect(urls).toEqual([
      "octocat",
      "orgs/org/teams/core",
      "a/b/issues/12",
      "o/r/issues/7",
      "o/r/issues/8",
      `o/r/commit/${sha}`,
    ]);
  });
});

describe("alerts and tasks", () => {
  test("an alert loses its marker and gets a title", () => {
    const html = render("> [!WARNING]\n> Mind the gap");
    expect(html).toContain('role="note"');
    expect(html).toContain("Warning");
    expect(html).not.toContain("[!WARNING]");
    expect(render("> [!NOTE] inline")).toContain("<blockquote>");
  });

  test("tasks are read-only until something can save them", () => {
    expect(render("- [ ] one")).toContain("disabled");
    const html = renderToStaticMarkup(
      <GithubMarkdown onTaskChange={() => {}}>{"- [ ] one\n- [x] two"}</GithubMarkdown>,
    );
    expect(html).not.toContain("disabled");
    expect(html.match(/checked=""/g)).toHaveLength(1);
  });

  test("headings get the ids a table of contents links to", () => {
    const html = render("## Set up\n\n## Set up");
    expect(html).toContain('id="user-content-set-up"');
    expect(html).toContain('id="user-content-set-up-1"');
  });
});
