import { describe, expect, test } from "bun:test";
import {
  type FormField,
  formErrors,
  formToMarkdown,
  initialValues,
  parseTemplate,
  parseTemplateFiles,
} from "./templates";

const FORM = `
name: Bug report
description: Something broke
title: "[Bug]: "
labels: ["bug", "triage"]
projects: ["Octo/3"]
body:
  - type: markdown
    attributes: { value: "Thanks!" }
  - type: input
    id: version
    attributes: { label: Version }
    validations: { required: true }
  - type: dropdown
    id: os
    attributes: { label: OS, multiple: true, options: [Linux, macOS, Windows] }
  - type: dropdown
    id: pick
    attributes: { label: Pick, options: [A, B], default: 1 }
  - type: textarea
    id: logs
    attributes: { label: Logs, render: shell }
  - type: checkboxes
    id: terms
    attributes:
      label: Terms
      options:
        - { label: I searched, required: true }
        - { label: I can help }
  - type: hologram
    attributes: { label: From the future }
`;
const form = () => {
  const template = parseTemplate("bug.yml", FORM);
  if (template?.kind !== "form") throw new Error("not a form");
  return template;
};

describe("parseTemplate", () => {
  test("reads front matter, with labels as a list or as text", () => {
    const source =
      "---\nname: Bug\nabout: Broken\ntitle: 'Bug: '\nlabels: 'a, b c'\n---\n\n## Steps\n";
    expect(parseTemplate("bug.md", source)).toMatchObject({
      kind: "markdown",
      name: "Bug",
      about: "Broken",
      title: "Bug: ",
      labels: ["a", "b c"],
      assignees: [],
      body: "## Steps",
    });
    expect(parseTemplate("b.md", source.replaceAll("\n", "\r\n"))).toMatchObject({ name: "Bug" });
  });
  test("drops files GitHub wouldn't offer", () => {
    expect(parseTemplate("a.md", "# No front matter")).toBeNull();
    expect(parseTemplate("a.md", "---\nabout: nameless\n---\nx")).toBeNull();
    expect(parseTemplate("a.yml", "name: [broken")).toBeNull();
    expect(parseTemplate("a.yml", "name: No body")).toBeNull();
    expect(parseTemplate("a.txt", FORM)).toBeNull();
  });
  test("reads a form and skips fields it doesn't know", () => {
    const template = form();
    expect(template).toMatchObject({ labels: ["bug", "triage"], projects: ["octo/3"] });
    expect(template.fields.map((f) => f.type)).toEqual([
      "markdown",
      "input",
      "dropdown",
      "dropdown",
      "textarea",
      "checkboxes",
    ]);
  });
  test("gives fields without an id one of their own", () => {
    const source =
      "name: x\nbody:\n  - { type: input, attributes: { label: A } }\n  - { type: input, attributes: { label: A } }";
    const template = parseTemplate("x.yml", source);
    const ids = template?.kind === "form" ? template.fields.map((f) => f.id) : [];
    expect(new Set(ids).size).toBe(2);
  });
});

describe("parseTemplateFiles", () => {
  test("applies the config and refuses links that aren't web addresses", () => {
    const set = parseTemplateFiles([
      { name: "z.yml", text: FORM },
      { name: "a.yml", text: FORM },
      {
        name: "config.yml",
        text: "blank_issues_enabled: false\ncontact_links:\n  - { name: Chat, url: 'https://x.dev', about: Hi }\n  - { name: Bad, url: 'javascript:alert(1)', about: No }",
      },
    ]);
    expect(set.templates.map((t) => t.file)).toEqual(["a.yml", "z.yml"]);
    expect(set.blankEnabled).toBe(false);
    expect(set.contactLinks).toEqual([{ name: "Chat", url: "https://x.dev", about: "Hi" }]);
  });
  test("allows blank issues without a config or with a broken one", () => {
    expect(parseTemplateFiles([]).blankEnabled).toBe(true);
    expect(parseTemplateFiles([{ name: "config.yml", text: "{" }]).blankEnabled).toBe(true);
  });
});

describe("filling in a form", () => {
  test("starts from defaults, then from the link", () => {
    const { fields } = form();
    expect(initialValues(fields)).toMatchObject({ version: "", pick: ["B"], os: [] });
    expect(initialValues(fields, { version: 2, pick: "A,B", os: "Linux, BeOS" })).toMatchObject({
      version: "2",
      pick: ["A"],
      os: ["Linux"],
    });
  });
  test("asks for what is required and nothing else", () => {
    const { fields } = form();
    const values = initialValues(fields);
    expect(Object.keys(formErrors(fields, { ...values, version: "  " }))).toEqual([
      "version",
      "terms",
    ]);
    expect(formErrors(fields, { ...values, version: "1", terms: ["I searched"] })).toEqual({});
  });
  test("composes the Markdown GitHub does", () => {
    const { fields } = form();
    expect(
      formToMarkdown(fields, {
        version: " 1.2 ",
        os: ["Windows", "Linux"],
        pick: [],
        logs: "",
        terms: ["I searched"],
      }),
    ).toBe(
      [
        "### Version\n\n1.2",
        "### OS\n\nLinux, Windows",
        "### Pick\n\n_No response_",
        // GitHub leaves an empty code block here, not "No response".
        "### Logs\n\n```shell\n\n```",
        "### Terms\n\n- [x] I searched\n- [ ] I can help",
      ].join("\n\n"),
    );
  });
  test("a log with a code block in it can't end its own", () => {
    const field: FormField = {
      type: "textarea",
      id: "l",
      label: "L",
      description: "",
      required: false,
      placeholder: "",
      value: "",
      render: "text",
    };
    expect(formToMarkdown([field], { l: "```\nx\n```" })).toBe(
      "### L\n\n````text\n```\nx\n```\n````",
    );
  });
});
