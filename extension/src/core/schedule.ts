// Gmail's Schedule send shows the send time as text: "Dec 9, 8:00 AM" on a
// preset row (no year), or "Dec 8, 2026" plus "1:24 PM" in the date picker.
// Returns the time as an ISO string, or null when the text doesn't parse
// (another display language, say); callers then fall back to now.
export function scheduledAt(text: string, now: number): string | null {
  const clean = text.replace(/[  ]/g, " ").trim();
  if (!clean) return null;
  const hasYear = /\b\d{4}\b/.test(clean);
  if (hasYear) {
    const t = Date.parse(clean);
    return Number.isNaN(t) ? null : new Date(t).toISOString();
  }
  // No year: put one in after "Mon D," and roll to next year if that is past.
  const year = new Date(now).getFullYear();
  for (const y of [year, year + 1]) {
    const t = Date.parse(clean.replace(/^([^,]+),/, `$1, ${y}`));
    if (Number.isNaN(t)) return null;
    if (t >= now - 60_000) return new Date(t).toISOString();
  }
  return null;
}
