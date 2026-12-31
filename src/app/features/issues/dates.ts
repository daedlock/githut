/** "Mar 4", with the year when it isn't this one. */
export function formatShortDate(iso: string): string {
  const date = new Date(iso);
  return date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    // Milestones are due on a calendar day, stored as midnight UTC-ish.
    timeZone: "UTC",
    ...(date.getUTCFullYear() !== new Date().getFullYear() && { year: "numeric" }),
  });
}
