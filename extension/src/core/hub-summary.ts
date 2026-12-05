// Summaries pushed to Adarsh's private Inspiration hub (cold email page). Pure: no Chrome or DOM.
// These go only to the hub, never to the Tracker Worker, which still stores no names or addresses.
import type { EmailRow } from "./rows";

export interface HubSummary {
  tracker_id: string;
  recipient: string;
  company?: string;
  subject: string;
  thread_id?: string;
  sent_at: string;
  first_open_at: string | null;
  last_activity_at: string | null;
  opens: number;
  replied: boolean;
  bounced: boolean;
  /** "general" is outreach not tied to a job, so the hub can show it apart from roles. */
  kind: "job" | "general";
  /** Null when not archived, so unarchiving clears it on the hub's upsert. */
  archived_at: string | null;
}

const DAY = 24 * 60 * 60 * 1000;

/** One summary per real email sent in the last `days` days (seed tests and recipient-less rows left out). */
export function hubSummaries(rows: EmailRow[], now: number, days = 90): HubSummary[] {
  return rows.flatMap((r) => {
    const e = r.email;
    const to = e.to[0];
    if (e.seedTest || !to || now - Date.parse(e.sentAt) > days * DAY) return [];
    return [{
      tracker_id: e.id,
      recipient: to.toLowerCase(),
      ...(e.company ? { company: e.company } : {}),
      subject: e.subject,
      ...(e.threadId ? { thread_id: e.threadId } : {}),
      sent_at: e.sentAt,
      first_open_at: r.firstOpenAt,
      last_activity_at: r.lastActivityAt,
      opens: r.openCount,
      replied: !!e.repliedAt,
      bounced: !!e.bouncedAt,
      kind: e.kind ?? "job",
      archived_at: e.archivedAt ?? null,
    }];
  });
}

/** Batches of at most `size` (the hub accepts 200 per request). */
export function chunks<T>(items: T[], size = 200): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** The hub's origin from what was typed ("hub.vercel.app/", "https://hub.vercel.app/x" → "https://hub.vercel.app"). */
export function hubOrigin(input: string): string | null {
  const s = input.trim();
  if (!s) return null;
  try {
    const u = new URL(/^https?:\/\//.test(s) ? s : `https://${s}`);
    return u.protocol === "https:" || u.hostname === "localhost" ? u.origin : null;
  } catch {
    return null;
  }
}
