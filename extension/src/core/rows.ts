import { classifyOpen, DEFAULT_RULES, type ClassifyRules } from "./classify";
import { deriveStatus } from "./status";
import type { ClassifiedOpen, OpenEvent, SelfView, Status, TrackedEmail } from "./types";

export interface EmailRow {
  email: TrackedEmail;
  status: Status;
  firstOpenAt: string | null;
  lastActivityAt: string;
  /** This email's opens, oldest first, each with its classification. */
  opens: ClassifiedOpen[];
  /** Sittings with a counted open (human or uncertain); re-renders minutes apart are one sitting. */
  openCount: number;
}

/** Thread pixels fetched this close together come from one render of the newest message, which quotes the rest. */
export const QUOTE_BURST_MS = 15_000;
/** A counted open this soon after the previous one is the same sitting (preview panes re-render a lot). */
export const SITTING_GAP_MS = 30 * 60_000;

const recipientKey = (e: TrackedEmail) => e.to.map((a) => a.trim().toLowerCase()).sort().join(",");

/** Same Gmail thread when both are matched to one; otherwise same recipients. */
function sameThread(a: TrackedEmail, b: TrackedEmail): boolean {
  if (a.threadId && b.threadId) return a.threadId === b.threadId;
  return a.to.length > 0 && recipientKey(a) === recipientKey(b);
}

/**
 * Replies quote earlier messages, our pixels included, so viewing any later
 * message in a thread re-fetches every older pixel. Such an open is "quoted":
 * it fired together with a newer tracked email's pixel, or after a newer
 * message without its own pixel (their reply, my untracked send) was in the thread.
 */
function isQuoted(ts: number, email: TrackedEmail, mates: TrackedEmail[], byToken: Map<string, OpenEvent[]>): boolean {
  const sent = Date.parse(email.sentAt);
  if (email.repliedAt && Date.parse(email.repliedAt) < ts) return true;
  for (const m of mates) {
    if (m.repliedAt && Date.parse(m.repliedAt) > sent && Date.parse(m.repliedAt) < ts) return true;
    const mSent = Date.parse(m.sentAt);
    if (mSent <= sent) continue;
    if (!m.token) {
      if (mSent < ts) return true;
      continue;
    }
    if ((byToken.get(m.token) ?? []).some((o) => Math.abs(Date.parse(o.ts) - ts) <= QUOTE_BURST_MS)) return true;
  }
  return false;
}

function sittings(opens: ClassifiedOpen[]): number {
  let n = 0;
  let last = -Infinity;
  for (const o of opens) {
    const t = Date.parse(o.ts);
    if (t - last > SITTING_GAP_MS) n++;
    last = t;
  }
  return n;
}

function latest(times: (string | null | undefined)[]): string {
  return times.filter((t): t is string => !!t).reduce((a, b) => (Date.parse(a) >= Date.parse(b) ? a : b));
}

/**
 * Joins emails with their opens and returns one row per email, newest sent first.
 * `overrides` holds ids of opens I marked as mine; they're self whatever the rules say.
 */
export function buildRows(
  emails: TrackedEmail[],
  opens: OpenEvent[],
  selfViews: SelfView[],
  rules: ClassifyRules = DEFAULT_RULES,
  overrides: ReadonlySet<number> = new Set(),
): EmailRow[] {
  const byToken = new Map<string, OpenEvent[]>();
  for (const o of opens) {
    const list = byToken.get(o.token);
    if (list) list.push(o);
    else byToken.set(o.token, [o]);
  }

  return emails
    .map((email) => {
      const mates = emails.filter((m) => m !== email && sameThread(email, m));
      const classified = (email.token ? byToken.get(email.token) ?? [] : [])
        .map((o): ClassifiedOpen => {
          if (overrides.has(o.id)) return { ...o, classification: "self", overridden: true };
          const c = classifyOpen(o, email, selfViews, rules);
          const counts = c === "human" || c === "uncertain";
          return { ...o, classification: counts && isQuoted(Date.parse(o.ts), email, mates, byToken) ? "quoted" : c };
        })
        .sort((x, y) => Date.parse(x.ts) - Date.parse(y.ts));
      const { status, firstOpenAt } = deriveStatus(email, classified);
      const counted = classified.filter((o) => o.classification === "human" || o.classification === "uncertain");
      return {
        email,
        status,
        firstOpenAt,
        lastActivityAt: latest([email.sentAt, counted.at(-1)?.ts, email.repliedAt, email.bouncedAt]),
        opens: classified,
        openCount: sittings(counted),
      };
    })
    .sort((x, y) => Date.parse(y.email.sentAt) - Date.parse(x.email.sentAt));
}
