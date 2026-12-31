import { useQuery } from "@tanstack/react-query";
import { parse } from "yaml";
import { useAuthStore } from "@/app/stores/auth";
import { issueGraph } from "./graph";
import { issueKeys } from "./keys";

// Issue templates and forms, read the way GitHub reads them:
// https://docs.github.com/en/communities/using-templates-to-encourage-useful-issues-and-pull-requests

type FieldBase = { id: string; label: string; description: string; required: boolean };
export type FormField =
  | { type: "markdown"; id: string; value: string }
  | (FieldBase & { type: "input"; placeholder: string; value: string })
  | (FieldBase & { type: "textarea"; placeholder: string; value: string; render: string | null })
  | (FieldBase & { type: "dropdown"; options: string[]; multiple: boolean; value: string[] })
  | (FieldBase & { type: "checkboxes"; options: { label: string; required: boolean }[] });

export type IssueTemplate = {
  /** File name, which is also how a link names it. */
  file: string;
  name: string;
  about: string;
  title: string;
  labels: string[];
  assignees: string[];
  type: string | null;
  /** "owner/number" */
  projects: string[];
} & ({ kind: "markdown"; body: string } | { kind: "form"; fields: FormField[] });

export type ContactLink = { name: string; url: string; about: string };

export type IssueTemplates = {
  templates: IssueTemplate[];
  contactLinks: ContactLink[];
  blankEnabled: boolean;
  /** The older single template: what a blank issue starts with. */
  defaultBody: string;
};

const NONE: IssueTemplates = {
  templates: [],
  contactLinks: [],
  blankEnabled: true,
  defaultBody: "",
};

// ─── Reading files ───────────────────────────────────────────────────────

type Raw = Record<string, unknown>;
const record = (value: unknown): Raw =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Raw) : {};
const text = (value: unknown): string =>
  typeof value === "string" ? value : value == null || typeof value === "object" ? "" : `${value}`;
/** A YAML list, or the comma-separated text the older templates use. */
const list = (value: unknown): string[] =>
  (Array.isArray(value) ? value.map(text) : text(value).split(","))
    .map((item) => item.trim())
    .filter(Boolean);

const head = (file: string, raw: Raw) => ({
  file,
  name: text(raw.name).trim(),
  title: text(raw.title),
  labels: list(raw.labels),
  assignees: list(raw.assignees),
  type: text(raw.type).trim() || null,
  projects: list(raw.projects).map((p) => p.toLowerCase()),
});

function toField(value: unknown, index: number): FormField | null {
  const raw = record(value);
  const attributes = record(raw.attributes);
  const id = text(raw.id) || `field-${index}`;
  if (raw.type === "markdown") return { type: "markdown", id, value: text(attributes.value) };
  const base = {
    id,
    label: text(attributes.label).trim(),
    description: text(attributes.description).trim(),
    required: record(raw.validations).required === true,
  };
  if (!base.label) return null;
  const options = Array.isArray(attributes.options) ? attributes.options : [];
  switch (raw.type) {
    case "input":
      return {
        type: "input",
        ...base,
        placeholder: text(attributes.placeholder).trim(),
        value: text(attributes.value),
      };
    case "textarea":
      return {
        type: "textarea",
        ...base,
        placeholder: text(attributes.placeholder).trimEnd(),
        value: text(attributes.value).trimEnd(),
        render: text(attributes.render).trim() || null,
      };
    case "dropdown": {
      const names = options.map(text).filter(Boolean);
      const chosen = attributes.default == null ? undefined : names[Number(attributes.default)];
      return {
        type: "dropdown",
        ...base,
        options: names,
        multiple: attributes.multiple === true,
        value: chosen ? [chosen] : [],
      };
    }
    case "checkboxes":
      return {
        type: "checkboxes",
        ...base,
        options: options
          .map(record)
          .map((o) => ({ label: text(o.label).trim(), required: o.required === true }))
          .filter((o) => o.label),
      };
    default:
      return null;
  }
}

/** Null for a file GitHub wouldn't offer either: no name, or it doesn't parse. */
export function parseTemplate(file: string, source: string): IssueTemplate | null {
  try {
    if (/\.md$/i.test(file)) {
      const match = /^﻿?---\s*\r?\n([\s\S]*?)\r?\n---[^\S\n]*(?:\r?\n|$)([\s\S]*)$/.exec(source);
      if (!match) return null;
      const raw = record(parse(match[1]!));
      const common = head(file, raw);
      if (!common.name) return null;
      return { kind: "markdown", ...common, about: text(raw.about).trim(), body: match[2]!.trim() };
    }
    if (!/\.ya?ml$/i.test(file) || isConfig(file)) return null;
    const raw = record(parse(source));
    const common = head(file, raw);
    if (!common.name || !Array.isArray(raw.body)) return null;
    return {
      kind: "form",
      ...common,
      about: text(raw.description).trim(),
      fields: raw.body.map(toField).filter((f) => f !== null),
    };
  } catch {
    return null;
  }
}

const isConfig = (file: string) => /^config\.ya?ml$/i.test(file);

export function parseTemplateFiles(
  files: readonly { name: string; text: string }[],
  defaultBody = "",
): IssueTemplates {
  let config: Raw = {};
  try {
    config = record(parse(files.find((f) => isConfig(f.name))?.text ?? ""));
  } catch {
    // An unreadable config is no config, as on GitHub.
  }
  const links = Array.isArray(config.contact_links) ? config.contact_links.map(record) : [];
  return {
    templates: files
      .flatMap((f) => parseTemplate(f.name, f.text) ?? [])
      .sort((a, b) => a.file.localeCompare(b.file)),
    contactLinks: links
      .map((l) => ({ name: text(l.name), url: text(l.url), about: text(l.about) }))
      .filter((l) => l.name && /^(https?:|mailto:)/i.test(l.url)),
    blankEnabled: config.blank_issues_enabled !== false,
    defaultBody,
  };
}

type Blob = { text?: string | null } | null;
type RawRepository = {
  dir: { entries?: { name: string; object: Blob }[] } | null;
  a: Blob;
  b: Blob;
  c: Blob;
  d: Blob;
} | null;

const BLOB = "{ ... on Blob { text } }";
const QUERY = `query IssueTemplates($owner: String!, $repo: String!) {
  repository(owner: $owner, name: $repo) {
    dir: object(expression: "HEAD:.github/ISSUE_TEMPLATE") {
      ... on Tree { entries { name object ${BLOB} } }
    }
    a: object(expression: "HEAD:.github/ISSUE_TEMPLATE.md") ${BLOB}
    b: object(expression: "HEAD:.github/issue_template.md") ${BLOB}
    c: object(expression: "HEAD:ISSUE_TEMPLATE.md") ${BLOB}
    d: object(expression: "HEAD:docs/ISSUE_TEMPLATE.md") ${BLOB}
  }
}`;

async function fetchTemplates(owner: string, repo: string): Promise<IssueTemplates | null> {
  const { repository } = await issueGraph<{ repository: RawRepository }>(owner, repo, QUERY, {
    owner,
    repo,
  });
  if (!repository) return null;
  const files = (repository.dir?.entries ?? []).flatMap((entry) =>
    entry.object?.text ? [{ name: entry.name, text: entry.object.text }] : [],
  );
  const legacy = [repository.a, repository.b, repository.c, repository.d].find((b) => b?.text);
  if (!files.length && !legacy) return null;
  return parseTemplateFiles(files, legacy?.text?.trim() ?? "");
}

/** The repository's templates, else the ones its owner sets for every repository. */
export function useIssueTemplates(owner: string, repo: string) {
  const token = useAuthStore((s) => s.token);
  return useQuery({
    queryKey: issueKeys.templates(owner, repo),
    enabled: !!token,
    staleTime: 5 * 60_000,
    queryFn: async () =>
      (await fetchTemplates(owner, repo)) ??
      // Most owners have no ".github" repository, which GitHub reports as an error.
      (await fetchTemplates(owner, ".github").catch(() => null)) ??
      NONE,
  });
}

// ─── Filling in a form ───────────────────────────────────────────────────

/** Text for inputs; the chosen options for dropdowns and checkboxes. */
export type FormValues = Record<string, string | string[]>;

/** Default values, with any a link gives by field id on top. */
export function initialValues(
  fields: readonly FormField[],
  given: Record<string, unknown> = {},
): FormValues {
  const values: FormValues = {};
  for (const field of fields) {
    if (field.type === "markdown") continue;
    const preset = text(given[field.id]);
    if (field.type === "input" || field.type === "textarea")
      values[field.id] = preset || field.value;
    else if (field.type === "dropdown") {
      const chosen = list(preset).filter((o) => field.options.includes(o));
      values[field.id] = chosen.length
        ? chosen.slice(0, field.multiple ? undefined : 1)
        : field.value;
    } else values[field.id] = [];
  }
  return values;
}

const chosen = (values: FormValues, id: string): string[] => {
  const value = values[id];
  return Array.isArray(value) ? value : [];
};
const written = (values: FormValues, id: string): string => {
  const value = values[id];
  return typeof value === "string" ? value.trim() : "";
};

/** What still has to be filled in, by field id. */
export function formErrors(
  fields: readonly FormField[],
  values: FormValues,
): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const field of fields) {
    if (field.type === "markdown") continue;
    if (field.type === "checkboxes") {
      const ticked = chosen(values, field.id);
      if (field.options.some((o) => o.required && !ticked.includes(o.label)))
        errors[field.id] = "Tick the required boxes.";
      else if (field.required && !ticked.length) errors[field.id] = "Tick at least one box.";
    } else if (!field.required) continue;
    else if (field.type === "dropdown") {
      if (!chosen(values, field.id).length) errors[field.id] = "Choose an option.";
    } else if (!written(values, field.id)) errors[field.id] = "Fill this in.";
  }
  return errors;
}

/** A fence longer than any run of backticks inside, so the text can't end it. */
function fenced(language: string, body: string): string {
  const longest = Math.max(2, ...(body.match(/`{3,}/g) ?? []).map((run) => run.length));
  const fence = "`".repeat(longest + 1);
  return `${fence}${language}\n${body}\n${fence}`;
}

/** The issue body GitHub makes from a filled-in form. */
export function formToMarkdown(fields: readonly FormField[], values: FormValues): string {
  return fields
    .flatMap((field) => {
      if (field.type === "markdown") return [];
      let answer: string;
      if (field.type === "checkboxes") {
        const ticked = chosen(values, field.id);
        answer = field.options
          .map((o) => `- [${ticked.includes(o.label) ? "x" : " "}] ${o.label}`)
          .join("\n");
      } else if (field.type === "dropdown") {
        // In the form's order, whatever order they were picked in.
        const picked = chosen(values, field.id);
        answer = field.options.filter((o) => picked.includes(o)).join(", ");
      } else {
        answer = written(values, field.id);
        if (field.type === "textarea" && field.render) answer = fenced(field.render, answer);
      }
      return [`### ${field.label}\n\n${answer || "_No response_"}`];
    })
    .join("\n\n");
}
