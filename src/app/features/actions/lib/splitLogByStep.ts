import type { Step } from "../schemas";
import type { LogLine } from "./parseLog";

// ─── splitLogByStep ────────────────────────────────────────────────────────
//
// GitHub returns one plain-text log per job and no per-step files (the run's
// zip has only whole-job files too). The API's step times are whole seconds
// while log lines carry fractions, so a time window alone gives every step's
// last partial second to the next step.
//
// The runner does print something at each step's start: a `Run …` group, or
// "Post job cleanup.". Those lines are the boundaries. Steps are aligned with
// them in order, and times and names decide which header is which, because a
// composite action prints a header for each of its inner steps as well.
//
// What cannot be aligned is reported instead of guessed: see `StepLogs`.

export type StepLogMap = Map<number /* step.number */, LogLine[]>;

export type StepLogs = {
  /** Line ranges in the whole log, [from, to). A step without output has none. */
  ranges: Map<number, [from: number, to: number]>;
  /** Steps whose first or last lines may belong to a neighbour. */
  uncertain: Set<number>;
  /** False when the log could not be divided: show it whole. */
  reliable: boolean;
};

type HeaderKind = "run" | "uses" | "post" | "complete" | "service" | "stop";
type Header = { index: number; second: number; kind: HeaderKind; title: string };
type Entry = { step: Step; start: number; end: number; kind: "main" | "unmarked" | HeaderKind };

// `Run owner/action@ref`, `Run ./local/action`, `Run docker://image`.
const USES_TITLE = /^Run (?:\.{1,2}\/|docker:\/\/|[\w.-]+\/[\w./-]+@)/;
// A script longer than this is not looked through to its end.
const HEADER_SCAN = 5_000;
const MATCH = 100;
// Far more headers than any real job prints: something is echoing them.
const MAX_HEADERS = 2_000;

function headerAt(lines: LogLine[], index: number): Pick<Header, "kind" | "title"> | null {
  const line = lines[index]!;
  if (line.kind === "group-start") {
    const title = line.groupTitle ?? "";
    if (USES_TITLE.test(title)) return { kind: "uses", title };
    if (title === "Checking docker version") return { kind: "service", title };
    if (!title.startsWith("Run ")) return null;
    // A script can print `::group::Run tests` itself. Only the runner's own
    // header names the shell.
    const limit = Math.min(lines.length, index + HEADER_SCAN);
    for (let i = index + 1; i < limit; i++) {
      const inner = lines[i]!;
      if (inner.kind === "group-end" || inner.kind === "group-start") return null;
      if (inner.text.startsWith("shell: ")) return { kind: "run", title };
    }
    return null;
  }
  if (line.kind !== "normal") return null;
  if (line.text === "Post job cleanup.") return { kind: "post", title: "" };
  if (line.text === "Cleaning up orphan processes" || line.text === "Evaluate and set job outputs")
    return { kind: "complete", title: "" };
  if (/^(Print service container logs|Stop and remove container):/.test(line.text))
    return { kind: "stop", title: "" };
  return null;
}

function kindOf(step: Step): Entry["kind"] {
  if (step.name === "Complete job") return "complete";
  if (step.name === "Initialize containers") return "service";
  if (step.name === "Stop containers") return "stop";
  if (step.name.startsWith("Post ")) return "post";
  // The runner's own preparation of an action, with no header of its own.
  if (/^(Pre |(Build|Pull) \S+[@:/])/.test(step.name)) return "unmarked";
  return "main";
}

/** How well a header fits a step; null when it cannot be that step's. */
function fit(entry: Entry, header: Header): number | null {
  const isMain = header.kind === "run" || header.kind === "uses";
  // "Post a comment" is a fine name for an ordinary step.
  const possible =
    entry.kind === "main"
      ? isMain
      : entry.kind === "post"
        ? isMain || header.kind === "post"
        : header.kind === entry.kind;
  // Step times are cut to the second, and the two clocks can differ by one.
  if (!possible || header.second < entry.start - 1 || header.second > entry.end + 1) return null;
  let score = MATCH - Math.min(40, Math.abs(header.second - entry.start) * 10);
  if (entry.kind === "post" && isMain) score -= 30;
  if (isMain && header.title === entry.step.name) score += 40;
  // An unnamed step is called by its header, so another title is not it.
  else if (isMain && USES_TITLE.test(entry.step.name)) score -= 60;
  return score;
}

/**
 * What it costs to pass over the headers between two chosen ones. Only an
 * action can print further headers: composites run steps of their own, and
 * clean up after them in the post phase, not before.
 */
function skipCost(headers: Header[], from: number, to: number): number {
  const previous = headers[from];
  if (previous && previous.kind !== "run" && previous.kind !== "uses") return 0;
  let cost = 0;
  for (let i = from + 1; i < to; i++)
    if (previous?.kind !== "uses" || headers[i]!.kind === "post") cost += 25;
  return cost;
}

type Node = { score: number; header: number; taken: boolean; back: Node | null };

/** The header of each entry, in order, or null where none fits. */
function align(entries: Entry[], headers: Header[]): (number | null)[] {
  let nodes: Node[] = [{ score: 0, header: -1, taken: false, back: null }];
  for (const entry of entries) {
    // One best node per last-used header is enough to continue from.
    const next = new Map<number, Node>();
    const offer = (node: Node) => {
      const held = next.get(node.header);
      if (!held || node.score > held.score) next.set(node.header, node);
    };
    for (const back of nodes) {
      offer({ score: back.score, header: back.header, taken: false, back });
      for (let h = back.header + 1; h < headers.length; h++) {
        const header = headers[h]!;
        if (header.second > entry.end + 1) break;
        const score = fit(entry, header);
        if (score === null) continue;
        // On a tie the later header wins: the earlier ones are then the inner
        // steps of the action before.
        const total = back.score + score - skipCost(headers, back.header, h) + h * 1e-4;
        offer({ score: total, header: h, taken: true, back });
      }
    }
    nodes = [...next.values()];
  }
  let node: Node = nodes.reduce((a, b) => (b.score > a.score ? b : a));
  const picks: (number | null)[] = [];
  while (node.back) {
    picks.push(node.taken ? node.header : null);
    node = node.back;
  }
  return picks.reverse();
}

const seconds = (iso: string | null | undefined) => Math.floor(Date.parse(iso ?? "") / 1000);

export function splitJobLog(lines: LogLine[], steps: Step[]): StepLogs {
  const result: StepLogs = { ranges: new Map(), uncertain: new Set(), reliable: false };
  // A skipped step has times too, but never printed anything.
  const ran = steps
    .filter((s) => s.conclusion !== "skipped" && Number.isFinite(seconds(s.started_at)))
    .sort((a, b) => a.number - b.number);
  if (!ran.length || !lines.length) return result;

  const headers: Header[] = [];
  let lastSecond = Number.NaN;
  for (let i = 0; i < lines.length; i++) {
    const header = headerAt(lines, i);
    if (!header) continue;
    // Clean-up prints several of these in a row; the first one opens the step.
    if (
      (header.kind === "complete" || header.kind === "stop") &&
      headers.at(-1)?.kind === header.kind
    )
      continue;
    const second = seconds(lines[i]!.timestamp);
    if (Number.isFinite(second)) lastSecond = second;
    if (!Number.isFinite(lastSecond)) continue;
    headers.push({ index: i, second: lastSecond, ...header });
    if (headers.length > MAX_HEADERS) return result;
  }

  const [setup, ...rest] = ran[0]!.name === "Set up job" ? ran : [null, ...ran];
  const entries = rest
    .filter((s): s is Step => !!s)
    .map((step): Entry => {
      const start = seconds(step.started_at);
      const end = seconds(step.completed_at);
      return {
        step,
        start,
        end: Number.isFinite(end) ? end : Number.MAX_SAFE_INTEGER,
        kind: kindOf(step),
      };
    });
  const picks = align(entries, headers);

  // Turn the headers into line ranges. A step whose header is missing starts
  // at its first timed line, and that is worth a warning.
  const starts: { number: number; from: number }[] = [];
  if (setup) starts.push({ number: setup.number, from: 0 });
  let missing = 0;
  entries.forEach((entry, i) => {
    const pick = picks[i];
    const number = entry.step.number;
    const previous = starts.at(-1);
    if (pick != null) {
      starts.push({ number, from: headers[pick]!.index });
      const low = picks.slice(0, i).findLast((p) => p != null) ?? -1;
      const high = picks.slice(i + 1).find((p) => p != null) ?? headers.length;
      const cost = (h: number) =>
        (fit(entry, headers[h]!) ?? Number.NEGATIVE_INFINITY) -
        skipCost(headers, low, h) -
        skipCost(headers, h, high);
      for (let h = low + 1; h < high; h++) {
        if (h === pick || cost(h) < cost(pick)) continue;
        result.uncertain.add(number);
        if (previous) result.uncertain.add(previous.number);
      }
      return;
    }
    // Too short to have printed anything: an empty post step, usually.
    if (entry.end - entry.start < 1 && entry.step.conclusion !== "failure") return;
    if (entry.kind === "main") missing++;
    const nextPick = picks.slice(i + 1).find((p) => p != null);
    const limit = nextPick != null ? headers[nextPick]!.index : lines.length;
    for (let line = (previous?.from ?? -1) + 1; line < limit; line++) {
      const second = seconds(lines[line]!.timestamp);
      if (!(second >= entry.start)) continue;
      starts.push({ number, from: line });
      break;
    }
    result.uncertain.add(number);
    if (previous) result.uncertain.add(previous.number);
  });
  starts.forEach(({ number, from }, i) => {
    const to = starts[i + 1]?.from ?? lines.length;
    if (to > from) result.ranges.set(number, [from, to]);
  });

  const mains = entries.filter((e) => e.kind === "main").length;
  result.reliable =
    mains === 0
      ? headers.length > 0
      : missing === 0 || (missing < mains && missing <= mains / 4 + 1);
  return result;
}

/** Each step's lines. A log that cannot be divided is given whole to every step that ran. */
export function splitLogByStep(lines: LogLine[], steps: Step[]): StepLogMap {
  const { ranges, reliable } = splitJobLog(lines, steps);
  const out: StepLogMap = new Map();
  for (const step of steps) {
    if (!step.started_at) continue;
    const range = ranges.get(step.number);
    if (reliable) out.set(step.number, range ? lines.slice(...range) : []);
    else out.set(step.number, step.conclusion === "skipped" ? [] : lines);
  }
  return out;
}
