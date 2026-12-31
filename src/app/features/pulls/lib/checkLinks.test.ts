import { expect, test } from "bun:test";
import { actionsRunFromUrl, checkDuration } from "@/app/features/pulls/lib/checkLinks";

test("finds the run and job of a check in this repository only", () => {
  const url = "https://github.com/Acme/web/actions/runs/12/job/34";
  expect(actionsRunFromUrl(url, "acme", "web")).toEqual({ runId: 12, jobId: 34 });
  expect(actionsRunFromUrl("https://github.com/acme/web/actions/runs/12", "acme", "web")).toEqual({
    runId: 12,
  });
  expect(actionsRunFromUrl(url, "acme", "api")).toBeNull();
  expect(actionsRunFromUrl("https://ci.example.com/actions/runs/12", "acme", "web")).toBeNull();
  expect(actionsRunFromUrl(null, "acme", "web")).toBeNull();
});

test("durations", () => {
  const at = (s: number) => new Date(s * 1000).toISOString();
  expect(checkDuration(at(0), at(42))).toBe("42s");
  expect(checkDuration(at(0), at(185))).toBe("3m 5s");
  expect(checkDuration(at(0), at(3600))).toBe("1h");
  expect(checkDuration(at(0), at(4320))).toBe("1h 12m");
  expect(checkDuration(at(10), null)).toBeNull();
  // A skipped job can report an end before its start.
  expect(checkDuration(at(10), at(9))).toBeNull();
});
