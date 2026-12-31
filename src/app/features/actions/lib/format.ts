export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(2)} GB`;
}

export const plural = (n: number, one: string, many = `${one}s`) =>
  `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

// GitHub stops counting filtered runs around here.
const COUNT_CAP = 1_000;

/** Unfiltered totals are exact. A filtered one on a round hundred at the cap is a minimum. */
export function formatRunCount(total: number, filtered: boolean): string {
  const capped = filtered && total >= COUNT_CAP && total % 100 === 0;
  return `${total.toLocaleString("en-US")}${capped ? "+" : ""}`;
}

export function firstLine(text: string): string {
  const end = text.indexOf("\n");
  return (end === -1 ? text : text.slice(0, end)).trim();
}

/** How long until a moment: "in 3 days". Past moments give null. */
export function formatUntil(iso: string, now = Date.now()): string | null {
  const minutes = Math.ceil((Date.parse(iso) - now) / 60_000);
  if (!(minutes > 0)) return null;
  if (minutes < 60) return `in ${plural(minutes, "minute")}`;
  if (minutes < 48 * 60) return `in ${plural(Math.round(minutes / 60), "hour")}`;
  return `in ${plural(Math.round(minutes / 1440), "day")}`;
}
