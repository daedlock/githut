import { describe, expect, test } from "bun:test";
import type { Step } from "../schemas";
import composite from "./fixtures/composite.json";
import equalSeconds from "./fixtures/equal-seconds.json";
import skippedStep from "./fixtures/skipped-step.json";
import { parseLog } from "./parseLog";
import { splitJobLog, splitLogByStep } from "./splitLogByStep";

// The fixtures are real jobs of a public repository, cut down to the lines at
// the edges of steps and groups. Their steps are what the API returned.
function split(fixture: { log: string[]; steps: unknown }) {
  const lines = parseLog(fixture.log.join("\n"));
  const steps = fixture.steps as Step[];
  const result = splitJobLog(lines, steps);
  const first = Object.fromEntries(
    steps.map((s) => {
      const range = result.ranges.get(s.number);
      return [`${s.number} ${s.name}`, range ? lines[range[0]]!.text.slice(0, 40) : null];
    }),
  );
  return { ...result, lines, steps, first };
}

/** Every line belongs to exactly one step. */
function coversAll(ranges: Map<number, [number, number]>, total: number) {
  let at = 0;
  for (const [from, to] of [...ranges.values()].sort((a, b) => a[0] - b[0])) {
    expect(from).toBe(at);
    at = to;
  }
  expect(at).toBe(total);
}

const step = (
  number: number,
  name: string,
  from: number,
  to: number,
  conclusion: Step["conclusion"] = "success",
): Step => ({
  number,
  name,
  status: "completed",
  conclusion,
  started_at: `2026-01-01T00:00:${String(from).padStart(2, "0")}Z`,
  completed_at: `2026-01-01T00:00:${String(to).padStart(2, "0")}Z`,
});
const at = (second: number, text: string) =>
  `2026-01-01T00:00:${String(second).padStart(2, "0")}.5000000Z ${text}`;
const run = (second: number, title: string) => [
  at(second, `##[group]Run ${title}`),
  at(second, "shell: /usr/bin/bash -e {0}"),
  at(second, "##[endgroup]"),
];

describe("splitting a job's log by step", () => {
  test("steps that start in the same second are told apart by their headers", () => {
    const { first, reliable, uncertain, ranges, lines } = split(equalSeconds);
    expect(reliable).toBe(true);
    expect(uncertain.size).toBe(0);
    expect(first).toEqual({
      "1 Set up job": "Current runner version: '2.339.1'",
      "2 Run actions/checkout@v4": "Run actions/checkout@v4",
      "3 Image": "Run hash=$(sha256sum packaging/ci/Docker",
      "4 Gate": "Run # Rootless Podman: the container run",
      "8 Post Run actions/checkout@v4": "Post job cleanup.",
      "9 Complete job": "Cleaning up orphan processes",
    });
    coversAll(ranges, lines.length);
  });

  test("a skipped step has no lines, and doesn't take its neighbour's", () => {
    const { first, reliable, ranges, lines } = split(skippedStep);
    expect(reliable).toBe(true);
    expect(first["4 The files of the release"]).toBeNull();
    expect(first["5 Update"]).toStartWith("Run set -- files");
    coversAll(ranges, lines.length);
  });

  test("a composite action's inner steps stay with it, and each post step gets its own part", () => {
    const { first, reliable, uncertain, ranges, lines } = split(composite);
    expect(reliable).toBe(true);
    expect(uncertain.size).toBe(0);
    expect(first["5 Run dtolnay/rust-toolchain@stable"]).toBe("Run dtolnay/rust-toolchain@stable");
    expect(first["6 Run Swatinem/rust-cache@v2"]).toBe("Run Swatinem/rust-cache@v2");
    expect(first["11 Upload to the draft release"]).toBeNull();
    expect(first["12 Symbols to PostHog"]).toStartWith("Run if [ -z");
    const posts = [26, 27, 28].map((n) => ranges.get(n)![0]);
    expect(new Set(posts).size).toBe(3);
    for (const i of posts) expect(lines[i]!.text).toBe("Post job cleanup.");
    coversAll(ranges, lines.length);
  });

  test("a group a script prints itself is not a step", () => {
    const lines = parseLog(
      [
        at(0, "Current runner version: '2.0'"),
        ...run(1, "make"),
        at(1, "##[group]Run tests"),
        at(1, "ok"),
        at(1, "##[endgroup]"),
        ...run(2, "echo done"),
      ].join("\n"),
    );
    const { ranges } = splitJobLog(lines, [
      step(1, "Set up job", 0, 1),
      step(2, "Build", 1, 2),
      step(3, "Finish", 2, 2),
    ]);
    expect(ranges.get(2)).toEqual([1, 7]);
    expect(ranges.get(3)).toEqual([7, 10]);
  });

  test("a log without headers is given whole, not divided by guesswork", () => {
    const lines = parseLog([at(1, "one"), at(2, "two"), at(3, "three")].join("\n"));
    const steps = [
      step(1, "A", 1, 2),
      step(2, "B", 2, 3),
      step(3, "C", 3, 3, "skipped"),
      step(4, "D", 3, 9),
    ];
    expect(splitJobLog(lines, steps).reliable).toBe(false);
    const map = splitLogByStep(lines, steps);
    expect(map.get(1)).toEqual(lines);
    expect(map.get(4)).toEqual(lines);
    expect(map.get(3)).toEqual([]);
  });

  test("a log with more headers than can be aligned falls back to the whole log quickly", () => {
    const lines = parseLog(
      Array.from({ length: 30_000 }, (_, i) => run(1 + (i % 50), `echo ${i}`))
        .flat()
        .join("\n"),
    );
    const started = performance.now();
    const result = splitJobLog(lines, [step(1, "Set up job", 0, 1), step(2, "Loop", 1, 59)]);
    expect(result.reliable).toBe(false);
    expect(result.ranges.size).toBe(0);
    expect(performance.now() - started).toBeLessThan(1_000);
  });

  test("nothing ran, or nothing was printed", () => {
    expect(splitJobLog([], [step(1, "A", 0, 1)]).reliable).toBe(false);
    expect(splitJobLog(parseLog("x"), []).reliable).toBe(false);
  });
});
