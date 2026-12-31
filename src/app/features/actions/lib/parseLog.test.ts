import { describe, expect, test } from "bun:test";
import { parseLog } from "./parseLog";

const one = (raw: string) => parseLog(raw)[0]!;

describe("reading a log", () => {
  test("the byte order mark doesn't hide the first timestamp", () => {
    const line = one("\uFEFF2026-01-01T00:00:00.1234567Z hello");
    expect(line.timestamp).toBe("2026-01-01T00:00:00.1234567Z");
    expect(line.text).toBe("hello");
  });

  test("groups, commands and echoes", () => {
    const lines = parseLog(
      [
        "##[group]Run make",
        "##[endgroup]",
        "##[error]boom",
        "::warning file=a.ts,line=3::careful",
        "[command]/usr/bin/git version",
      ].join("\r\n"),
    );
    expect(lines.map((l) => l.kind)).toEqual([
      "group-start",
      "group-end",
      "command",
      "command",
      "normal",
    ]);
    expect(lines[0]!.groupTitle).toBe("Run make");
    expect(lines[2]).toMatchObject({ level: "error", text: "boom" });
    expect(lines[3]).toMatchObject({ level: "warning", text: "careful" });
    expect(lines[4]).toMatchObject({ echo: true, text: "/usr/bin/git version" });
  });

  test("escape codes give colours and never show up as text", () => {
    const line = one("\u001b[1;31mFAIL\u001b[0m \u001b[38;2;1;2;3mx\u001b[0m\u001b[2K");
    expect(line.text).toBe("FAIL x");
    expect(line.tokens.map((t) => t.content).join("")).toBe("FAIL x");
    expect(line.tokens[0]).toMatchObject({ content: "FAIL", bold: true });
    expect(line.tokens[0]!.fg).toBeDefined();
    expect(line.severity).toBe("error");
  });

  test("a redrawn progress line keeps what was left on screen", () => {
    expect(one("10%\r50%\r100%").text).toBe("100%");
  });

  test("a trailing newline is not a line, blank lines are", () => {
    expect(parseLog("a\n\nb\n").map((l) => l.text)).toEqual(["a", "", "b"]);
    expect(parseLog("")).toEqual([]);
  });
});
