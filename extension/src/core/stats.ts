// Pure stats for the dashboard's Stats view: headline strip, breakdowns, weekly chart and
// deliverability warnings. No Chrome or DOM. Rules are in docs/specs/stats-view.md.
import type { EmailRow } from "./rows";
import type { RoleType } from "./types";

export type Provider = "gmail" | "outlook" | "apple" | "other";
export type KindFilter = "job" | "general" | "all";
export type RangeKey = "7d" | "30d" | "90d" | "all";

/** A rate based on fewer emails than this is flagged "small sample". */
export const SMALL_SAMPLE = 10;

const isSmallCount = (n: number) => n > 0 && n < SMALL_SAMPLE;
/** Variants beyond this many (by email count) merge into "Other". */
export const TOP_VARIANTS = 10;
export const OTHER_KEY = "__other";

const DAY = 86_400_000;
const RANGE_DAYS: Record<Exclude<RangeKey, "all">, number> = { "7d": 7, "30d": 30, "90d": 90 };

export interface Rate {
  /** 0..1, or null when the denominator is empty (shown as "—"). */
  value: number | null;
  num: number;
  den: number;
}

export interface StatGroup {
  key: string;
  label: string;
  /** Emails in the group (bounced and untracked included). */
  n: number;
  open: Rate;
  reply: Rate;
  /** Open-rate denominator below SMALL_SAMPLE: shown faded with "small sample". */
  small: boolean;
}

export interface Headline {
  sent: number;
  open: Rate;
  reply: Rate;
  bounce: Rate;
  /** Opened (uncertain) ÷ all opened; null when nothing is opened. */
  uncertainShare: number | null;
  /** Each number whose count is under SMALL_SAMPLE (and above 0): shown faded with "small sample". */
  small: { sent: boolean; open: boolean; reply: boolean; bounce: boolean };
}

export interface Week {
  /** Local Monday, YYYY-MM-DD. */
  start: string;
  sent: number;
  opened: number;
  replied: number;
}

export type GmailWarning =
  | { state: "ok"; recent: Rate; previous: Rate }
  | { state: "drop"; recent: Rate; previous: Rate }
  | { state: "insufficient"; recent: Rate; previous: Rate };

export interface Warnings {
  bounce: { warn: boolean; rate: Rate };
  gmail: GmailWarning;
}

export interface Stats {
  headline: Headline;
  variants: StatGroup[];
  roles: StatGroup[];
  providers: StatGroup[];
  weeks: Week[];
  warnings: Warnings;
}

export interface StatsOptions {
  now: number;
  range: RangeKey;
  kind: KindFilter;
  /** Recipient domain (lower case) → provider. Missing domains count as "other". */
  providers: ReadonlyMap<string, Provider> | Readonly<Record<string, Provider>>;
}

function rate(num: number, den: number): Rate {
  return { value: den > 0 ? num / den : null, num, den };
}

/** "—" for an empty denominator, else a whole percent. */
export function formatRate(r: Rate | number | null): string {
  const v = typeof r === "object" && r !== null ? r.value : r;
  return v === null ? "—" : `${Math.round(v * 100)}%`;
}

/** Domain of the first recipient, lower case; "" when there is none. */
export function recipientDomain(to: readonly string[]): string {
  const at = (to[0] ?? "").lastIndexOf("@");
  return at < 0 ? "" : to[0].slice(at + 1).trim().toLowerCase();
}

function providerOf(row: EmailRow, map: StatsOptions["providers"]): Provider {
  const d = recipientDomain(row.email.to);
  if (!d) return "other";
  return (map instanceof Map ? map.get(d) : (map as Record<string, Provider>)[d]) ?? "other";
}

// Counting predicates. Status comes from deriveStatus, so "That was me" overrides carry through.
const isBounced = (r: EmailRow) => r.status === "bounced";
// A reply counts as an open (status.ts), so replied tracked emails are in the numerator.
const isOpened = (r: EmailRow) => r.status === "opened" || r.status === "opened_uncertain" || (r.status === "replied" && r.email.tracked);
const isReplied = (r: EmailRow) => r.status === "replied";

function tally(rows: EmailRow[]) {
  const nonBounced = rows.filter((r) => !isBounced(r));
  const trackedNonBounced = nonBounced.filter((r) => r.email.tracked);
  const opened = trackedNonBounced.filter(isOpened);
  return {
    open: rate(opened.length, trackedNonBounced.length),
    reply: rate(nonBounced.filter(isReplied).length, nonBounced.length),
    bounce: rate(rows.length - nonBounced.length, rows.length),
    uncertain: opened.filter((r) => r.status === "opened_uncertain").length,
    opened: opened.length,
  };
}

function group(key: string, label: string, rows: EmailRow[]): StatGroup {
  const t = tally(rows);
  return { key, label, n: rows.length, open: t.open, reply: t.reply, small: t.open.den < SMALL_SAMPLE };
}

function buildGroups(rows: EmailRow[], keyOf: (r: EmailRow) => string, labelOf: (key: string) => string): StatGroup[] {
  const by = new Map<string, EmailRow[]>();
  for (const r of rows) {
    const k = keyOf(r);
    const list = by.get(k);
    if (list) list.push(r);
    else by.set(k, [r]);
  }
  return [...by].map(([k, list]) => group(k, labelOf(k), list)).sort((a, b) => b.n - a.n || a.label.localeCompare(b.label));
}

const ROLE_LABEL: Record<RoleType, string> = {
  "": "Untagged",
  founder: "Founder",
  hiring_manager: "Hiring manager",
  recruiter: "Recruiter",
  other: "Other",
};
const PROVIDER_LABEL: Record<Provider, string> = { gmail: "Gmail", outlook: "Outlook", apple: "Apple", other: "Other" };

function variantGroups(rows: EmailRow[]): StatGroup[] {
  const all = buildGroups(rows, (r) => r.email.variant, (k) => k || "No variant");
  if (all.length <= TOP_VARIANTS) return all;
  const keep = all.slice(0, TOP_VARIANTS);
  const keptKeys = new Set(keep.map((g) => g.key));
  const rest = rows.filter((r) => !keptKeys.has(r.email.variant));
  return [...keep, group(OTHER_KEY, "Other", rest)];
}

/** Local Monday of the week containing `ts`, as YYYY-MM-DD. */
export function weekStart(ts: number): string {
  const d = new Date(ts);
  d.setHours(12, 0, 0, 0); // noon keeps DST shifts from changing the date
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return ymd(d);
}

function ymd(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function nextWeek(start: string): string {
  const [y, m, d] = start.split("-").map(Number);
  return ymd(new Date(y, m - 1, d + 7, 12));
}

function buildWeeks(rows: EmailRow[], now: number, from: number | null): Week[] {
  const last = weekStart(now);
  const first = from !== null ? weekStart(from) : rows.length ? weekStart(Math.min(...rows.map((r) => Date.parse(r.email.sentAt)))) : last;
  const weeks = new Map<string, Week>();
  for (let s = first; s <= last; s = nextWeek(s)) weeks.set(s, { start: s, sent: 0, opened: 0, replied: 0 });
  for (const r of rows) {
    const w = weeks.get(weekStart(Date.parse(r.email.sentAt)));
    if (!w) continue;
    w.sent++;
    if (!isBounced(r) && r.email.tracked && isOpened(r)) w.opened++;
    if (!isBounced(r) && isReplied(r)) w.replied++;
  }
  return [...weeks.values()];
}

function warnings(rows: EmailRow[], opts: StatsOptions): Warnings {
  const { now } = opts;
  const inWindow = (r: EmailRow, fromDays: number, toDays: number) => {
    const age = now - Date.parse(r.email.sentAt);
    return age >= fromDays * DAY && age < toDays * DAY;
  };
  const week = rows.filter((r) => inWindow(r, 0, 7));
  const bounced = week.filter(isBounced).length;
  // Integer compare: bounced / n > 3%.
  const bounceWarn = week.length >= SMALL_SAMPLE && bounced * 100 > 3 * week.length;

  const gmail = rows.filter((r) => providerOf(r, opts.providers) === "gmail");
  const recent = tally(gmail.filter((r) => inWindow(r, 0, 7))).open;
  const previous = tally(gmail.filter((r) => inWindow(r, 7, 21))).open;
  let state: GmailWarning["state"] = "ok";
  if (recent.den < SMALL_SAMPLE || previous.den < SMALL_SAMPLE) state = "insufficient";
  else if (recent.num * previous.den * 2 < previous.num * recent.den) state = "drop"; // recent < previous / 2
  return { bounce: { warn: bounceWarn, rate: rate(bounced, week.length) }, gmail: { state, recent, previous } };
}

export function computeStats(allRows: EmailRow[], opts: StatsOptions): Stats {
  const real = allRows.filter((r) => !r.email.seedTest);
  const cutoff = opts.range === "all" ? null : opts.now - RANGE_DAYS[opts.range] * DAY;
  const rows = real.filter((r) => {
    const kind = r.email.kind ?? "job";
    if (opts.kind !== "all" && kind !== opts.kind) return false;
    return cutoff === null || Date.parse(r.email.sentAt) >= cutoff;
  });

  const t = tally(rows);
  return {
    headline: {
      sent: rows.length,
      open: t.open,
      reply: t.reply,
      bounce: t.bounce,
      uncertainShare: t.opened > 0 ? t.uncertain / t.opened : null,
      small: { sent: isSmallCount(rows.length), open: isSmallCount(t.open.den), reply: isSmallCount(t.reply.den), bounce: isSmallCount(t.bounce.den) },
    },
    variants: variantGroups(rows),
    roles: buildGroups(rows, (r) => r.email.role, (k) => ROLE_LABEL[k as RoleType] ?? k),
    providers: buildGroups(rows, (r) => providerOf(r, opts.providers), (k) => PROVIDER_LABEL[k as Provider]),
    weeks: buildWeeks(rows, opts.now, cutoff),
    warnings: warnings(real, opts),
  };
}

/** The Deliverability line: plain when all is well, a warning when a rule trips. */
export function deliverabilityNote(w: Warnings): { warn: boolean; lines: string[]; summary: string } {
  const lines: string[] = [];
  if (w.bounce.warn) {
    lines.push(`Bounces are ${formatRate(w.bounce.rate)} over the last 7 days (${w.bounce.rate.num} of ${w.bounce.rate.den}), above 3%. Check the addresses.`);
  }
  if (w.gmail.state === "drop") {
    lines.push(`Gmail opens are ${formatRate(w.gmail.recent)} over the last 7 days, down from ${formatRate(w.gmail.previous)} in the 2 weeks before. Emails may be landing in spam.`);
  }
  const bounce = w.bounce.rate.value === null ? "No sends this week" : `Bounces ${formatRate(w.bounce.rate)} this week`;
  const gmail = w.gmail.state === "ok" ? "Gmail opens steady" : w.gmail.state === "insufficient" ? "Not enough Gmail sends to judge" : "";
  return { warn: lines.length > 0, lines, summary: [bounce, gmail].filter(Boolean).join(" · ") };
}
