// Screenshot harness for the GitHub Projects UI (plus reference screens from the rest of Githut).
//
// Every GitHub request is answered by in-memory fixtures (page.route); nothing reaches GitHub.
// Writes are refused by the fixtures and logged as warnings.
//
//   node scripts/shoot-projects.mjs --round=baseline
//
// Env:
//   UI_BASE_URL  dev server (default http://127.0.0.1:5180)
//   SHOTS        output root (default: the session scratchpad /shots)
//   ONLY         comma-separated substrings; only shots whose name matches run
//   VIEWPORTS    e.g. "1440x900,390x844" (default both)
//   THEMES       e.g. "light,dark" (default both)
//   CONCURRENCY  parallel browser contexts (default 4)
//
// Output: <SHOTS>/<round>/<nn>-<screen>--<width>-<theme>.png and errors.json.
// Exits 1 when any page threw an uncaught error (pageerror); console errors are recorded only.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, readdir, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";

// ─── Config ─────────────────────────────────────────────────────────────────

const LIVE = process.env.LIVE === "1";
const base = (process.env.UI_BASE_URL || "http://127.0.0.1:5180").replace(/\/$/, "");
assert.ok(["localhost", "127.0.0.1"].includes(new URL(base).hostname), "Use a local dev server");
const arg = (name) =>
  process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? null;
const round = arg("round") || "default";
const root =
  process.env.SHOTS ||
  "/tmp/claude-1002/-home-end4-code-projects-githut/4b0adb8d-15e9-464b-a734-a1168243f905/scratchpad/shots";
const out = join(root, round);
await mkdir(out, { recursive: true });
const viewports = (process.env.VIEWPORTS || "1440x900,390x844").split(",").map((v) => {
  const [width, height] = v.split("x").map(Number);
  return { width, height };
});
const themes = (process.env.THEMES || "light,dark").split(",");
const only = process.env.ONLY?.split(",").filter(Boolean);
const concurrency = Number(process.env.CONCURRENCY || 4);

// ─── Fixture data ───────────────────────────────────────────────────────────

const NOW = "2026-11-18T10:00:00Z";
const day = (d) => `2026-${d}T09:00:00Z`;
const AVATAR_HUES = { octo: 24, mira: 200, jules: 140, sam: 280, priya: 330 };
const avatar = (login) => {
  const hue = AVATAR_HUES[login] ?? 0;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="hsl(${hue} 45% 55%)"/><text x="32" y="41" font-family="sans-serif" font-size="26" font-weight="600" text-anchor="middle" fill="white">${login[0].toUpperCase()}</text></svg>`;
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
};
const restUser = (login, id = 1) => ({
  id,
  node_id: `U_${login}`,
  login,
  avatar_url: avatar(login),
  html_url: `https://github.com/${login}`,
  type: "User",
  name: { octo: "Octo Cat", mira: "Mira Chen", jules: "Jules Ortega", sam: "Sam Reyes" }[login],
});
const viewer = restUser("octo");
const people = ["octo", "mira", "jules", "sam", "priya"].map((l, i) => restUser(l, i + 1));

const LABELS = {
  bug: "d73a4a",
  enhancement: "a2eeef",
  security: "b60205",
  sync: "0e8a16",
  cli: "5319e7",
  performance: "fbca04",
  design: "c5def5",
  docs: "0075ca",
};

const conn = (nodes) => ({
  nodes,
  totalCount: nodes.length,
  pageInfo: { hasNextPage: false, endCursor: null },
});

const userOwner = { __typename: "User", id: "U_octo", login: "octo" };
const orgOwner = { __typename: "Organization", id: "O_hushlabs", login: "hushlabs" };
const project = (owner, number, title, extra = {}) => ({
  id: `PVT_${owner.login}_${number}`,
  title,
  number,
  url: `https://github.com/${owner.__typename === "Organization" ? "orgs" : "users"}/${owner.login}/projects/${number}`,
  shortDescription: null,
  closed: false,
  template: false,
  public: false,
  viewerCanUpdate: true,
  viewerCanClose: true,
  viewerCanReopen: false,
  readme: null,
  createdAt: day("09-01"),
  updatedAt: NOW,
  items: { totalCount: 0 },
  repositories: { totalCount: owner.__typename === "Organization" ? 1 : 2 },
  ...extra,
  owner: { ...owner, avatarUrl: avatar(owner.login) },
});
const PROJECTS = [
  project(userOwner, 1, "Hushbox", {
    shortDescription: "Secrets manager for small teams — v2 launch",
    readme:
      "## Hushbox v2\n\nEverything that ships in the **v2** launch: encrypted exports, team key rotation and the new CLI.\n\n- Triage happens Mondays\n- `Blocked` items need an owner and a reason",
    items: { totalCount: 15 },
  }),
  project(userOwner, 3, "Bug bash · November", {
    public: true,
    shortDescription: "Everything found during the Nov 12 bug bash",
    items: { totalCount: 3 },
  }),
  project(userOwner, 4, "Launch checklist", {
    shortDescription: "Marketing + docs for launch day",
  }),
  project(userOwner, 5, "Sprint template", { template: true }),
  project(userOwner, 6, "Q2 launch", {
    closed: true,
    viewerCanClose: false,
    viewerCanReopen: true,
  }),
  project(orgOwner, 2, "Platform roadmap", {
    public: true,
    shortDescription: "Org-wide infrastructure and reliability work",
    items: { totalCount: 6 },
  }),
  project(orgOwner, 7, "Design system", { shortDescription: "Tokens, components, docs" }),
  project(userOwner, 9, "Load test", {
    shortDescription: "2,000 synthetic items",
    items: { totalCount: 2000 },
  }),
];
const projectById = new Map(PROJECTS.map((p) => [p.id, p]));
const HUSHBOX = PROJECTS[0];

// Fields (GitHub's built-ins plus custom ones).
const STATUS = [
  ["todo", "Todo", "GREEN", "This item hasn't been started"],
  ["inprogress", "In Progress", "YELLOW", "This is actively being worked on"],
  ["review", "Review", "PURPLE", "Waiting on code review"],
  ["done", "Done", "PURPLE", "This has been completed"],
  ["blocked", "Blocked", "RED", "Waiting on something else"],
].map(([id, name, color, description]) => ({ id, name, color, description }));
const PRIORITY = [
  ["p0", "P0", "RED", "Drop everything"],
  ["p1", "P1", "ORANGE", "This sprint"],
  ["p2", "P2", "BLUE", "Next up"],
  ["p3", "P3", "GRAY", "Someday"],
].map(([id, name, color, description]) => ({ id, name, color, description }));
const ITERATIONS = {
  iterations: [
    { id: "it22", title: "Sprint 22", startDate: "2026-11-09", duration: 14 },
    { id: "it23", title: "Sprint 23", startDate: "2026-11-23", duration: 14 },
  ],
  completedIterations: [{ id: "it21", title: "Sprint 21", startDate: "2026-10-26", duration: 14 }],
  duration: 14,
  startDay: 1,
};
const allIterations = [...ITERATIONS.iterations, ...ITERATIONS.completedIterations];
let fieldDb = 100;
const field = (id, name, dataType, extra = {}) => ({
  __typename:
    dataType === "SINGLE_SELECT"
      ? "ProjectV2SingleSelectField"
      : dataType === "ITERATION"
        ? "ProjectV2IterationField"
        : "ProjectV2Field",
  id,
  databaseId: fieldDb++,
  name,
  dataType,
  ...extra,
});
const FIELDS = [
  field("f_title", "Title", "TITLE"),
  field("f_assignees", "Assignees", "ASSIGNEES"),
  field("f_status", "Status", "SINGLE_SELECT", { options: STATUS }),
  field("f_labels", "Labels", "LABELS"),
  field("f_linked", "Linked pull requests", "LINKED_PULL_REQUESTS"),
  field("f_milestone", "Milestone", "MILESTONE"),
  field("f_repo", "Repository", "REPOSITORY"),
  field("f_reviewers", "Reviewers", "REVIEWERS"),
  field("f_parent", "Parent issue", "PARENT_ISSUE"),
  field("f_subprogress", "Sub-issues progress", "SUB_ISSUES_PROGRESS"),
  field("f_priority", "Priority", "SINGLE_SELECT", { options: PRIORITY }),
  field("f_estimate", "Estimate", "NUMBER"),
  field("f_start", "Start date", "DATE"),
  field("f_target", "Target date", "DATE"),
  field("f_iteration", "Iteration", "ITERATION", { configuration: ITERATIONS }),
];
const fieldsById = new Map(FIELDS.map((f) => [f.id, f]));

// Repository content (issues / PRs), keyed "repo#number".
const MILESTONES = {
  v2: { id: 1, number: 1, title: "v2.0", dueOn: "2026-12-05T00:00:00Z", state: "open" },
  cli: { id: 2, number: 1, title: "CLI 1.4", dueOn: null, state: "open" },
};
const CONTENT = {};
let restId = 1000;
function content(key, spec) {
  const [repo, n] = key.split("#");
  CONTENT[key] = {
    key,
    repo: `octo/${repo}`,
    number: Number(n),
    restId: restId++,
    kind: spec.pr ? "PullRequest" : "Issue",
    state: spec.state ?? "OPEN",
    author: spec.author ?? "octo",
    assignees: spec.assignees ?? [],
    labels: spec.labels ?? [],
    milestone: spec.milestone ?? null,
    createdAt: spec.createdAt ?? day("10-20"),
    updatedAt: spec.updatedAt ?? day("11-16"),
    closedAt: spec.closedAt ?? null,
    comments: spec.comments ?? 0,
    subIssues: spec.subIssues ?? [],
    parent: spec.parent ?? null,
    closedBy: spec.closedBy ?? [],
    blockedBy: spec.blockedBy ?? [],
    ...spec,
  };
  return CONTENT[key];
}
content("hushbox#41", {
  title: "Encrypt vault exports with age",
  assignees: ["octo", "mira"],
  labels: ["security", "enhancement"],
  milestone: "v2",
  createdAt: day("10-14"),
  comments: 3,
  subIssues: ["hushbox#42", "hushbox#43", "hushbox#47"],
  closedBy: ["hushbox#57"],
  body: `Exports are currently plain JSON. Before v2 ships, every export must be encrypted at rest.

## Proposal

Use [age](https://age-encryption.org) with an X25519 recipient per team member:

\`\`\`ts
const recipients = team.members.map((m) => m.publicKey);
await exportVault(vault, { format: "age", recipients });
\`\`\`

## Acceptance criteria

- [x] Export produces an \`.age\` file
- [x] Each active member can decrypt with their own key
- [ ] Removed members **cannot** decrypt new exports
- [ ] Docs updated

> Imports of legacy JSON exports keep working for one release.`,
});
content("hushbox#42", {
  title: "Add age as a dependency",
  state: "CLOSED",
  closedAt: day("10-30"),
  assignees: ["mira"],
  parent: "hushbox#41",
  body: "Vendor `age` 1.2 and wire it into the build.",
});
content("hushbox#43", {
  title: "Export format v2 header",
  assignees: ["octo"],
  parent: "hushbox#41",
  body: "Add a versioned header so imports can detect encrypted files.",
});
content("hushbox#47", {
  title: "Decrypt exports in the import wizard",
  parent: "hushbox#41",
  body: "Import should prompt for the member key when an `.age` file is dropped.",
});
content("hushbox#57", {
  pr: true,
  title: "Add age encryption to export pipeline",
  author: "mira",
  assignees: ["mira"],
  labels: ["security"],
  milestone: "v2",
  createdAt: day("11-11"),
  comments: 2,
  body: "Closes #41.\n\n### Changes\n- New `AgeExporter`\n- Recipients resolved from team keys\n- Snapshot tests for the header\n\n### Testing\n```\nbun test exporter\n```",
});
content("hushbox#38", {
  title: "Sync conflicts drop the newer secret",
  assignees: ["jules"],
  labels: ["bug", "sync"],
  milestone: "v2",
  createdAt: day("10-08"),
  comments: 5,
  blockedBy: ["hushbox#44"],
  body: "When two devices edit the same secret offline, the **older** write wins after sync.\n\n### Steps\n1. Edit `STRIPE_KEY` on laptop (offline)\n2. Edit it on phone, sync\n3. Bring laptop online\n\nExpected the newest value; got the laptop's value.",
});
content("hushbox#33", {
  title: "Rotate team keys on member removal",
  state: "CLOSED",
  closedAt: day("11-04"),
  assignees: ["octo"],
  labels: ["security"],
  milestone: "v2",
  createdAt: day("09-22"),
  closedBy: ["hushbox#52"],
  body: "Removing a member must rotate the team key and re-wrap every vault key.",
});
content("hushbox#52", {
  pr: true,
  title: "Key rotation on member removal",
  state: "MERGED",
  closedAt: day("11-04"),
  author: "octo",
  assignees: ["octo"],
  labels: ["security"],
  createdAt: day("10-28"),
  body: "Closes #33. Rotation runs in a background job with progress in the audit log.",
});
content("hushbox#44", {
  title: "Audit log page is slow above 10k events",
  assignees: ["sam"],
  labels: ["performance"],
  createdAt: day("10-19"),
  comments: 1,
  body: "Rendering 10k rows takes ~4s. Virtualize the table and paginate the API.",
});
content("hushbox#46", {
  title: "Dark mode contrast in share dialog",
  assignees: ["priya"],
  labels: ["design", "bug"],
  createdAt: day("11-02"),
  body: "Secondary text in the share dialog fails WCAG AA in dark mode (3.1:1).",
});
content("hushbox#49", {
  title: "Vault health checks in dashboard",
  labels: ["enhancement"],
  milestone: "v2",
  createdAt: day("11-06"),
  body: "Show weak, reused and stale secrets as a health score on the dashboard.",
});
content("hushbox#21", {
  title: "Old onboarding flow",
  state: "CLOSED",
  closedAt: day("09-30"),
  createdAt: day("08-30"),
  body: "Superseded by the v2 onboarding.",
});
content("hushbox-cli#12", {
  title: "hush login fails behind corporate proxy",
  assignees: ["jules"],
  labels: ["bug", "cli"],
  milestone: "cli",
  createdAt: day("11-01"),
  comments: 2,
  closedBy: ["hushbox-cli#15"],
  body: "`hush login` ignores `HTTPS_PROXY` and times out.\n\n```\n$ hush login\nerror: connect ETIMEDOUT 140.82.112.3:443\n```",
});
content("hushbox-cli#15", {
  pr: true,
  title: "Support HTTPS_PROXY in hush login",
  author: "jules",
  assignees: ["jules"],
  labels: ["cli"],
  createdAt: day("11-12"),
  body: "Closes #12. Uses `undici`'s `ProxyAgent` when the env var is set.",
});
content("hushbox-cli#9", {
  title: "Shell completions for zsh and fish",
  state: "CLOSED",
  closedAt: day("11-05"),
  assignees: ["sam"],
  labels: ["cli", "enhancement"],
  createdAt: day("10-15"),
  body: "Generate completions from the command tree.",
});
content("hushbox#51", {
  title: "Biometric unlock on Android",
  labels: ["enhancement"],
  createdAt: day("11-10"),
  body: "Mirror the iOS Face ID flow.",
});
content("hushbox#53", {
  title: "Crash when importing 1Password CSV with BOM",
  labels: ["bug"],
  assignees: ["mira"],
  createdAt: day("11-13"),
  comments: 1,
  body: "Files exported on Windows start with a UTF-8 BOM and the header row fails to parse.",
});

const gqlUser = (login) => ({
  login,
  name: restUser(login).name ?? login,
  avatarUrl: avatar(login),
  url: `https://github.com/${login}`,
});
const gqlLabel = (name) => ({ id: `LA_${name}`, name, color: LABELS[name] ?? "ededed" });
const gqlRef = (key) => {
  const c = CONTENT[key];
  return {
    __typename: c.kind,
    id: `${c.kind === "PullRequest" ? "PR" : "I"}_${key}`,
    title: c.title,
    number: c.number,
    state: c.state,
    url: `https://github.com/${c.repo}/${c.kind === "PullRequest" ? "pull" : "issues"}/${c.number}`,
    isDraft: false,
    repository: {
      id: `R_${c.repo}`,
      nameWithOwner: c.repo,
      name: c.repo.split("/")[1],
      owner: { login: c.repo.split("/")[0] },
    },
  };
};
function gqlContent(key) {
  const c = CONTENT[key];
  const subs = c.subIssues.map((k) => CONTENT[k]);
  const done = subs.filter((s) => s.state !== "OPEN").length;
  return {
    ...gqlRef(key),
    body: c.body ?? "",
    bodyHTML: undefined,
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
    closedAt: c.closedAt,
    closed: c.state !== "OPEN",
    stateReason: c.state === "CLOSED" ? "COMPLETED" : null,
    isDraft: false,
    merged: c.state === "MERGED",
    viewerCanUpdate: true,
    author: gqlUser(c.author),
    assignees: conn(c.assignees.map(gqlUser)),
    labels: conn(c.labels.map(gqlLabel)),
    milestone: c.milestone ? { ...MILESTONES[c.milestone], id: `MI_${c.milestone}` } : null,
    comments: { totalCount: c.comments },
    parent: c.parent ? gqlRef(c.parent) : null,
    closedByPullRequestsReferences: conn((c.closedBy ?? []).map(gqlRef)),
    subIssuesSummary: {
      total: subs.length,
      completed: done,
      percentCompleted: subs.length ? Math.round((done / subs.length) * 100) : 0,
    },
  };
}
const draftContent = (id, title, body, assignees = [], createdAt = day("11-10")) => ({
  __typename: "DraftIssue",
  id: `DI_${id}`,
  title,
  body,
  createdAt,
  updatedAt: createdAt,
  creator: gqlUser("octo"),
  assignees: conn(assignees.map(gqlUser)),
});

// Field values.
const fv = {
  status: (id) => {
    const o = STATUS.find((s) => s.id === id);
    return {
      __typename: "ProjectV2ItemFieldSingleSelectValue",
      name: o.name,
      optionId: o.id,
      color: o.color,
      field: { id: "f_status", name: "Status" },
    };
  },
  priority: (id) => {
    const o = PRIORITY.find((s) => s.id === id);
    return {
      __typename: "ProjectV2ItemFieldSingleSelectValue",
      name: o.name,
      optionId: o.id,
      color: o.color,
      field: { id: "f_priority", name: "Priority" },
    };
  },
  estimate: (n) => ({
    __typename: "ProjectV2ItemFieldNumberValue",
    number: n,
    field: { id: "f_estimate", name: "Estimate" },
  }),
  start: (d) => ({
    __typename: "ProjectV2ItemFieldDateValue",
    date: d,
    field: { id: "f_start", name: "Start date" },
  }),
  target: (d) => ({
    __typename: "ProjectV2ItemFieldDateValue",
    date: d,
    field: { id: "f_target", name: "Target date" },
  }),
  iteration: (id) => {
    const it = allIterations.find((i) => i.id === id);
    return {
      __typename: "ProjectV2ItemFieldIterationValue",
      title: it.title,
      iterationId: it.id,
      startDate: it.startDate,
      duration: it.duration,
      field: { id: "f_iteration", name: "Iteration" },
    };
  },
};
function item(projectKey, n, contentOrKey, v = {}, extra = {}) {
  const c = typeof contentOrKey === "string" ? gqlContent(contentOrKey) : contentOrKey;
  const values = [];
  if (v.status) values.push(fv.status(v.status));
  if (v.priority) values.push(fv.priority(v.priority));
  if (v.estimate != null) values.push(fv.estimate(v.estimate));
  if (v.start) values.push(fv.start(v.start));
  if (v.target) values.push(fv.target(v.target));
  if (v.iteration) values.push(fv.iteration(v.iteration));
  return {
    id: `PVTI_${projectKey}_${n}`,
    fullDatabaseId: String(9000 + projectKey.charCodeAt(0) * 100 + n),
    createdAt: c.createdAt ?? day("10-20"),
    updatedAt: c.updatedAt ?? NOW,
    isArchived: false,
    type:
      c.__typename === "DraftIssue"
        ? "DRAFT_ISSUE"
        : c.__typename === "PullRequest"
          ? "PULL_REQUEST"
          : "ISSUE",
    content: c,
    fieldValues: conn(values),
    ...extra,
  };
}
const HUSHBOX_ITEMS = [
  item("hb", 1, "hushbox#41", {
    status: "inprogress",
    priority: "p1",
    estimate: 5,
    start: "2026-11-10",
    target: "2026-11-21",
    iteration: "it22",
  }),
  item("hb", 2, "hushbox#57", {
    status: "review",
    priority: "p1",
    estimate: 3,
    start: "2026-11-11",
    target: "2026-11-19",
    iteration: "it22",
  }),
  item(
    "hb",
    3,
    draftContent(
      "migration",
      "Write migration guide for v2 vaults",
      "Cover:\n\n- Re-encrypting legacy exports\n- Rotating keys after upgrade\n- **Rollback** steps\n\nDraft lives in `docs/migrate-v2.md`.",
      ["mira"],
    ),
    {
      status: "todo",
      priority: "p2",
      estimate: 2,
      start: "2026-11-24",
      target: "2026-11-28",
      iteration: "it23",
    },
  ),
  item("hb", 4, "hushbox#38", {
    status: "blocked",
    priority: "p0",
    estimate: 8,
    start: "2026-11-03",
    target: "2026-11-20",
    iteration: "it22",
  }),
  item("hb", 5, "hushbox-cli#12", {
    status: "todo",
    priority: "p1",
    estimate: 3,
    target: "2026-11-27",
    iteration: "it23",
  }),
  item("hb", 6, "hushbox-cli#15", {
    status: "inprogress",
    priority: "p1",
    estimate: 2,
    start: "2026-11-12",
    target: "2026-11-20",
    iteration: "it22",
  }),
  item("hb", 7, "hushbox#33", {
    status: "done",
    priority: "p0",
    estimate: 5,
    start: "2026-10-26",
    target: "2026-11-04",
    iteration: "it21",
  }),
  item("hb", 8, "hushbox#52", {
    status: "done",
    priority: "p0",
    estimate: 3,
    start: "2026-10-28",
    target: "2026-11-04",
    iteration: "it21",
  }),
  item(
    "hb",
    9,
    draftContent(
      "passkey",
      "Spike: passkey unlock on macOS",
      "Timebox 2 days. Questions:\n\n1. Can we bind the vault key to a platform passkey?\n2. What happens on a new Mac?",
    ),
    { status: "todo", priority: "p3" },
  ),
  item("hb", 10, "hushbox#44", {
    status: "inprogress",
    priority: "p2",
    estimate: 5,
    start: "2026-11-09",
    target: "2026-11-25",
    iteration: "it22",
  }),
  item("hb", 11, "hushbox-cli#9", {
    status: "done",
    priority: "p3",
    estimate: 1,
    start: "2026-10-27",
    target: "2026-11-05",
    iteration: "it21",
  }),
  item("hb", 12, "hushbox#46", {
    status: "review",
    priority: "p3",
    estimate: 1,
    target: "2026-11-19",
    iteration: "it22",
  }),
  item(
    "hb",
    13,
    draftContent(
      "pricing",
      "Pricing page copy for Teams plan",
      "Need final numbers from finance before this can move.",
      [],
      day("11-14"),
    ),
    { priority: "p2" },
  ),
  item("hb", 14, "hushbox#49", {
    status: "todo",
    priority: "p2",
    estimate: 3,
    start: "2026-11-24",
    target: "2026-12-04",
    iteration: "it23",
  }),
  item("hb", 15, "hushbox#21", { status: "done", priority: "p3" }, { isArchived: true }),
];
const LOAD_TEST = PROJECTS.find((p) => p.number === 9);
const LOAD_ITEMS = Array.from({ length: 2000 }, (_, i) =>
  item(
    "lt",
    i + 1,
    draftContent(
      `lt${i}`,
      `Synthetic task ${i + 1}: ${["Encrypt", "Sync", "Audit", "Rotate", "Export", "Import"][i % 6]} ${["vault", "keys", "CLI", "dashboard", "exports"][i % 5]} ${i % 7 === 0 ? "with a deliberately longer title that truncates" : ""}`,
      "",
      i % 3 ? ["mira"] : ["octo"],
    ),
    {
      status: ["todo", "inprogress", "review", "done", "blocked"][i % 5],
      priority: ["p0", "p1", "p2", "p3"][i % 4],
      estimate: (i % 8) + 1,
      iteration: ["it21", "it22", "it23"][i % 3],
      ...(i % 4 ? { start: "2026-11-1" + (i % 9), target: "2026-11-2" + (i % 9) } : {}),
    },
  ),
);
const ITEMS_BY_PROJECT = {
  [LOAD_TEST.id]: LOAD_ITEMS,
  [HUSHBOX.id]: HUSHBOX_ITEMS,
  [PROJECTS[1].id]: [
    item("bb", 1, "hushbox#38", { status: "blocked", priority: "p0" }),
    item("bb", 2, "hushbox#53", { status: "todo", priority: "p1" }),
    item("bb", 3, "hushbox#46", { status: "review", priority: "p3" }),
  ],
  [PROJECTS[5].id]: [
    item("pr", 1, "hushbox#41", {
      status: "inprogress",
      priority: "p1",
      start: "2026-11-10",
      target: "2026-11-21",
      iteration: "it22",
    }),
    item("pr", 2, "hushbox#44", {
      status: "todo",
      priority: "p2",
      target: "2026-12-02",
      iteration: "it23",
    }),
    item("pr", 3, "hushbox#51", { status: "todo", priority: "p2", iteration: "it23" }),
    item(
      "pr",
      4,
      draftContent(
        "sla",
        "Define on-call SLA for sync service",
        "Draft an SLA with the infra team.",
      ),
      { status: "inprogress", priority: "p1" },
    ),
    item("pr", 5, "hushbox#33", { status: "done", priority: "p0", iteration: "it21" }),
    item("pr", 6, "hushbox-cli#12", { status: "review", priority: "p1", iteration: "it22" }),
  ],
};
const VIEWS = {
  [HUSHBOX.id]: [
    {
      id: "PVTV_0",
      name: "Backlog",
      number: 1,
      layout: "TABLE_LAYOUT",
      filter: "",
      fields: conn(
        [
          "f_assignees",
          "f_status",
          "f_labels",
          "f_priority",
          "f_estimate",
          "f_target",
          "f_iteration",
          "f_subprogress",
          "f_linked",
        ].map((id) => ({ id })),
      ),
      verticalGroupByFields: conn([]),
      groupByFields: conn([{ id: "f_status" }]),
      sortByFields: conn([]),
    },
    {
      id: "PVTV_3",
      name: "Release plan",
      number: 4,
      layout: "ROADMAP_LAYOUT",
      filter: "",
      fields: conn(
        ["f_assignees", "f_status", "f_priority", "f_start", "f_target"].map((id) => ({ id })),
      ),
      verticalGroupByFields: conn([]),
      groupByFields: conn([]),
      sortByFields: conn([]),
    },
    {
      id: "PVTV_1",
      name: "Sprint board",
      number: 2,
      layout: "BOARD_LAYOUT",
      filter: "iteration:@current",
      fields: conn(
        ["f_assignees", "f_status", "f_labels", "f_priority", "f_estimate", "f_iteration"].map(
          (id) => ({ id }),
        ),
      ),
      verticalGroupByFields: conn([{ id: "f_status" }]),
      groupByFields: conn([]),
      sortByFields: conn([]),
    },
    {
      id: "PVTV_2",
      name: "My work",
      number: 3,
      layout: "TABLE_LAYOUT",
      filter: "assignee:@me",
      fields: conn(FIELDS.map((f) => ({ id: f.id }))),
      verticalGroupByFields: conn([]),
      groupByFields: conn([]),
      sortByFields: conn([]),
    },
  ],
};
const UPDATES = {
  [HUSHBOX.id]: [
    {
      id: "SU_2",
      body: "Export encryption is in review. Sync conflict fix is **blocked** on the audit log perf work — moving #44 up.",
      status: "AT_RISK",
      startDate: "2026-11-09",
      targetDate: "2026-12-05",
      createdAt: day("11-16"),
      creator: gqlUser("octo"),
    },
    {
      id: "SU_1",
      body: "Key rotation shipped. CLI completions landed early.",
      status: "ON_TRACK",
      startDate: "2026-10-26",
      targetDate: "2026-12-05",
      createdAt: day("11-05"),
      creator: gqlUser("mira"),
    },
  ],
};
const WORKFLOWS = [
  ["Item closed", true],
  ["Pull request merged", true],
  ["Item added to project", true],
  ["Auto-add to project", false],
  ["Auto-archive items", false],
].map(([name, enabled], i) => ({ id: `PWF_${i}`, name, enabled, number: i + 1 }));
const REPOS = ["octo/hushbox", "octo/hushbox-cli"];

// REST shapes.
const restRepo = (full) => ({
  id: full.length * 7,
  node_id: `R_${full}`,
  name: full.split("/")[1],
  full_name: full,
  private: false,
  fork: false,
  html_url: `https://github.com/${full}`,
  description: full.endsWith("cli")
    ? "Command line client for Hushbox"
    : "End-to-end encrypted secrets for small teams",
  homepage: null,
  language: "TypeScript",
  default_branch: "main",
  stargazers_count: 412,
  watchers_count: 412,
  forks_count: 23,
  open_issues_count: 9,
  topics: ["secrets", "encryption"],
  pushed_at: NOW,
  updated_at: NOW,
  created_at: "2025-02-01T00:00:00Z",
  license: null,
  owner: viewer,
  permissions: { admin: true, maintain: true, push: true, triage: true, pull: true },
  has_issues: true,
  has_projects: true,
});
const reactions = {
  url: "",
  total_count: 0,
  "+1": 0,
  "-1": 0,
  laugh: 0,
  hooray: 0,
  confused: 0,
  heart: 0,
  rocket: 0,
  eyes: 0,
};
function restIssue(c) {
  const pr = c.kind === "PullRequest";
  return {
    id: c.restId,
    node_id: `${pr ? "PR" : "I"}_${c.key}`,
    number: c.number,
    title: c.title,
    body: c.body ?? "",
    state: c.state === "OPEN" ? "open" : "closed",
    state_reason: c.state === "CLOSED" ? "completed" : null,
    locked: false,
    comments: c.comments,
    created_at: c.createdAt,
    updated_at: c.updatedAt,
    closed_at: c.closedAt,
    html_url: `https://github.com/${c.repo}/${pr ? "pull" : "issues"}/${c.number}`,
    repository_url: `https://api.github.com/repos/${c.repo}`,
    user: restUser(c.author),
    assignee: c.assignees[0] ? restUser(c.assignees[0]) : null,
    assignees: c.assignees.map((l) => restUser(l)),
    labels: c.labels.map((name, i) => ({
      id: i + 1,
      name,
      color: LABELS[name],
      description: null,
    })),
    milestone: c.milestone
      ? { ...MILESTONES[c.milestone], due_on: MILESTONES[c.milestone].dueOn }
      : null,
    reactions: { ...reactions, "+1": c.number % 4, heart: c.number % 3 === 0 ? 1 : 0 },
    author_association: "OWNER",
    sub_issues_summary: {
      total: c.subIssues.length,
      completed: c.subIssues.filter((k) => CONTENT[k].state !== "OPEN").length,
      percent_completed: 0,
    },
    ...(pr
      ? {
          pull_request: {
            url: `https://api.github.com/repos/${c.repo}/pulls/${c.number}`,
            merged_at: c.state === "MERGED" ? c.closedAt : null,
          },
        }
      : {}),
  };
}
const issuesFor = (repo) =>
  Object.values(CONTENT)
    .filter((c) => c.repo === repo)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || b.number - a.number)
    .map(restIssue);
const COMMENTS = {
  "hushbox#41": [
    [
      "mira",
      day("11-10"),
      "I prototyped this with `age` 1.2 — decrypt of a 40 MB export takes ~180 ms on an M2. 👍",
    ],
    [
      "jules",
      day("11-12"),
      "Should we keep the legacy JSON export behind a flag for one release?\n\n> Imports of legacy JSON exports keep working for one release.\n\nAh, already covered.",
    ],
    [
      "octo",
      day("11-15"),
      "Split into sub-issues. PR #57 covers the exporter; import wizard is #47.",
    ],
  ],
};
const restComments = (key) =>
  (COMMENTS[key] ?? []).map(([login, at, body], i) => ({
    id: 5000 + i,
    node_id: `IC_${key}_${i}`,
    body,
    created_at: at,
    updated_at: at,
    html_url: `https://github.com/x#issuecomment-${5000 + i}`,
    user: restUser(login),
    author_association: login === "octo" ? "OWNER" : "MEMBER",
    reactions: { ...reactions, "+1": i },
  }));

// ─── GitHub fixture router ──────────────────────────────────────────────────

const report = {
  round,
  base,
  pageErrors: [],
  consoleErrors: [],
  warnings: [],
  unknownGraphql: [],
  unhandledRest: [],
  refusedWrites: [],
};
const warn = (shot, message) => {
  report.warnings.push({ shot, message });
  console.warn(`  WARN [${shot}] ${message}`);
};
const unknownGql = new Set();
report.failures = [];
const fail = (shot, message) => {
  report.failures.push({ shot, message });
  console.error(`  FAIL [${shot}] ${message}`);
};
const unhandledRest = new Set();

function contentByNode(id) {
  return Object.values(CONTENT).find(
    (c) => `${c.kind === "PullRequest" ? "PR" : "I"}_${c.key}` === id,
  );
}
function graphqlData(query, v = {}, state = {}) {
  const q = query.replace(/\s+/g, " ");
  const op = q.match(/^\s*(?:query|mutation)\s+(\w+)/)?.[1];
  const items = (state.items ??= structuredClone(ITEMS_BY_PROJECT));
  const findItem = (id) =>
    Object.values(items)
      .flat()
      .find((i) => i.id === id);
  const fieldValue = (f, value) => {
    if (value.singleSelectOptionId) {
      const o = f.options.find((x) => x.id === value.singleSelectOptionId);
      return {
        __typename: "ProjectV2ItemFieldSingleSelectValue",
        name: o.name,
        optionId: o.id,
        color: o.color,
        field: { id: f.id, name: f.name },
      };
    }
    if (value.iterationId) {
      const it = allIterations.find((x) => x.id === value.iterationId);
      return {
        __typename: "ProjectV2ItemFieldIterationValue",
        title: it.title,
        iterationId: it.id,
        startDate: it.startDate,
        duration: it.duration,
        field: { id: f.id, name: f.name },
      };
    }
    if (value.date)
      return {
        __typename: "ProjectV2ItemFieldDateValue",
        date: value.date,
        field: { id: f.id, name: f.name },
      };
    if (value.number != null)
      return {
        __typename: "ProjectV2ItemFieldNumberValue",
        number: value.number,
        field: { id: f.id, name: f.name },
      };
    return {
      __typename: "ProjectV2ItemFieldTextValue",
      text: value.text,
      field: { id: f.id, name: f.name },
    };
  };
  if (state.writes === "refuse" && /^\s*mutation/.test(q)) return { refused: true };
  switch (op) {
    case "ProjectOwners":
      return {
        viewer: {
          ...userOwner,
          avatarUrl: avatar("octo"),
          organizations: conn([{ ...orgOwner, avatarUrl: avatar("hushlabs") }]),
        },
      };
    case "OwnerProjects":
      return { owner: { projectsV2: conn(PROJECTS.filter((p) => p.owner.login === v.login)) } };
    case "RepoProjects":
      return {
        repository: {
          projectsV2: conn(v.repo === "hushbox" ? [HUSHBOX, PROJECTS[1], PROJECTS[5]] : []),
        },
      };
    case "ProjectMeta": {
      const kind = q.includes("organization(") ? "Organization" : "User";
      const p = PROJECTS.find(
        (x) => x.owner.__typename === kind && x.owner.login === v.login && x.number === v.number,
      );
      if (!p) return { owner: { projectV2: null } };
      return {
        owner: {
          projectV2: {
            ...p,
            fields: conn(projectById.has(p.id) ? FIELDS : []),
            views: conn(
              VIEWS[p.id] ?? [
                {
                  id: `PVTV_${p.id}`,
                  name: "View 1",
                  number: 1,
                  layout: "TABLE_LAYOUT",
                  filter: "",
                  fields: conn(["f_assignees", "f_status", "f_priority"].map((id) => ({ id }))),
                  verticalGroupByFields: conn([]),
                  groupByFields: conn([]),
                  sortByFields: conn([]),
                },
              ],
            ),
            statusUpdates: conn((UPDATES[p.id] ?? []).slice(0, 1)),
            archivedItems: { totalCount: (items[p.id] ?? []).filter((i) => i.isArchived).length },
            linkedRepositories: conn(
              (p.id === HUSHBOX.id ? REPOS : p.id === PROJECTS[5].id ? ["octo/hushbox"] : []).map(
                (r) => ({ id: `R_${r}`, nameWithOwner: r, name: r.split("/")[1] }),
              ),
            ),
          },
        },
      };
    }
    case "ProjectItems": {
      // Real GitHub pages by 100; so do we (exercises streaming).
      const archived = v.archived?.[0] === "ARCHIVED";
      const list = (items[v.id] ?? []).filter((i) => !!i.isArchived === archived);
      const start = v.after ? Number(v.after) : 0;
      const page = list.slice(start, start + 100);
      const end = start + page.length;
      return {
        node: {
          items: {
            nodes: page,
            totalCount: list.length,
            pageInfo: { hasNextPage: end < list.length, endCursor: String(end) },
          },
        },
      };
    }
    case "ProjectItem":
      return { node: findItem(v.id) ?? null };
    case "ProjectViewMembers":
      return { node: { items: conn((items[v.id] ?? []).filter((i) => !i.isArchived)) } };
    case "ProjectItemDetail": {
      const c = contentByNode(v.id);
      const draft = Object.values(items)
        .flat()
        .find((i) => i.content?.id === v.id);
      if (!c)
        return {
          node: draft
            ? { __typename: "DraftIssue", id: v.id, body: draft.content.body ?? "" }
            : null,
        };
      const memberships = Object.entries(items).flatMap(([pid, list]) =>
        list
          .filter((i) => i.content?.id === v.id)
          .map((i) => ({
            id: i.id,
            project: { ...projectById.get(pid), statusField: fieldsById.get("f_status") },
            status: i.fieldValues.nodes.find((n) => n.field.id === "f_status") ?? null,
          })),
      );
      return {
        node: {
          __typename: c.kind,
          id: v.id,
          body: c.body ?? "",
          subIssues: conn(
            c.subIssues.map((k) => ({
              ...gqlRef(k),
              stateReason: null,
              assignees: conn(CONTENT[k].assignees.map(gqlUser)),
            })),
          ),
          blockedBy: conn((c.blockedBy ?? []).map(gqlRef)),
          blocking: conn([]),
          closedByPullRequestsReferences: conn((c.closedBy ?? []).map(gqlRef)),
          projectItems: conn(memberships),
        },
      };
    }
    case "ProjectStatusUpdates":
      return { node: { statusUpdates: conn(UPDATES[v.id] ?? []) } };
    case "ProjectWorkflows":
      return { node: { workflows: conn(WORKFLOWS) } };
    case "ProjectViewerRepos":
      return {
        viewer: {
          repositories: conn(
            REPOS.map((r) => ({
              id: `R_${r}`,
              name: r.split("/")[1],
              nameWithOwner: r,
              owner: { login: "octo" },
            })),
          ),
        },
      };
    case "ProjectRepoPickers":
      return {
        repository: {
          id: `R_${v.owner}/${v.name}`,
          labels: conn(Object.keys(LABELS).map(gqlLabel)),
          assignableUsers: conn(
            people.map((p) => ({ id: p.node_id, login: p.login, avatarUrl: p.avatar_url })),
          ),
          milestones: conn(
            Object.entries(MILESTONES).map(([k, m]) => ({
              id: `MI_${k}`,
              number: m.number,
              title: m.title,
              dueOn: m.dueOn,
            })),
          ),
        },
      };
    case "RepoFavicons":
      return {}; // no favicons in fixtures (every alias resolves null)
    case "ProjectSearchIssues":
      return {
        search: {
          nodes: Object.keys(CONTENT)
            .slice(0, 8)
            .map((k) => ({ ...gqlRef(k), stateReason: null })),
        },
      };
    case "IssueProjects": {
      const c = CONTENT[`${v.repo}#${v.number}`];
      const id = c ? `${c.kind === "PullRequest" ? "PR" : "I"}_${c.key}` : null;
      const memberships = Object.entries(items).flatMap(([pid, list]) =>
        list
          .filter((i) => i.content?.id === id && !i.isArchived)
          .map((i) => ({
            id: i.id,
            isArchived: false,
            project: { ...projectById.get(pid), statusField: fieldsById.get("f_status") },
            status: i.fieldValues.nodes.find((n) => n.field.id === "f_status") ?? null,
          })),
      );
      return {
        repository: { issueOrPullRequest: c ? { id, projectItems: conn(memberships) } : null },
      };
    }
    // ─── Writes (applied to this browser context's copy) ───
    case "UpdateProjectV2ItemFieldValue": {
      const it = findItem(v.input.itemId);
      const f = fieldsById.get(v.input.fieldId);
      if (!it || !f) return { result: null };
      it.fieldValues.nodes = [
        ...it.fieldValues.nodes.filter((n) => n.field.id !== f.id),
        fieldValue(f, v.input.value),
      ];
      return { result: { clientMutationId: null } };
    }
    case "ClearProjectV2ItemFieldValue": {
      const it = findItem(v.input.itemId);
      if (it)
        it.fieldValues.nodes = it.fieldValues.nodes.filter((n) => n.field.id !== v.input.fieldId);
      return { result: { clientMutationId: null } };
    }
    case "UpdateProjectV2ItemPosition": {
      const list = items[v.input.projectId];
      const i = list.findIndex((x) => x.id === v.input.itemId);
      const [moving] = list.splice(i, 1);
      const at = v.input.afterId ? list.findIndex((x) => x.id === v.input.afterId) + 1 : 0;
      list.splice(at, 0, moving);
      return { result: { clientMutationId: null } };
    }
    case "AddProjectV2DraftIssue": {
      const list = (items[v.input.projectId] ??= []);
      const it = item(
        "new",
        list.length + 100 + Math.floor(Math.random() * 1000),
        draftContent(`n${Date.now()}`, v.input.title, v.input.body ?? ""),
      );
      list.push(it);
      return { result: { projectItem: it } };
    }
    case "ArchiveProjectV2Item":
    case "UnarchiveProjectV2Item": {
      const it = findItem(v.input.itemId);
      if (it) it.isArchived = op === "ArchiveProjectV2Item";
      return { result: { clientMutationId: null } };
    }
    case "DeleteProjectV2Item": {
      const list = items[v.input.projectId];
      items[v.input.projectId] = list.filter((x) => x.id !== v.input.itemId);
      return { result: { clientMutationId: null } };
    }
  }
  if (/^\s*mutation/.test(q)) return { refused: true };
  // Shell / reference-page queries that only need a harmless shape.
  if (/query TabStatuses/.test(q)) return { viewer: { id: "U_octo" } };
  if (q.includes("reactionGroups"))
    return { repository: { issue: { reactionGroups: [], comments: conn([]) }, pullRequest: null } };
  if (/repository\(owner/.test(q) && q.includes("pullRequest("))
    return { repository: { pullRequest: null } };
  if (/viewer\s*\{\s*id login/.test(q) || /viewer\s*\{\s*login/.test(q))
    return { viewer: { ...userOwner, name: "Octo Cat", avatarUrl: avatar("octo") } };
  unknownGql.add(q.slice(0, 160));
  return {};
}
const FIXTURE_ITEMS_BY_NUMBER = Object.fromEntries(
  [
    [HUSHBOX, 2, (i) => i.fieldValues.nodes.some((n) => n.iterationId === "it22")],
    [HUSHBOX, 3, (i) => i.content?.assignees?.nodes?.some((a) => a.login === "octo")],
  ].map(([p, n, pick]) => [
    `${p.number}/${n}`,
    ITEMS_BY_PROJECT[p.id].filter((i) => !i.isArchived && pick(i)),
  ]),
);

async function installFixtures(context, state) {
  await context.route("https://api.github.com/**", async (route) => {
    const req = route.request();
    if (LIVE) {
      // Read-only pass against real GitHub: reads go through, every write is refused.
      const body =
        req.method() === "POST" && new URL(req.url()).pathname === "/graphql"
          ? (req.postDataJSON()?.query ?? "")
          : "";
      const write =
        req.method() !== "GET" && !(req.method() === "POST" && !/^\s*mutation/.test(body));
      if (write) {
        report.refusedWrites.push({
          shot: state.shot,
          method: req.method(),
          path: new URL(req.url()).pathname,
        });
        return route.fulfill({
          status: 403,
          contentType: "application/json",
          body: JSON.stringify({ message: "Live pass is read-only" }),
        });
      }
      return route.continue();
    }
    const url = new URL(req.url());
    const path = url.pathname;
    const method = req.method();
    const json = (body, status = 200) =>
      route
        .fulfill({ status, contentType: "application/json", body: JSON.stringify(body) })
        .catch(() => {});
    if (path === "/graphql") {
      const { query = "", variables = {} } = req.postDataJSON() ?? {};
      if (state.hold?.(path, query)) return new Promise(() => {}); // never answered: loading state
      const data = graphqlData(query, variables, state);
      if (data.refused) {
        report.refusedWrites.push({ shot: state.shot, query: query.slice(0, 120) });
        warn(state.shot, `refused GraphQL mutation: ${query.slice(0, 80)}`);
        return json({
          errors: [{ message: "Fixture: writes are disabled in the screenshot harness" }],
        });
      }
      return json({ data });
    }
    if (state.hold?.(path, "")) return new Promise(() => {});
    if (method !== "GET") {
      report.refusedWrites.push({ shot: state.shot, method, path });
      warn(state.shot, `refused REST ${method} ${path}`);
      return json({ message: "Fixture: writes are disabled in the screenshot harness" }, 403);
    }
    let m;
    if (path === "/user")
      return json({
        ...viewer,
        public_repos: 2,
        followers: 40,
        following: 3,
        created_at: "2020-01-01T00:00:00Z",
      });
    if ((m = path.match(/^\/users\/([^/]+)$/)))
      return json({
        ...restUser(m[1]),
        bio: null,
        company: null,
        blog: null,
        location: null,
        email: null,
        twitter_username: null,
        public_repos: 2,
        followers: 40,
        following: 3,
        created_at: "2020-01-01T00:00:00Z",
      });
    if (/^\/(users|orgs)\/[^/]+\/projectsV2\/\d+\/views\/\d+\/items$/.test(path)) {
      const [, , , , number, , view] = path.split("/");
      return json(
        (FIXTURE_ITEMS_BY_NUMBER[`${number}/${view}`] ?? []).map((i) => ({ node_id: i.id, id: 1 })),
      );
    }
    if (path === "/user/orgs" || /^\/users\/[^/]+\/orgs$/.test(path))
      return json([
        { id: 9, login: "hushlabs", avatar_url: avatar("hushlabs"), node_id: "O_hushlabs" },
      ]);
    if (path === "/user/repos" || /^\/(users|orgs)\/[^/]+\/repos$/.test(path))
      return json(REPOS.map(restRepo));
    if (path === "/search/issues") {
      const q = url.searchParams.get("q") ?? "";
      const repo = q.match(/repo:(\S+)/)?.[1];
      let rows = repo ? issuesFor(repo) : REPOS.flatMap(issuesFor);
      if (q.includes("is:pr") || q.includes("type:pr")) rows = rows.filter((r) => r.pull_request);
      if (q.includes("is:issue") || q.includes("type:issue"))
        rows = rows.filter((r) => !r.pull_request);
      if (q.includes("is:open") || q.includes("state:open"))
        rows = rows.filter((r) => r.state === "open");
      if (q.includes("is:closed") || q.includes("state:closed"))
        rows = rows.filter((r) => r.state === "closed");
      return json({ total_count: rows.length, incomplete_results: false, items: rows });
    }
    if (path === "/search/users")
      return json({ total_count: people.length, incomplete_results: false, items: people });
    if (path === "/notifications") return json([]);
    if ((m = path.match(/^\/repos\/([^/]+\/[^/]+)(\/.*)?$/))) {
      const repo = m[1];
      const rest = m[2] ?? "";
      if (!REPOS.includes(repo)) return json({ message: "Not Found" }, 404);
      if (rest === "") return json(restRepo(repo));
      if (rest === "/issues") return json(issuesFor(repo));
      if ((m = rest.match(/^\/(?:issues|pulls)\/(\d+)$/))) {
        const c = CONTENT[`${repo.split("/")[1]}#${m[1]}`];
        return c ? json(restIssue(c)) : json({ message: "Not Found" }, 404);
      }
      if ((m = rest.match(/^\/issues\/(\d+)\/comments$/)))
        return json(restComments(`${repo.split("/")[1]}#${m[1]}`));
      if ((m = rest.match(/^\/issues\/(\d+)\/dependencies\/blocked_by$/))) {
        const c = CONTENT[`${repo.split("/")[1]}#${m[1]}`];
        return json((c?.blockedBy ?? []).map((k) => restIssue(CONTENT[k])));
      }
      if ((m = rest.match(/^\/issues\/(\d+)\/sub_issues$/))) {
        const c = CONTENT[`${repo.split("/")[1]}#${m[1]}`];
        return json((c?.subIssues ?? []).map((k) => restIssue(CONTENT[k])));
      }
      if (rest.endsWith("/timeline") || rest.endsWith("/events")) return json([]);
      if (rest.endsWith("/reactions")) return json([]);
      if (rest === "/labels")
        return json(
          Object.entries(LABELS).map(([name, color], i) => ({
            id: i + 1,
            name,
            color,
            description: null,
          })),
        );
      if (rest === "/collaborators" || rest === "/assignees") return json(people);
      if (rest === "/milestones")
        return json(Object.values(MILESTONES).map((x) => ({ ...x, due_on: x.dueOn })));
      if (rest === "/languages") return json({ TypeScript: 9000, Rust: 1200 });
      if (rest === "/branches")
        return json([{ name: "main", commit: { sha: "a".repeat(40), url: "" }, protected: true }]);
      if (rest.startsWith("/readme"))
        return json({
          type: "file",
          name: "README.md",
          path: "README.md",
          sha: "a".repeat(40),
          size: 20,
          encoding: "base64",
          content: Buffer.from("# Hushbox\n\nEncrypted secrets.").toString("base64"),
          html_url: "",
          download_url: "",
        });
      if (/^\/pulls(\/\d+\/(reviews|comments|commits|files|requested_reviewers))?$/.test(rest))
        return json([]);
    }
    unhandledRest.add(`${method} ${path}`);
    return json([]);
  });
  const svg = (label) =>
    `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="hsl(30 10% 60%)"/><text x="32" y="41" font-family="sans-serif" font-size="26" text-anchor="middle" fill="white">${label}</text></svg>`;
  await context.route(/^https:\/\/(avatars\.githubusercontent\.com|github\.com)\//, (r) =>
    r.fulfill({ status: 200, contentType: "image/svg+xml", body: svg("?") }),
  );
  await context.route("https://cloud.umami.is/**", (r) => r.fulfill({ status: 200, body: "" }));
}

// ─── Page helpers ───────────────────────────────────────────────────────────

async function settle(page, shot, { timeout = 12000 } = {}) {
  await page.waitForLoadState("domcontentloaded");
  const ok = await page
    .waitForFunction(
      () => {
        const busy = [...document.querySelectorAll('[role="status"],[aria-busy="true"]')].some(
          (e) => e.getAttribute("aria-busy") === "true" || /^\s*Loading/i.test(e.textContent || ""),
        );
        const skeleton = [...document.querySelectorAll('[data-slot="skeleton"]')].some(
          (e) => e.getBoundingClientRect().width > 0,
        );
        return document.body.innerText.trim().length > 0 && !busy && !skeleton;
      },
      null,
      { timeout, polling: 150 },
    )
    .then(() => true)
    .catch(() => false);
  if (!ok) warn(shot, "page still shows loading indicators after timeout");
  await page.waitForTimeout(350);
}
const overlaySelector =
  '[role="listbox"],[role="menu"],[role="dialog"],[data-radix-popper-content-wrapper],[data-slot="popover-content"],[data-slot="dropdown-menu-content"],[data-slot="select-content"],[cmdk-root]';
async function overlayOpen(page) {
  return page
    .locator(overlaySelector)
    .filter({ visible: true })
    .count()
    .then((n) => n > 0)
    .catch(() => false);
}
/** Try candidate locators in order; click the first visible one. */
async function clickFirst(page, shot, label, candidates, { timeout = 2500 } = {}) {
  for (const make of candidates) {
    const loc = make(page).filter({ visible: true }).first();
    try {
      await loc.waitFor({ state: "visible", timeout });
      const tag = await loc.evaluate((e) => e.tagName).catch(() => "");
      if (tag === "SELECT") {
        // Native <select> popups are drawn by the OS and never appear in screenshots.
        warn(
          shot,
          `${label}: trigger is a native <select> (popup not capturable); focused it instead`,
        );
        await loc.focus();
        return "native-select";
      }
      await loc.click({ timeout });
      return "clicked";
    } catch {
      timeout = 600; // the first candidate gets the long wait, the rest are quick probes
    }
  }
  warn(shot, `${label}: no trigger found`);
  return null;
}
const projectUrl = (p, params = {}) => {
  const qs = new URLSearchParams(params).toString();
  return `/projects/${p.owner.__typename === "Organization" ? "orgs" : "users"}/${p.owner.login}/${p.number}${qs ? `?${qs}` : ""}`;
};
const itemOf = (n) => HUSHBOX_ITEMS[n - 1];

/** Open an item in the panel by clicking its title. */
async function openTask(page, shot, n, view = "1") {
  const it = itemOf(n);
  await page.goto(base + projectUrl(HUSHBOX, { view }));
  await settle(page, shot);
  const link = page.locator(`[data-item-link="${it.id}"]`).first();
  try {
    await link.click({ timeout: 4000 });
  } catch {
    warn(shot, "item link not clickable; using ?item=");
    await page.goto(base + projectUrl(HUSHBOX, { view, item: it.id }));
  }
  await page.waitForTimeout(500);
  await settle(page, shot);
}

// Live (read-only) shots against the signed-in account's real projects.
const LIVE_SHOTS = [
  { name: "live-directory", url: "/projects" },
  { name: "live-project", url: process.env.LIVE_PROJECT || "/projects/users/daedlock/4" },
  {
    name: "live-project-panel",
    url: process.env.LIVE_PROJECT || "/projects/users/daedlock/4",
    async act(page, shot) {
      await page.waitForTimeout(2500);
      const link = page.locator("[data-item-link]").nth(2);
      await link.click().catch(() => warn(shot, "no item link"));
      await page.waitForTimeout(2500);
    },
  },
  {
    name: "live-project-overview",
    url: `${process.env.LIVE_PROJECT || "/projects/users/daedlock/4"}?view=overview`,
  },
];

// ─── Shot list ──────────────────────────────────────────────────────────────

const SHOTS = [
  { name: "projects-home", url: "/projects" },
  { name: "projects-home-loading", url: "/projects", loading: true },
  {
    name: "create-project",
    url: "/projects",
    async act(page, shot) {
      const r = await clickFirst(page, shot, "new project", [
        (p) => p.getByRole("button", { name: /new project/i }),
      ]);
      if (!r) return;
      await page.waitForTimeout(300);
      await page
        .getByRole("dialog")
        .getByLabel("Title")
        .fill("Hushbox v2.1")
        .catch(() => warn(shot, "no title field"));
    },
  },
  { name: "repo-projects", url: "/octo/hushbox/projects" },
  { name: "project-list", url: projectUrl(HUSHBOX, { view: "1" }) },
  {
    name: "project-list-status-picker",
    url: projectUrl(HUSHBOX, { view: "1" }),
    async act(page, shot) {
      await clickFirst(page, shot, "row status glyph", [
        (p) => p.getByRole("button", { name: /^Status:/ }),
      ]);
      await page.waitForTimeout(350);
    },
  },
  {
    name: "project-display",
    url: projectUrl(HUSHBOX, { view: "1" }),
    async act(page, shot) {
      await clickFirst(page, shot, "display", [
        (p) => p.getByRole("button", { name: /^Display options/ }),
      ]);
      await page.waitForTimeout(350);
    },
  },
  {
    name: "project-filter-dirty",
    url: projectUrl(HUSHBOX, { view: "1", f: "status:Todo -label:bug" }),
  },
  { name: "project-board", url: projectUrl(HUSHBOX, { view: "2" }) },
  {
    name: "project-board-swimlanes",
    url: projectUrl(HUSHBOX, { view: "2", f: "" }),
    storage: {
      "githut.project-views": JSON.stringify({
        state: {
          views: {
            [`${HUSHBOX.id}/PVTV_1`]: {
              subGroupBy: "field:f_priority",
              collapsed: [],
              hiddenLanes: [],
            },
          },
          lastView: {},
        },
        version: 0,
      }),
    },
  },
  { name: "project-roadmap", url: projectUrl(HUSHBOX, { view: "4" }) },
  { name: "project-mywork", url: projectUrl(HUSHBOX, { view: "3" }) },
  { name: "project-overview", url: projectUrl(HUSHBOX, { view: "overview" }) },
  {
    name: "project-settings",
    url: projectUrl(HUSHBOX, { view: "1" }),
    async act(page, shot) {
      await clickFirst(page, shot, "project actions", [
        (p) => p.getByRole("button", { name: "Project actions" }),
      ]);
      await page.waitForTimeout(250);
      await clickFirst(page, shot, "settings", [
        (p) => p.getByRole("menuitem", { name: /settings/i }),
      ]);
      await page.waitForTimeout(400);
    },
  },
  {
    name: "project-settings-fields",
    url: projectUrl(HUSHBOX, { view: "1" }),
    async act(page, shot) {
      await clickFirst(page, shot, "project actions", [
        (p) => p.getByRole("button", { name: "Project actions" }),
      ]);
      await page.waitForTimeout(250);
      await clickFirst(page, shot, "settings", [
        (p) => p.getByRole("menuitem", { name: /settings/i }),
      ]);
      await page.waitForTimeout(300);
      // Phones pick the section from a dropdown.
      if ((page.viewportSize()?.width ?? 0) < 640)
        await page
          .getByRole("button", { name: /^Settings section:/ })
          .click()
          .catch(() => {});
      await clickFirst(page, shot, "fields", [
        (p) => p.getByRole("button", { name: "Fields", exact: true }),
        (p) => p.getByRole("menuitemradio", { name: "Fields" }),
      ]);
      await page.waitForTimeout(300);
      await clickFirst(page, shot, "options", [
        (p) => p.getByRole("button", { name: "Edit Status values" }),
      ]);
      await page.waitForTimeout(300);
    },
  },
  { name: "project-archived", url: projectUrl(HUSHBOX, { view: "1", archived: "true" }) },
  { name: "task-issue", act: (page, shot) => openTask(page, shot, 1) },
  { name: "task-draft", act: (page, shot) => openTask(page, shot, 3) },
  { name: "task-board", act: (page, shot) => openTask(page, shot, 1, "2") },
  {
    // Space peeks: a preview over the list; focus stays on the row.
    name: "task-peek",
    url: projectUrl(HUSHBOX, { view: "1" }),
    async act(page, shot) {
      await page
        .locator(`[data-item-link="${itemOf(1).id}"]`)
        .first()
        .focus();
      await page.keyboard.press(" ");
      await page.waitForTimeout(400);
      if (!(await page.locator("[data-item-panel]").count())) fail(shot, "peek: no panel");
      if (new URL(page.url()).searchParams.get("item"))
        fail(shot, "peek: should not change the URL");
    },
  },
  {
    // Click opens the item's page; Esc goes back to the view at the same row.
    name: "x-item-page-roundtrip",
    url: projectUrl(HUSHBOX, { view: "1" }),
    async act(page, shot) {
      const id = itemOf(1).id;
      await page.locator(`[data-item-link="${id}"]`).first().click();
      await page.waitForTimeout(400);
      if (!new URL(page.url()).searchParams.get("item")) fail(shot, "page: ?item= not set");
      await page.keyboard.press("Escape");
      await page.waitForTimeout(500);
      if (new URL(page.url()).searchParams.get("item"))
        fail(shot, "page: Esc didn't return to the view");
      const focused = await page.evaluate(() =>
        document.activeElement?.getAttribute("data-item-link"),
      );
      if (focused !== id) fail(shot, `page: focus returned to ${focused}, expected ${id}`);
    },
  },
  {
    name: "composer",
    url: projectUrl(HUSHBOX, { view: "1" }),
    async act(page, shot) {
      await page
        .locator("[data-project-canvas]")
        .click({ position: { x: 5, y: 5 } })
        .catch(() => {});
      await page.keyboard.press("c");
      await page.waitForTimeout(300);
      await page.keyboard.type("Rotate staging keys");
    },
  },
  {
    name: "bulk-select",
    url: projectUrl(HUSHBOX, { view: "1" }),
    async act(page, shot) {
      const boxes = page.getByRole("checkbox");
      if ((page.viewportSize()?.width ?? 0) < 480) {
        // Phones: selection starts from the row's menu; then the checkboxes show.
        await page.locator("[data-item-row]").first().click({ button: "right" });
        await page
          .getByRole("menuitem", { name: "Select" })
          .click()
          .catch(() => warn(shot, "no Select item"));
        await page.waitForTimeout(200);
        await boxes
          .nth(1)
          .click({ force: true })
          .catch(() => warn(shot, "no checkbox after Select"));
        await page.waitForTimeout(400);
        return;
      }
      await boxes
        .nth(0)
        .click({ force: true })
        .catch(() => warn(shot, "no checkbox"));
      await boxes
        .nth(1)
        .click({ force: true })
        .catch(() => {});
      await page.waitForTimeout(400);
    },
  },
  { name: "project-empty", url: projectUrl(PROJECTS[2], {}) },
  {
    name: "project-loading",
    url: projectUrl(HUSHBOX, { view: "1" }),
    loading: true,
    holdOp: "query ProjectItems",
  },
  { name: "org-project-list", url: projectUrl(PROJECTS[5], {}) },
  // ─── Performance: 2,000 items (§13) ───
  {
    name: "perf-2000",
    url: projectUrl(LOAD_TEST, {}),
    async act(page, shot) {
      const t0 = Date.now();
      await page.waitForFunction(
        () => document.querySelectorAll("[data-item-row]").length > 0,
        null,
        { timeout: 15000 },
      );
      const firstRows = Date.now() - t0;
      await page.waitForFunction(
        () => !document.querySelector("[role=status]")?.textContent?.startsWith("Loading"),
        null,
        { timeout: 30000 },
      );
      const allLoaded = Date.now() - t0;
      const cdp = process.env.PROFILE ? await page.context().newCDPSession(page) : null;
      if (cdp) {
        await cdp.send("Profiler.enable");
        await cdp.send("Profiler.setSamplingInterval", { interval: 200 });
        await cdp.send("Profiler.start");
      }
      const result = await page.evaluate(async () => {
        const el = document.querySelector("[data-project-canvas]");
        const times = [];
        let last = performance.now();
        for (let i = 0; i < 180; i++) {
          el.scrollTop += 120;
          await new Promise((r) => requestAnimationFrame(r));
          const now = performance.now();
          times.push(now - last);
          last = now;
        }
        times.sort((a, b) => a - b);
        return {
          mounted: document.querySelectorAll("[data-item-row]").length,
          medianFrame: Math.round(times[Math.floor(times.length / 2)] * 10) / 10,
          p95Frame: Math.round(times[Math.floor(times.length * 0.95)] * 10) / 10,
          longFrames: times.filter((t) => t > 33).length,
        };
      });
      if (cdp) {
        const { profile } = await cdp.send("Profiler.stop");
        const self = new Map();
        const total = profile.samples.length;
        const byId = new Map(profile.nodes.map((n) => [n.id, n]));
        for (const id of profile.samples) {
          const n = byId.get(id);
          const f = n.callFrame;
          const key = `${f.functionName || "(anon)"} ${f.url.split("/").slice(-2).join("/").replace(/\?.*/, "")}:${f.lineNumber}`;
          self.set(key, (self.get(key) ?? 0) + 1);
        }
        const top = [...self].sort((a, b) => b[1] - a[1]).slice(0, 25);
        console.log(
          "  PROFILE (self %):\n" +
            top.map(([k, v]) => `    ${((v / total) * 100).toFixed(1)}%  ${k}`).join("\n"),
        );
      }
      // j/k latency: keydown → focused row changes.
      const jk = await page.evaluate(async () => {
        const link = document.querySelector("[data-item-link]");
        link?.focus();
        const out = [];
        for (let i = 0; i < 20; i++) {
          const before = document.activeElement;
          const t = performance.now();
          window.dispatchEvent(new KeyboardEvent("keydown", { key: "j", bubbles: true }));
          await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
          if (document.activeElement !== before) out.push(performance.now() - t);
        }
        out.sort((a, b) => a - b);
        return { moves: out.length, medianMs: Math.round(out[Math.floor(out.length / 2)] ?? -1) };
      });
      console.log(
        `  PERF ${shot}: first rows ${firstRows}ms, all 2000 loaded ${allLoaded}ms, ${JSON.stringify(result)}, j/k ${JSON.stringify(jk)}`,
      );
      if (result.mounted > 120) fail(shot, `virtualization: ${result.mounted} rows mounted`);
    },
  },
  // ─── Interactions (stateful fixtures; assertions fail the run) ───
  {
    name: "x-status-edit",
    url: projectUrl(HUSHBOX, { view: "1" }),
    async act(page, shot) {
      const row = page.locator('[data-item-row="PVTI_hb_9"]');
      await row.getByRole("button", { name: /^Status:/ }).click();
      await page.keyboard.press("2"); // In Progress
      await page.waitForTimeout(700);
      const where = () =>
        page.evaluate(() => {
          const entries = [...document.querySelectorAll("[data-entry]")];
          const i = entries.findIndex((e) => e.getAttribute("data-entry") === "PVTI_hb_9");
          const header = entries
            .slice(0, i)
            .reverse()
            .find((e) => e.getAttribute("data-entry")?.startsWith("h:"));
          return { group: header?.getAttribute("data-entry"), tag: entries[i]?.textContent ?? "" };
        });
      let at = await where();
      if (at.group !== "h:inprogress") {
        // The new group is off screen: the departure hold keeps the row, tagged, until focus moves on.
        if (!at.tag.includes("Moved to In Progress"))
          fail(shot, `status edit: held row has no "Moved to" tag (under ${at.group})`);
        await page.keyboard.press("j");
        await page.waitForTimeout(700);
        at = await where();
      }
      if (at.group !== "h:inprogress")
        fail(shot, `status edit: row is under ${at.group}, expected h:inprogress`);
    },
  },
  {
    name: "x-composer-create",
    url: projectUrl(HUSHBOX, { view: "1" }),
    async act(page, shot) {
      await page.locator("[data-project-canvas]").click({ position: { x: 4, y: 4 } });
      await page.keyboard.press("c");
      await page.keyboard.type("Rotate staging keys");
      await page.keyboard.press("Enter");
      await page.waitForTimeout(900);
      const found = await page.getByText("Rotate staging keys", { exact: true }).count();
      if (!found) fail(shot, "composer: created draft not rendered");
      const value = await page
        .getByRole("textbox", { name: "New item title" })
        .inputValue()
        .catch(() => "missing");
      if (value !== "") fail(shot, `composer: input should clear and stay open, got "${value}"`);
    },
  },
  {
    name: "x-board-keyboard-move",
    url: projectUrl(HUSHBOX, { view: "2", f: "" }),
    async act(page, shot) {
      const link = page.locator('[data-item-link="PVTI_hb_1"]');
      // Phones show one lane at a time: step to the card's lane first.
      for (let i = 0; i < 6 && !(await link.count()); i++)
        await page.getByRole("button", { name: "Next lane" }).click();
      await link.focus();
      await page.keyboard.press("Shift+ArrowRight");
      await page.waitForTimeout(900);
      const lane = await page.evaluate(() =>
        document
          .querySelector('[data-item-row="PVTI_hb_1"]')
          ?.closest("section")
          ?.getAttribute("aria-label"),
      );
      if (!lane?.startsWith("Review"))
        fail(shot, `board move: card is in "${lane}", expected Review`);
    },
  },
  {
    name: "x-list-drag",
    url: projectUrl(HUSHBOX, { view: "1" }),
    async act(page, shot) {
      // Drag "Spike: passkey unlock" (Todo) onto the In Progress group's first row.
      const from = await page.locator('[data-item-row="PVTI_hb_9"]').boundingBox();
      const to = await page.locator('[data-item-row="PVTI_hb_1"]').boundingBox();
      if (!from || !to) return fail(shot, "list drag: rows not found");
      await page.mouse.move(from.x + 300, from.y + from.height / 2);
      await page.mouse.down();
      await page.mouse.move(from.x + 300, to.y + 4, { steps: 8 });
      await page.waitForTimeout(150);
      await page.screenshot({ path: join(out, `${shot}-dragging.png`) });
      await page.mouse.up();
      await page.waitForTimeout(900);
      const group = await page.evaluate(() => {
        const entries = [...document.querySelectorAll("[data-entry]")];
        const i = entries.findIndex((e) => e.getAttribute("data-entry") === "PVTI_hb_9");
        return entries
          .slice(0, i)
          .reverse()
          .find((e) => e.getAttribute("data-entry")?.startsWith("h:"))
          ?.getAttribute("data-entry");
      });
      if (group !== "h:inprogress")
        fail(shot, `list drag: row is under ${group}, expected h:inprogress`);
    },
  },
  {
    name: "x-roadmap-drag",
    url: projectUrl(HUSHBOX, { view: "4" }),
    async act(page, shot) {
      if ((page.viewportSize()?.width ?? 0) < 700) return; // phones get the List fallback (§3.1)
      const bar = page.getByRole("button", { name: /^Encrypt vault exports with age:/ });
      const box = await bar.boundingBox();
      if (!box) return fail(shot, "roadmap: bar not found");
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width / 2 + 48, box.y + box.height / 2, { steps: 6 });
      await page.mouse.up();
      await page.waitForTimeout(900);
      const label = await bar.getAttribute("aria-label");
      if (!/Nov 13 to Nov 24/.test(label ?? "")) fail(shot, `roadmap drag: ${label}`);
    },
  },
  { name: "ref-issues-list", url: "/octo/hushbox/issues" },
  { name: "ref-issue-detail", url: "/octo/hushbox/issues/41" },
]
  .filter((s) => !LIVE)
  .concat(LIVE ? LIVE_SHOTS : [])
  .map((s, i) => ({ ...s, file: `${String(i + 1).padStart(2, "0")}-${s.name}` }));

// ─── Runner ─────────────────────────────────────────────────────────────────

// Playwright's pinned browser may be missing; fall back to any cached Chromium or system Chrome.
async function launch() {
  const opts = { headless: true, args: ["--no-sandbox"] };
  if (process.env.CHROME_BIN)
    return chromium.launch({ ...opts, executablePath: process.env.CHROME_BIN });
  try {
    return await chromium.launch(opts);
  } catch (error) {
    const cache = join(homedir(), ".cache/ms-playwright");
    const dirs = (await readdir(cache).catch(() => [])).sort().reverse();
    const candidates = [
      ...dirs
        .filter((d) => d.startsWith("chromium_headless_shell-"))
        .map((d) => join(cache, d, "chrome-headless-shell-linux64/chrome-headless-shell")),
      ...dirs
        .filter((d) => /^chromium-\d/.test(d))
        .map((d) => join(cache, d, "chrome-linux64/chrome")),
      "/usr/bin/google-chrome-stable",
      "/usr/bin/chromium",
    ];
    for (const executablePath of candidates)
      if (existsSync(executablePath)) {
        console.warn(`Playwright browser missing; using ${executablePath}`);
        return chromium.launch({ ...opts, executablePath });
      }
    throw error;
  }
}
const LIVE_TOKEN = LIVE
  ? (await import("node:child_process")).execSync("gh auth token").toString().trim()
  : null;
const browser = await launch();
const produced = [];
const jobs = [];
for (const vp of viewports)
  for (const theme of themes)
    for (const s of SHOTS)
      if (!only || only.some((o) => s.name.includes(o))) jobs.push({ vp, theme, s });

async function runJob({ vp, theme, s }) {
  const shot = `${s.file}--${vp.width}-${theme}`;
  const context = await browser.newContext({
    viewport: vp,
    deviceScaleFactor: 1,
    colorScheme: theme,
    reducedMotion: "reduce",
    timezoneId: "UTC",
    locale: "en-US",
  });
  // Freeze "today" so relative dates and the roadmap are stable between rounds.
  await context.clock.setSystemTime(new Date(NOW));
  await context.addInitScript(
    ({ theme, token }) => {
      try {
        localStorage.setItem(
          "githut.auth",
          JSON.stringify({ state: { token: token ?? "fixture" }, version: 0 }),
        );
        localStorage.setItem(
          "githut.theme",
          JSON.stringify({ state: { palette: "main", preference: theme }, version: 0 }),
        );
      } catch {}
    },
    { theme, token: LIVE_TOKEN },
  );
  if (process.env.FULL_ERRORS)
    await context.addInitScript(() => {
      const orig = console.error;
      console.error = (...a) => orig(...a, new Error().stack?.split("\n").slice(2, 18).join(" | "));
    });
  if (s.storage)
    await context.addInitScript((entries) => {
      for (const [k, v] of Object.entries(entries)) localStorage.setItem(k, v);
    }, s.storage);
  const state = { shot, hold: null };
  if (s.loading)
    state.hold = (path, query = "") =>
      path === "/graphql" && (!s.holdOp || query.includes(s.holdOp));
  await installFixtures(context, state);
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  page.on("pageerror", (e) => {
    report.pageErrors.push({
      shot,
      message: e.message,
      stack: e.stack?.split("\n").slice(0, 4).join("\n"),
    });
    console.error(`  PAGE ERROR [${shot}] ${e.message}`);
  });
  page.on("console", (msg) => {
    if (msg.type() === "error")
      report.consoleErrors.push({ shot, text: msg.text().slice(0, 500), args: msg.args().length });
    if (process.env.FULL_ERRORS && msg.type() === "error")
      void Promise.all(msg.args().map((a) => a.jsonValue().catch(() => "?"))).then((v) =>
        console.log("CONSOLE", shot, JSON.stringify(v).slice(0, 900)),
      );
  });
  try {
    if (s.url) {
      await page.goto(base + s.url);
      if (s.loading) await page.waitForTimeout(1500);
      else await settle(page, shot);
    }
    if (s.act) await s.act(page, shot);
    await page.waitForTimeout(250);
    if (process.env.EVAL)
      console.log(`\nEVAL[${shot}]`, JSON.stringify(await page.evaluate(process.env.EVAL)));
  } catch (e) {
    warn(shot, `step failed, screenshotting anyway: ${e.message.split("\n")[0]}`);
  }
  const file = join(out, `${shot}.png`);
  try {
    await page.screenshot({ path: file, animations: "disabled", caret: "hide" });
    produced.push(file);
  } catch (e) {
    warn(shot, `screenshot failed: ${e.message.split("\n")[0]}`);
  }
  await context.close();
}

const t0 = Date.now();
console.log(`Shooting ${jobs.length} screens → ${out}`);
let next = 0;
await Promise.all(
  Array.from({ length: Math.min(concurrency, jobs.length) }, async () => {
    while (next < jobs.length) {
      const job = jobs[next++];
      await runJob(job);
      process.stdout.write(".");
    }
  }),
);
process.stdout.write("\n");
await browser.close();

report.unknownGraphql = [...unknownGql];
report.unhandledRest = [...unhandledRest];
report.produced = produced.sort();
report.durationSeconds = Math.round((Date.now() - t0) / 1000);
await writeFile(join(out, "errors.json"), JSON.stringify(report, null, 2));
console.log(
  `${produced.length} screenshots, ${report.warnings.length} warnings, ${report.consoleErrors.length} console errors, ${report.pageErrors.length} page errors (${report.durationSeconds}s)`,
);
console.log(`Report: ${join(out, "errors.json")}`);
if (report.unknownGraphql.length)
  console.log(`Unknown GraphQL queries: ${report.unknownGraphql.length} (see errors.json)`);
if (report.failures.length) {
  console.error(`\nFAIL: ${report.failures.length} interaction check(s) failed`);
  process.exitCode = 1;
}
if (report.pageErrors.length) {
  console.error(`\nFAIL: ${report.pageErrors.length} uncaught page error(s):`);
  for (const e of report.pageErrors.slice(0, 20)) console.error(`  [${e.shot}] ${e.message}`);
  process.exit(1);
}
