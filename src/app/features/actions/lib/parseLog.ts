// ─── Log model ─────────────────────────────────────────────────────────────
//
// GitHub job logs are plain text with:
//   - ISO timestamp prefix:  `2026-04-22T10:00:00.1234567Z <rest>`
//   - Group markers:         `##[group]title`  `##[endgroup]`
//   - Workflow commands:     `##[error]msg`, or `::error file=x,line=y::msg`
//   - The runner's commands: `[command]/usr/bin/git version`
//   - ANSI escape codes inside the body.
//
// parseLog() reads the structure of every line at once. Colours and severity
// are worked out on first use: only the lines on screen need them, and a log
// can have a million.

export type LogToken = {
  content: string;
  /** A CSS colour that follows the theme. */
  fg?: string;
  bg?: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  dim?: boolean;
};

export type LogLineKind = "normal" | "group-start" | "group-end" | "command";
export type LogCommandLevel = "error" | "warning" | "notice" | "debug";
export type LogSeverity = "error" | "warning";

export type LogLine = {
  kind: LogLineKind;
  timestamp?: string;
  /** The line without its timestamp, marker and escape codes. */
  readonly text: string;
  readonly tokens: LogToken[];
  groupTitle?: string;
  level?: LogCommandLevel;
  /** The runner echoing a command it ran. */
  echo?: boolean;
  /**
   * Heuristic classification for *normal* lines that carry error/warning
   * text (e.g. `Error: ...`, `Process completed with exit code 1`, stack
   * traces). The log view tints matching rows so the failing signal is
   * visible at a glance. Undefined for non-relevant lines.
   */
  readonly severity?: LogSeverity;
};

const GROUP_START = /^##\[group\](.*)$/;
const GROUP_END = /^##\[endgroup\]\s*$/;
// `##[error]` / `##[warning]` etc — runner-emitted annotations (same
// severity signal as the `::error::` form, different bracket syntax).
const ANNOTATION = /^##\[(error|warning|notice|debug)\](.*)$/;
const COMMAND = /^::(error|warning|notice|debug)(?:\s[^:]*)?::(.*)$/;
const ECHO = /^(?:##)?\[command\](.*)$/;
const TIMESTAMP = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z)\s?/;

// Plain-text lines flagged as errors even without a workflow-command prefix.
// Covers the common CI-failure shapes across ecosystems.
const ERROR_PATTERNS: RegExp[] = [
  /Process completed with exit code [1-9]\d*/,
  /\bexit status [1-9]\d*\b/,
  /^(?:\[.*?\]\s*)?(?:FATAL|fatal): /,
  /^(?:\[.*?\]\s*)?(?:ERROR|error)(?:\[\w+\])?: /,
  /^(?:\[.*?\]\s*)?Error: /,
  /^FAIL(?:ED)?\b/,
  /npm ERR!/,
  /\bSyntaxError\b/,
  /\bTypeError\b/,
  /\bRuntimeError\b/,
  /\bTraceback \(most recent call last\):/,
];
const WARNING_PATTERNS: RegExp[] = [
  /^(?:WARN|warn|warning|WARNING): /,
  /npm WARN/,
  /\bDeprecationWarning\b/,
];

function classifySeverity(line: string): LogSeverity | undefined {
  for (const p of ERROR_PATTERNS) if (p.test(line)) return "error";
  for (const p of WARNING_PATTERNS) if (p.test(line)) return "warning";
  return undefined;
}

class ParsedLine implements LogLine {
  declare groupTitle?: string;
  declare level?: LogCommandLevel;
  declare echo?: boolean;
  #tokens: LogToken[] | undefined;
  #text: string | undefined;
  #severity: LogSeverity | null | undefined;

  constructor(
    readonly kind: LogLineKind,
    readonly timestamp: string | undefined,
    readonly body: string,
  ) {}

  get text(): string {
    this.#text ??= stripEscapes(this.body);
    return this.#text;
  }
  get tokens(): LogToken[] {
    this.#tokens ??= ansiTokens(this.body);
    return this.#tokens;
  }
  get severity(): LogSeverity | undefined {
    if (this.kind !== "normal") return undefined;
    if (this.#severity === undefined) this.#severity = classifySeverity(this.text) ?? null;
    return this.#severity ?? undefined;
  }
}

export function parseLog(raw: string): LogLine[] {
  if (!raw) return [];
  // GitHub starts the file with a byte order mark, which would hide the first
  // line's timestamp.
  const rawLines = raw.replace(/^﻿/, "").split(/\r?\n/);
  // Drop a single trailing empty line caused by the final \n — keep internal blanks.
  if (rawLines[rawLines.length - 1] === "") rawLines.pop();
  return rawLines.map(parseLine);
}

function parseLine(raw: string): LogLine {
  const ts = TIMESTAMP.exec(raw);
  const timestamp = ts?.[1];
  let body = ts ? raw.slice(ts[0].length) : raw;
  // A progress bar redraws its line: what was left on screen is the last part.
  const redraw = body.lastIndexOf("\r");
  if (redraw >= 0) body = body.slice(redraw + 1) || body.replaceAll("\r", "");

  // Every marker starts with one of these, so most lines skip the patterns.
  const first = body.charCodeAt(0);
  if (first === 35 /* # */ || first === 58 /* : */ || first === 91 /* [ */) {
    const group = GROUP_START.exec(body);
    if (group) {
      const line = new ParsedLine("group-start", timestamp, (group[1] ?? "").trim());
      line.groupTitle = line.text;
      return line;
    }
    if (GROUP_END.test(body)) return new ParsedLine("group-end", timestamp, "");
    const command = ANNOTATION.exec(body) ?? COMMAND.exec(body);
    if (command) {
      const line = new ParsedLine("command", timestamp, command[2] ?? "");
      line.level = command[1] as LogCommandLevel;
      return line;
    }
    const echo = ECHO.exec(body);
    if (echo) {
      const line = new ParsedLine("normal", timestamp, echo[1] ?? "");
      line.echo = true;
      return line;
    }
  }
  return new ParsedLine("normal", timestamp, body);
}

// ─── ANSI ──────────────────────────────────────────────────────────────────

const ESC = "\u001b";
// CSI sequences, and OSC ones such as terminal hyperlinks.
const ESCAPES =
  // biome-ignore lint/suspicious/noControlCharactersInRegex: these are the escape codes.
  /\u001b\[([0-9;:?]*)([A-Za-z])|\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)|\u001b./g;

export function stripEscapes(line: string): string {
  return line.includes(ESC) ? line.replace(ESCAPES, "") : line;
}

// The 16 named colours take the theme's lightness, so they stay readable on
// light and dark surfaces alike. Black and white become the text colours.
const hue = (h: number) => `oklch(var(--sem-l) var(--sem-c) ${h})`;
const NAMED = [
  "var(--color-fg-muted)",
  "var(--color-danger)",
  "var(--color-success)",
  "var(--color-warning)",
  hue(255),
  hue(320),
  hue(205),
  "var(--color-fg)",
];

/** An exact colour, pulled towards the text colour enough to be read. */
const exact = (r: number, g: number, b: number) =>
  `color-mix(in oklab, rgb(${r} ${g} ${b}) 70%, var(--color-fg))`;

function indexed(n: number): string | undefined {
  if (n < 16) return NAMED[n % 8];
  if (n < 232) {
    const level = (v: number) => (v === 0 ? 0 : 55 + v * 40);
    const i = n - 16;
    return exact(level(Math.floor(i / 36)), level(Math.floor(i / 6) % 6), level(i % 6));
  }
  if (n > 255) return undefined;
  const grey = 8 + (n - 232) * 10;
  return exact(grey, grey, grey);
}

type Style = Omit<LogToken, "content">;

function applyCodes(style: Style, params: string): Style {
  const codes = params.split(/[;:]/).map(Number);
  let next: Style = { ...style };
  for (let i = 0; i < codes.length; i++) {
    const code = codes[i]!;
    if (code === 0) next = {};
    else if (code === 1) next.bold = true;
    else if (code === 2) next.dim = true;
    else if (code === 3) next.italic = true;
    else if (code === 4) next.underline = true;
    else if (code === 22) next = { ...next, bold: undefined, dim: undefined };
    else if (code === 23) next.italic = undefined;
    else if (code === 24) next.underline = undefined;
    else if (code >= 30 && code <= 37) next.fg = NAMED[code - 30];
    else if (code >= 90 && code <= 97) next.fg = NAMED[code - 90];
    else if (code === 39) next.fg = undefined;
    else if (code >= 40 && code <= 47) next.bg = NAMED[code - 40];
    else if (code >= 100 && code <= 107) next.bg = NAMED[code - 100];
    else if (code === 49) next.bg = undefined;
    else if (code === 38 || code === 48) {
      const color =
        codes[i + 1] === 5
          ? indexed(codes[i + 2] ?? 256)
          : exact(codes[i + 2] ?? 0, codes[i + 3] ?? 0, codes[i + 4] ?? 0);
      i += codes[i + 1] === 5 ? 2 : 4;
      if (code === 38) next.fg = color;
      else next.bg = color;
    }
  }
  return next;
}

function ansiTokens(line: string): LogToken[] {
  if (!line) return [];
  if (!line.includes(ESC)) return [{ content: line }];
  const out: LogToken[] = [];
  let style: Style = {};
  let last = 0;
  const push = (end: number) => {
    if (end > last) out.push({ content: line.slice(last, end), ...style });
  };
  for (const match of line.matchAll(ESCAPES)) {
    push(match.index);
    last = match.index + match[0].length;
    if (match[2] === "m") style = applyCodes(style, match[1] || "0");
  }
  push(line.length);
  return out;
}
