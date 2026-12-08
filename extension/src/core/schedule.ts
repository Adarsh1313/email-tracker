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

/**
 * Ids of the records a cancelled Schedule send should drop: matched by pixel
 * token, or by subject when only the list row was seen. Only records whose
 * send time is still ahead count, so a cancel can never remove a sent email.
 */
export function cancelledIds(
  emails: { id: string; token: string | null; subject: string; sentAt: string }[],
  tokens: string[],
  subjects: string[],
  now: number,
): string[] {
  const tokenSet = new Set(tokens);
  const subjectSet = new Set(subjects.map((s) => s.trim()));
  return emails
    .filter((e) => Date.parse(e.sentAt) > now)
    .filter((e) => (e.token !== null && tokenSet.has(e.token)) || subjectSet.has(e.subject.trim()))
    .map((e) => e.id);
}
