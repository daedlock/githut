import { parseDocument } from "yaml";
import type { Job } from "../schemas";
import { isFailure, toUiStatus } from "./statusMap";

export type WorkflowJob = {
  id: string;
  name: string;
  needs: string[];
  matrix: boolean;
  reusable: boolean;
};
export type WorkflowDefinition = { jobs: WorkflowJob[]; error?: string };
export type FlowNode = WorkflowJob & {
  /** The jobs to draw, failed ones first. */
  jobs: Job[];
  /** Every job of the group, drawn or not. */
  total: number;
  done: number;
  x: number;
  y: number;
  height: number;
};
export type WorkflowGraph = {
  nodes: FlowNode[];
  edges: { from: string; to: string }[];
  unmatched: Job[];
  width: number;
  height: number;
  warning?: string;
};
export const NODE_WIDTH = 272;
export const ROW_HEIGHT = 44;
export const GROUP_HEADER = 36;
/** A larger group is cut to this many jobs until it is opened. */
export const GROUP_LIMIT = 8;
const COLUMN_GAP = 64;
const NODE_GAP = 20;
const PADDING = 20;

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

export function parseWorkflow(source: string): WorkflowDefinition {
  try {
    // Workflows are untrusted input: bound alias expansion and never evaluate expressions.
    const doc = parseDocument(source);
    if (doc.errors.length) throw new Error("Invalid YAML");
    const data: unknown = doc.toJS({ maxAliasCount: 100 });
    if (!record(data) || !record(data.jobs)) throw new Error("Missing jobs");
    const jobs: WorkflowJob[] = [];
    for (const [id, value] of Object.entries(data.jobs)) {
      if (!record(value)) continue;
      const needs =
        typeof value.needs === "string"
          ? [value.needs]
          : Array.isArray(value.needs)
            ? value.needs.filter((v): v is string => typeof v === "string")
            : [];
      jobs.push({
        id,
        name: typeof value.name === "string" ? value.name : id,
        needs: [...new Set(needs)],
        matrix: record(value.strategy) && !!value.strategy.matrix,
        reusable: typeof value.uses === "string",
      });
    }
    return { jobs };
  } catch {
    return {
      jobs: [],
      error:
        "The workflow definition could not be read. Jobs are shown without dependency connections.",
    };
  }
}

function matchScore(def: WorkflowJob, job: Job): number {
  if (job.name === def.name || job.name === def.id) return 3;
  const expression = /\$\{\{[\s\S]*?\}\}/g;
  const parts = def.name.split(expression);
  // An entirely dynamic name cannot identify a job reliably.
  if (parts.length > 1 && parts.some((s) => s.trim())) {
    const pattern = parts.map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join(".+?");
    if (new RegExp(`^${pattern}${def.reusable ? " / .+" : ""}$`).test(job.name))
      // "build (macos-${{ … }})" says more about a job than "build (${{ … }})".
      return 1 + Math.min(parts.join("").length, 999) / 1000;
  }
  for (const name of [def.name, def.id]) {
    if (def.reusable && job.name.startsWith(`${name} / `)) return 2;
    if (
      def.matrix &&
      job.name.startsWith(`${name} (`) &&
      (job.name.endsWith(")") || (def.reusable && job.name.includes(") / ")))
    )
      return 2;
  }
  return 0;
}

/**
 * The needs that no other need already implies. A final job that lists every
 * job before it would otherwise draw a line across the whole graph for each.
 */
function directNeeds(node: WorkflowJob, byId: Map<string, WorkflowJob>): string[] {
  const implied = new Set<string>();
  const queue = node.needs.flatMap((id) => byId.get(id)?.needs ?? []);
  for (let id = queue.pop(); id !== undefined; id = queue.pop()) {
    if (implied.has(id)) continue;
    implied.add(id);
    queue.push(...(byId.get(id)?.needs ?? []));
  }
  return node.needs.filter((id) => !implied.has(id));
}

/** A job's name inside its group: "Release / Build" is "Build" under "Release". */
export function shortJobName(name: string, node: WorkflowJob): string {
  for (const prefix of [node.name, node.id]) {
    if (name.startsWith(`${prefix} / `)) return name.slice(prefix.length + 3);
    if (name.startsWith(`${prefix} (`)) {
      const rest = name.slice(prefix.length + 2);
      return rest.endsWith(")") && rest.indexOf(")") === rest.length - 1
        ? rest.slice(0, -1)
        : `(${rest}`;
    }
  }
  return name;
}

/** A name with its expressions left out: "build (${{ matrix.arch }})" is "build (…)". */
export const nodeTitle = (name: string) => name.replace(/\$\{\{[\s\S]*?\}\}/g, "…");

const failed = (job: Job) => isFailure(toUiStatus(job.status, job.conclusion));

export function buildWorkflowGraph(
  definition: WorkflowDefinition,
  jobs: Job[],
  openGroups: ReadonlySet<string> = new Set(),
): WorkflowGraph {
  const unmatched: Job[] = [];
  const nodes: FlowNode[] = definition.jobs.map((job) => ({
    ...job,
    jobs: [],
    total: 0,
    done: 0,
    x: 0,
    y: 0,
    height: 0,
  }));
  for (const job of jobs) {
    const scores = nodes.map((node) => matchScore(node, job));
    const best = Math.max(0, ...scores);
    const matches = nodes.filter((_, i) => best > 0 && scores[i] === best);
    // REST job objects do not expose the YAML job ID. Ambiguous display names
    // stay unconnected instead of implying a dependency we cannot establish.
    if (matches.length === 1) matches[0]!.jobs.push(job);
    else unmatched.push(job);
  }
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const levels = new Map<string, number>();
  const visiting = new Set<string>();
  let invalid = false;
  const level = (id: string): number => {
    const cached = levels.get(id);
    if (cached !== undefined) return cached;
    if (visiting.has(id)) {
      invalid = true;
      return 0;
    }
    visiting.add(id);
    const node = byId.get(id);
    let depth = 0;
    for (const dependency of node?.needs ?? []) {
      if (!byId.has(dependency)) {
        invalid = true;
        continue;
      }
      depth = Math.max(depth, level(dependency) + 1);
    }
    visiting.delete(id);
    levels.set(id, depth);
    return depth;
  };
  for (const node of nodes) level(node.id);
  const columns = new Map<number, FlowNode[]>();
  for (const node of nodes) {
    const column = invalid ? 0 : (levels.get(node.id) ?? 0);
    const grouped = node.matrix || node.reusable || node.jobs.length > 1;
    node.total = node.jobs.length;
    node.done = node.jobs.filter((job) => job.status === "completed").length;
    node.jobs.sort((a, b) => Number(failed(b)) - Number(failed(a)));
    let rows = Math.max(1, node.total);
    if (node.total > GROUP_LIMIT + 1) {
      // One more row to open or close the group.
      if (!openGroups.has(node.id)) node.jobs = node.jobs.slice(0, GROUP_LIMIT);
      rows = node.jobs.length + 1;
    }
    node.height = (grouped ? GROUP_HEADER : 0) + rows * ROW_HEIGHT;
    node.x = PADDING + column * (NODE_WIDTH + COLUMN_GAP);
    columns.set(column, [...(columns.get(column) ?? []), node]);
  }
  // Follow the order of the column before, so fewer connections cross.
  const order = new Map(nodes.map((node, i) => [node.id, i]));
  const place = (node: FlowNode) =>
    node.needs.length
      ? node.needs.reduce((sum, id) => sum + (order.get(id) ?? 0), 0) / node.needs.length
      : (order.get(node.id) ?? 0);
  for (const index of [...columns.keys()].sort((a, b) => a - b)) {
    const column = columns.get(index)!;
    if (index > 0) column.sort((a, b) => place(a) - place(b));
    column.forEach((node, i) => {
      order.set(node.id, i);
    });
  }
  const height = Math.max(
    120,
    ...[...columns.values()].map(
      (column) =>
        column.reduce((sum, node) => sum + node.height + NODE_GAP, 0) - NODE_GAP + PADDING * 2,
    ),
  );
  for (const column of columns.values()) {
    const total = column.reduce((sum, node) => sum + node.height + NODE_GAP, -NODE_GAP);
    let y = (height - total) / 2;
    for (const node of column) {
      node.y = y;
      y += node.height + NODE_GAP;
    }
  }
  return {
    nodes,
    unmatched,
    height,
    width:
      PADDING * 2 +
      Math.max(1, columns.size) * NODE_WIDTH +
      Math.max(0, columns.size - 1) * COLUMN_GAP,
    edges: invalid
      ? []
      : nodes.flatMap((node) => directNeeds(node, byId).map((from) => ({ from, to: node.id }))),
    warning:
      definition.error ??
      (invalid ? "Some dependencies could not be resolved. Connections are hidden." : undefined),
  };
}
