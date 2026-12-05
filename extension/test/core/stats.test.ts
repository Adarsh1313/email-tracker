import { describe, expect, it } from "vitest";
import { computeStats, deliverabilityNote, formatRate, recipientDomain, weekStart, OTHER_KEY, type Provider } from "../../src/core/stats";
import { buildRows, type EmailRow } from "../../src/core/rows";
import type { EmailKind, OpenEvent, RoleType, Status, TrackedEmail } from "../../src/core/types";

// Saturday. Sent times are 12:00Z so they fall on the same local date in any timezone.
const NOW = Date.parse("2026-12-05T12:00:00.000Z");
const DAY = 86_400_000;
const ago = (d: number) => new Date(NOW - d * DAY).toISOString();

interface Spec {
  id: string;
  d: number;
  status: Status;
  role?: RoleType;
  variant?: string;
  domain?: string;
  kind?: EmailKind;
  seed?: boolean;
  archived?: boolean;
}

function row(s: Spec): EmailRow {
  const email: TrackedEmail = {
    id: s.id,
    token: s.status === "untracked" ? null : `tok-${s.id}`,
    tracked: s.status !== "untracked",
    to: [`x@${s.domain ?? "gmail.com"}`],
    subject: "s",
    sentAt: ago(s.d),
    company: "",
    role: s.role ?? "",
    variant: s.variant ?? "V1",
    seedTest: !!s.seed,
    ...(s.kind ? { kind: s.kind } : {}),
    ...(s.archived ? { archivedAt: ago(0) } : {}),
  };
  return { email, status: s.status, firstOpenAt: null, lastActivityAt: email.sentAt, opens: [], openCount: 0 };
}

/** A replied email that was never tracked still has status "replied". */
function untrackedReplied(s: Spec): EmailRow {
  const r = row({ ...s, status: "replied" });
  r.email.tracked = false;
  r.email.token = null;
  return r;
}

const PROVIDERS: Record<string, Provider> = {
  "gmail.com": "gmail",
  "outlook.com": "outlook",
  "icloud.com": "apple",
  "yahoo.com": "other",
};

// Hand-counted fixture. Default view (Job, 30d) keeps the 18 marked ✓; the rest are excluded.
const FIXTURE: EmailRow[] = [
  row({ id: "a", d: 1, status: "opened", role: "founder" }), //            ✓
  row({ id: "b", d: 1, status: "opened_uncertain", role: "founder" }), //  ✓
  row({ id: "c", d: 3, status: "replied", role: "recruiter", variant: "V2", domain: "outlook.com" }), // ✓ tracked reply
  row({ id: "d", d: 5, status: "not_opened", role: "recruiter", variant: "V2", domain: "outlook.com" }), // ✓
  row({ id: "e", d: 6, status: "bounced", role: "hiring_manager", domain: "yahoo.com" }), // ✓
  row({ id: "f", d: 8, status: "opened", role: "founder", variant: "", domain: "icloud.com" }), // ✓
  row({ id: "g", d: 8, status: "untracked" }), //                          ✓ no role
  untrackedReplied({ id: "h", d: 12, status: "replied", role: "other", variant: "V2" }), // ✓
  row({ id: "i", d: 13, status: "not_opened", role: "founder" }), //       ✓
  row({ id: "j", d: 20, status: "opened", role: "founder" }), //           ✓
  row({ id: "k", d: 25, status: "not_opened", role: "recruiter", variant: "V3", domain: "outlook.com" }), // ✓
  row({ id: "l", d: 28, status: "opened_uncertain", role: "founder" }), // ✓
  row({ id: "m", d: 31, status: "opened", role: "founder" }), //           out of 30d
  row({ id: "n", d: 3, status: "opened", role: "founder", seed: true }), // seed test
  row({ id: "o", d: 2, status: "opened", role: "founder", kind: "general", variant: "G1" }), // general
  row({ id: "p", d: 4, status: "opened", role: "founder", archived: true }), // ✓ archived counts
  row({ id: "q", d: 10, status: "not_opened", role: "founder", variant: "V3", kind: "job" }), // ✓
  row({ id: "r", d: 2, status: "not_opened", role: "founder" }), //        ✓
  row({ id: "s", d: 9, status: "not_opened", role: "founder" }), //        ✓
  row({ id: "t", d: 14, status: "not_opened", role: "founder" }), //       ✓
  row({ id: "u", d: 22, status: "not_opened", role: "founder" }), //       ✓
];

const opts = { now: NOW, range: "30d" as const, kind: "job" as const, providers: PROVIDERS };

const rate = (num: number, den: number) => ({ num, den, value: den ? num / den : null });
const brief = (g: { label: string; n: number; open: { num: number; den: number }; reply: { num: number; den: number }; small: boolean }) =>
  [g.label, g.n, `${g.open.num}/${g.open.den}`, `${g.reply.num}/${g.reply.den}`, g.small];

describe("computeStats: default view (Job, 30d)", () => {
  const s = computeStats(FIXTURE, opts);

  it("headline strip", () => {
    expect(s.headline.sent).toBe(18);
    expect(s.headline.open).toEqual(rate(7, 15)); // 18 − 1 bounced − 2 untracked
    expect(s.headline.reply).toEqual(rate(2, 17)); // incl. the untracked reply
    expect(s.headline.bounce).toEqual(rate(1, 18));
    expect(s.headline.uncertainShare).toBeCloseTo(2 / 7);
    expect(s.headline.small).toEqual({ sent: false, open: false, reply: false, bounce: false });
    expect([formatRate(s.headline.open), formatRate(s.headline.reply), formatRate(s.headline.bounce)]).toEqual(["47%", "12%", "6%"]);
  });

  it("variants, biggest first", () => {
    expect(s.variants.map(brief)).toEqual([
      ["V1", 12, "5/10", "0/11", false],
      ["V2", 3, "1/2", "2/3", true],
      ["V3", 2, "0/2", "0/2", true],
      ["No variant", 1, "1/1", "0/1", true],
    ]);
  });

  it("roles, with Untagged and empty denominators", () => {
    expect(s.roles.map(brief)).toEqual([
      ["Founder", 12, "6/12", "0/12", false],
      ["Recruiter", 3, "1/3", "1/3", true],
      ["Hiring manager", 1, "0/0", "0/0", true],
      ["Other", 1, "0/0", "1/1", true],
      ["Untagged", 1, "0/0", "0/1", true],
    ]);
    const hm = s.roles.find((g) => g.label === "Hiring manager")!;
    expect(hm.open.value).toBeNull();
    expect(formatRate(hm.open)).toBe("—");
  });

  it("providers; unknown domains count as Other", () => {
    expect(s.providers.map(brief)).toEqual([
      ["Gmail", 13, "5/11", "1/13", false],
      ["Outlook", 3, "1/3", "1/3", true],
      ["Apple", 1, "1/1", "0/1", true],
      ["Other", 1, "0/0", "0/0", true],
    ]);
  });

  it("weeks (ISO, Monday start) count in the week sent", () => {
    expect(s.weeks).toEqual([
      { start: "2026-11-02", sent: 1, opened: 1, replied: 0 },
      { start: "2026-11-09", sent: 3, opened: 1, replied: 0 },
      { start: "2026-11-16", sent: 2, opened: 0, replied: 0 },
      { start: "2026-11-23", sent: 6, opened: 1, replied: 1 },
      { start: "2026-11-30", sent: 6, opened: 4, replied: 1 },
    ]);
  });

  it("warnings ignore range and kind; too few emails never warns", () => {
    // Last 7 days, all kinds, no seeds: a b c d e p r o = 8 emails, 1 bounced.
    expect(s.warnings.bounce).toEqual({ warn: false, rate: rate(1, 8) });
    expect(s.warnings.gmail.state).toBe("insufficient");
  });
});

describe("computeStats: filters", () => {
  it("General keeps only general", () => {
    const s = computeStats(FIXTURE, { ...opts, kind: "general" });
    expect(s.headline.sent).toBe(1);
    expect(s.variants.map((g) => g.label)).toEqual(["G1"]);
    expect(s.headline.small).toEqual({ sent: true, open: true, reply: true, bounce: true });
  });

  it("All includes both kinds but never the seed test", () => {
    const s = computeStats(FIXTURE, { ...opts, kind: "all" });
    expect(s.headline.sent).toBe(19);
  });

  it("range is by sentAt; All has no lower bound", () => {
    expect(computeStats(FIXTURE, { ...opts, range: "7d" }).headline.sent).toBe(7); // a b c d e p r
    expect(computeStats(FIXTURE, { ...opts, range: "all" }).headline.sent).toBe(19); // + m
    const all = computeStats(FIXTURE, { ...opts, range: "all" });
    expect(all.weeks[0].start).toBe("2026-11-02"); // m sent Wed Nov 4
    expect(all.weeks.at(-1)!.start).toBe("2026-11-30");
  });

  it("an empty range gives dashes, not zeros, and no groups", () => {
    const s = computeStats([], opts);
    expect(s.headline.sent).toBe(0);
    expect([s.headline.open, s.headline.reply, s.headline.bounce].map(formatRate)).toEqual(["—", "—", "—"]);
    expect(s.headline.uncertainShare).toBeNull();
    expect(s.headline.small).toEqual({ sent: false, open: false, reply: false, bounce: false }); // nothing to flag
    expect(s.variants).toEqual([]);
    expect(s.weeks).toHaveLength(5); // the empty weeks still draw the axis
  });

  it("a 'That was me' override carries through via buildRows", () => {
    const e = FIXTURE[0].email; // tracked, sent 1d ago
    const open: OpenEvent = { id: 1, token: e.token!, ts: ago(0.5), user_agent: "Mozilla/5.0 Chrome", asn: 7922, as_org: "Comcast", country: "US", ip_hash: "x" };
    const plain = buildRows([e], [open], []);
    const overridden = buildRows([e], [open], [], undefined, new Set([1]));
    expect(computeStats(plain, opts).headline.open.num).toBe(1);
    expect(computeStats(overridden, opts).headline.open).toEqual(rate(0, 1));
  });
});

describe("variants beyond the top 10 merge into Other", () => {
  it("keeps 10 by count, merges the rest", () => {
    const rows: EmailRow[] = [];
    for (let v = 1; v <= 12; v++) {
      // variant v1 has 12 emails, v2 has 11, … v12 has 1
      for (let i = 0; i < 13 - v; i++) rows.push(row({ id: `${v}-${i}`, d: 1, status: "opened", variant: `v${v}` }));
    }
    const s = computeStats(rows, opts);
    expect(s.variants).toHaveLength(11);
    expect(s.variants.slice(0, 10).map((g) => g.label)).toEqual(["v1", "v2", "v3", "v4", "v5", "v6", "v7", "v8", "v9", "v10"]);
    const other = s.variants[10];
    expect(other.key).toBe(OTHER_KEY);
    expect([other.label, other.n, other.open.num]).toEqual(["Other", 3, 3]); // v11 (2) + v12 (1)
  });
});

describe("deliverability warnings", () => {
  /** `n` emails sent `d` days ago, the first `bounced` bounced. */
  const batch = (prefix: string, n: number, d: number, over: Partial<Spec> = {}, bounced = 0) =>
    Array.from({ length: n }, (_, i) => row({ id: `${prefix}${i}`, d, status: i < bounced ? "bounced" : "not_opened", ...over }));
  const bounceWarn = (rows: EmailRow[]) => computeStats(rows, opts).warnings.bounce.warn;

  it("bounce: needs more than 3% and at least 10 emails in 7 days", () => {
    expect(bounceWarn(batch("a", 9, 1, {}, 1))).toBe(false); // 11%, but only 9 emails
    expect(bounceWarn(batch("a", 10, 1, {}, 1))).toBe(true); // 10%
    expect(bounceWarn(batch("a", 34, 1, {}, 1))).toBe(false); // 2.94%
    expect(bounceWarn(batch("a", 33, 1, {}, 1))).toBe(true); // 3.03%
    expect(bounceWarn(batch("a", 100, 1, {}, 3))).toBe(false); // exactly 3%
    expect(bounceWarn(batch("a", 100, 1, {}, 4))).toBe(true);
  });

  it("bounce: ignores older sends, seed tests, range and kind", () => {
    const old = batch("o", 10, 10, {}, 5); // days 8–21 don't count
    const seeds = batch("s", 10, 1, { seed: true }, 5);
    expect(bounceWarn([...old, ...seeds])).toBe(false);
    const general = batch("g", 10, 1, { kind: "general" }, 2);
    expect(computeStats(general, { ...opts, kind: "job", range: "7d" }).warnings.bounce.warn).toBe(true);
  });

  const gmailOpens = (prefix: string, n: number, opened: number, d: number) =>
    Array.from({ length: n }, (_, i) => row({ id: `${prefix}${i}`, d, status: i < opened ? "opened" : "not_opened" }));
  const gmail = (rows: EmailRow[]) => computeStats(rows, opts).warnings.gmail;

  it("gmail: drops when the last 7 days is under half of days 8–21", () => {
    const prev = gmailOpens("p", 10, 6, 10); // 60%
    expect(gmail([...gmailOpens("r", 10, 2, 1), ...prev]).state).toBe("drop"); // 20% < 30%
    expect(gmail([...gmailOpens("r", 10, 3, 1), ...prev]).state).toBe("ok"); // 30% is exactly half: not below
    expect(gmail([...gmailOpens("r", 10, 8, 1), ...prev]).state).toBe("ok");
  });

  it("gmail: needs 10 tracked Gmail emails in both windows", () => {
    const prev = gmailOpens("p", 10, 6, 10);
    expect(gmail([...gmailOpens("r", 9, 0, 1), ...prev]).state).toBe("insufficient");
    expect(gmail([...gmailOpens("r", 10, 0, 1), ...gmailOpens("p", 9, 6, 10)]).state).toBe("insufficient");
    // untracked and non-Gmail emails don't count towards the 10
    const untracked = Array.from({ length: 10 }, (_, i) => row({ id: `u${i}`, d: 1, status: "untracked" }));
    const outlook = gmailOpens("w", 10, 0, 1).map((r) => ({ ...r, email: { ...r.email, to: ["x@outlook.com"] } }));
    expect(gmail([...untracked, ...outlook, ...prev]).state).toBe("insufficient");
  });
});

describe("helpers", () => {
  it("recipientDomain takes the first recipient", () => {
    expect(recipientDomain(["A@Acme.IO", "b@other.com"])).toBe("acme.io");
    expect(recipientDomain([])).toBe("");
    expect(recipientDomain(["nope"])).toBe("");
  });

  it("weekStart is the local Monday", () => {
    expect(weekStart(NOW)).toBe("2026-11-30"); // Saturday
    expect(weekStart(Date.parse("2026-11-30T12:00:00Z"))).toBe("2026-11-30"); // Monday
    expect(weekStart(Date.parse("2026-11-29T12:00:00Z"))).toBe("2026-11-23"); // Sunday
  });
});

describe("deliverabilityNote", () => {
  const note = (rows: EmailRow[]) => deliverabilityNote(computeStats(rows, opts).warnings);

  it("is one plain line when nothing trips", () => {
    expect(note(FIXTURE)).toMatchObject({ warn: false, lines: [], summary: "Bounces 13% this week · Not enough Gmail sends to judge" });
    expect(note([]).summary).toBe("No sends this week · Not enough Gmail sends to judge");
  });

  it("says what tripped", () => {
    const sends = (id: string, n: number, d: number, opened: number, bounced = 0) =>
      Array.from({ length: n }, (_, i) => row({ id: `${id}${i}`, d, status: i < bounced ? "bounced" : i < bounced + opened ? "opened" : "not_opened" }));
    const n = note([...sends("r", 12, 1, 1, 2), ...sends("p", 10, 10, 6)]);
    expect(n.warn).toBe(true);
    expect(n.lines).toEqual([
      "Bounces are 17% over the last 7 days (2 of 12), above 3%. Check the addresses.",
      "Gmail opens are 10% over the last 7 days, down from 60% in the 2 weeks before. Emails may be landing in spam.",
    ]);
  });

  it("steady Gmail reads as steady", () => {
    const sends = (id: string, d: number) => Array.from({ length: 10 }, (_, i) => row({ id: `${id}${i}`, d, status: i < 5 ? "opened" : "not_opened" }));
    expect(note([...sends("r", 1), ...sends("p", 10)])).toMatchObject({ warn: false, summary: "Bounces 0% this week · Gmail opens steady" });
  });
});
