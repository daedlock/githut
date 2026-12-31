import { useState } from "react";

type LogPrefs = { wrap: boolean; timestamps: boolean };

const KEY = "githut.actions-log";
const DEFAULTS: LogPrefs = { wrap: true, timestamps: false };

function read(): LogPrefs {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    return { ...DEFAULTS, ...(saved as Partial<LogPrefs>) };
  } catch {
    return DEFAULTS;
  }
}

/** How this browser likes its logs. */
export function useLogPrefs() {
  const [prefs, setPrefs] = useState(read);
  const update = (change: Partial<LogPrefs>) => {
    const next = { ...prefs, ...change };
    setPrefs(next);
    try {
      localStorage.setItem(KEY, JSON.stringify(next));
    } catch {
      // Storage is full or blocked: it holds for this page.
    }
  };
  return [prefs, update] as const;
}
