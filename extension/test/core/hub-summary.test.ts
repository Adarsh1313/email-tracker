import { describe, expect, it } from "vitest";
import { chunks, hubOrigin, hubSummaries } from "../../src/core/hub-summary";
import type { EmailRow } from "../../src/core/rows";
import type { TrackedEmail } from "../../src/core/types";

const now = Date.parse("2026-12-05T10:00:00Z");

function row(patch: Partial<TrackedEmail> = {}, extra: Partial<EmailRow> = {}): EmailRow {
  const email: TrackedEmail = {
    id: "e1", token: "t1", tracked: true, to: ["Asha@Acme.io"], subject: "Hi", sentAt: "2026-12-01T10:00:00Z",
    company: "Acme", role: "", variant: "Hi", seedTest: false, threadId: "th1", ...patch,
  };
  return { email, status: "opened", firstOpenAt: "2026-12-01T12:00:00Z", lastActivityAt: "2026-12-02T09:00:00Z", opens: [], openCount: 2, ...extra };
}

describe("hubSummaries", () => {
  it("maps a row to what the hub expects", () => {
    expect(hubSummaries([row({ repliedAt: "2026-12-03T00:00:00Z" })], now)).toEqual([{
      tracker_id: "e1", recipient: "asha@acme.io", company: "Acme", subject: "Hi", thread_id: "th1", sent_at: "2026-12-01T10:00:00Z",
      first_open_at: "2026-12-01T12:00:00Z", last_activity_at: "2026-12-02T09:00:00Z", opens: 2, replied: true, bounced: false, kind: "job", archived_at: null,
    }]);
  });

  it("sends the archive time, so the hub can hide archived emails too", () => {
    expect(hubSummaries([row({ archivedAt: "2026-12-04T00:00:00Z" })], now)[0].archived_at).toBe("2026-12-04T00:00:00Z");
  });

  it("sends the kind, so general outreach isn't matched to roles", () => {
    expect(hubSummaries([row({ kind: "general" })], now)[0].kind).toBe("general");
  });

  it("leaves out seed tests, rows without a recipient and old emails", () => {
    expect(hubSummaries([row({ seedTest: true }), row({ to: [] }), row({ sentAt: "2026-01-01T00:00:00Z" })], now)).toEqual([]);
  });
});

describe("helpers", () => {
  it("chunks by 200", () => {
    expect(chunks(Array.from({ length: 450 }, (_, i) => i)).map((c) => c.length)).toEqual([200, 200, 50]);
  });
  it("hubOrigin keeps only the https origin (or localhost)", () => {
    expect(hubOrigin("hub.vercel.app/")).toBe("https://hub.vercel.app");
    expect(hubOrigin("https://hub.vercel.app/watch")).toBe("https://hub.vercel.app");
    expect(hubOrigin("http://localhost:3000")).toBe("http://localhost:3000");
    expect(hubOrigin("http://evil.example")).toBeNull();
    expect(hubOrigin("")).toBeNull();
  });
});
