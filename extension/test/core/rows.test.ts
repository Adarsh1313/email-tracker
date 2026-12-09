import { describe, expect, it } from "vitest";
import { buildRows } from "../../src/core/rows";
import type { OpenEvent, TrackedEmail } from "../../src/core/types";

const PROXY_UA = "Mozilla/5.0 (via ggpht.com GoogleImageProxy)";

function email(id: string, sentAt: string): TrackedEmail {
  return {
    id,
    token: id,
    tracked: true,
    to: [`${id}@acme.io`],
    subject: "Hi",
    sentAt,
    company: "Acme",
    role: "",
    variant: "Hi",
    seedTest: false,
  };
}

function open(id: number, token: string, ts: string): OpenEvent {
  return { id, token, ts, user_agent: PROXY_UA, asn: 15169, as_org: "Google LLC", country: "US", ip_hash: "h" };
}

describe("buildRows", () => {
  const a = email("tokenAAAAAAAAAAAAAAAAA", "2026-10-28T10:00:00.000Z");
  const b = email("tokenBBBBBBBBBBBBBBBBB", "2026-10-28T11:00:00.000Z");

  it("joins each email with its own classified opens and derived status, newest first", () => {
    const rows = buildRows([a, b], [open(1, a.token!, "2026-10-28T12:00:00.000Z")], []);
    expect(rows.map((r) => r.email.id)).toEqual([b.id, a.id]);
    expect(rows[1]).toMatchObject({ status: "opened", firstOpenAt: "2026-10-28T12:00:00.000Z" });
    expect(rows[1].opens[0].classification).toBe("human");
    expect(rows[0]).toMatchObject({ status: "not_opened", opens: [] });
  });

  it("reclassifies an open as self when the self-view arrives after it", () => {
    const opens = [open(1, a.token!, "2026-10-28T12:00:00.000Z")];
    const rows = buildRows([a], opens, [{ token: a.token!, ts: "2026-10-28T12:00:20.000Z" }]);
    expect(rows[0].status).toBe("not_opened");
    expect(rows[0].opens[0].classification).toBe("self");
  });

  it("reports last activity as the latest of send, counted open, reply and bounce", () => {
    const replied = { ...a, repliedAt: "2026-10-29T08:00:00.000Z" };
    const rows = buildRows([replied], [open(1, a.token!, "2026-10-28T12:00:00.000Z")], []);
    expect(rows[0].lastActivityAt).toBe("2026-10-29T08:00:00.000Z");
  });

  it("counts only opens that count towards the status (human and uncertain)", () => {
    const opens = [
      open(1, a.token!, "2026-10-28T10:00:30.000Z"),
      open(2, a.token!, "2026-10-28T12:00:00.000Z"),
      { ...open(3, a.token!, "2026-10-28T13:00:00.000Z"), user_agent: "Mozilla/5.0", asn: 714, as_org: "Apple Inc." },
      { ...open(4, a.token!, "2026-10-28T14:00:00.000Z"), user_agent: "Mozilla/5.0", asn: 16509, as_org: "Amazon" },
    ];
    const rows = buildRows([a], opens, [{ token: a.token!, ts: "2026-10-28T10:00:20.000Z" }]);
    expect(rows[0].opens.map((o) => o.classification)).toEqual(["self", "human", "uncertain", "automated"]);
    expect(rows[0].openCount).toBe(2);
  });

  it("applies 'That was me' overrides: the open becomes self and the status recomputes", () => {
    const opens = [open(1, a.token!, "2026-10-28T12:00:00.000Z"), open(2, a.token!, "2026-10-28T15:00:00.000Z")];
    const [one] = buildRows([a], opens, [], undefined, new Set([1]));
    expect(one.opens[0]).toMatchObject({ classification: "self", overridden: true });
    expect(one).toMatchObject({ status: "opened", firstOpenAt: "2026-10-28T15:00:00.000Z", openCount: 1 });

    const [both] = buildRows([a], opens, [], undefined, new Set([1, 2]));
    expect(both).toMatchObject({ status: "not_opened", firstOpenAt: null, openCount: 0 });
  });

  describe("quoted pixels in a thread", () => {
    // Swym, Dec 2026: first email, my bump, their reply, my reply. Each later
    // message quotes the earlier ones, pixels included.
    const t = "thread-swym";
    const first = { ...email("firstAAAAAAAAAAAAAAAAA", "2026-12-07T05:58:59.000Z"), threadId: t, to: ["arvind@swym.io"] };
    const bump = { ...email("bumpBBBBBBBBBBBBBBBBBB", "2026-12-08T06:46:15.000Z"), threadId: t, to: ["arvind@swym.io"], repliedAt: "2026-12-08T07:03:04.000Z" };
    const mine = { ...email("mineCCCCCCCCCCCCCCCCCC", "2026-12-08T08:19:26.000Z"), threadId: t, to: ["arvind@swym.io"] };

    it("counts an open of the newest email and marks older pixels in the same render as quoted", () => {
      const opens = [
        open(1, first.token!, "2026-12-08T08:53:36.695Z"),
        open(2, bump.token!, "2026-12-08T08:53:38.215Z"),
        open(3, mine.token!, "2026-12-08T08:53:37.365Z"),
      ];
      const rows = buildRows([first, bump, mine], opens, []);
      const by = Object.fromEntries(rows.map((r) => [r.email.id, r]));
      expect(by[mine.id].opens[0].classification).toBe("human");
      expect(by[bump.id].opens[0].classification).toBe("quoted");
      expect(by[first.id].opens[0].classification).toBe("quoted");
      expect(by[first.id]).toMatchObject({ status: "not_opened", openCount: 0 });
    });

    it("marks opens after their reply as quoted: viewing the reply loads my pixel", () => {
      const opens = [open(1, bump.token!, "2026-12-08T06:58:00.000Z"), open(2, bump.token!, "2026-12-08T10:51:05.000Z")];
      const [row] = buildRows([bump], opens, []);
      expect(row.opens.map((o) => o.classification)).toEqual(["human", "quoted"]);
      expect(row.openCount).toBe(1);
    });

    it("marks opens after a later untracked send in the thread as quoted", () => {
      const untracked = { ...email("x", "2026-12-09T10:24:29.000Z"), token: null, tracked: false, threadId: t, to: ["arvind@swym.io"] };
      const [row] = buildRows([mine, untracked], [open(1, mine.token!, "2026-12-09T11:28:50.000Z")], []).filter((r) => r.email.id === mine.id);
      expect(row.opens[0].classification).toBe("quoted");
    });

    it("keeps a lone open of an older email that no later message explains", () => {
      const rows = buildRows([first, mine], [open(1, first.token!, "2026-12-08T09:00:00.000Z")], []);
      expect(rows.find((r) => r.email.id === first.id)!.opens[0].classification).toBe("human");
    });

    it("does not link emails in different threads to the same person", () => {
      const other = { ...email("otherDDDDDDDDDDDDDDDDD", "2026-12-08T09:00:00.000Z"), threadId: "thread-other", to: ["arvind@swym.io"] };
      const opens = [open(1, first.token!, "2026-12-08T10:00:00.000Z"), open(2, other.token!, "2026-12-08T10:00:01.000Z")];
      const rows = buildRows([first, other], opens, []);
      expect(rows.find((r) => r.email.id === first.id)!.opens[0].classification).toBe("human");
    });
  });

  it("counts repeat renders within 30 minutes as one sitting", () => {
    const opens = ["12:00:00", "12:01:00", "12:20:00", "12:45:00", "14:00:00"].map((h, i) => open(i + 1, a.token!, `2026-10-28T${h}.000Z`));
    const [row] = buildRows([a], opens, []);
    expect(row.openCount).toBe(2);
  });
});
