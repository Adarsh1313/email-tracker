import { describe, expect, it } from "vitest";
import { cancelledIds, scheduledAt } from "../../src/core/schedule";

const NOW = new Date(2026, 11, 8, 12, 0).getTime(); // Dec 8, 2026 12:00 local

describe("scheduledAt", () => {
  it("reads a preset row without a year", () => {
    expect(scheduledAt("Dec 9, 8:00 AM", NOW)).toBe(new Date(2026, 11, 9, 8, 0).toISOString());
  });

  it("rolls a preset past the year end into next year", () => {
    expect(scheduledAt("Jan 4, 8:00 AM", NOW)).toBe(new Date(2027, 0, 4, 8, 0).toISOString());
  });

  it("reads the date picker's date and time", () => {
    expect(scheduledAt("Dec 8, 2026 1:24 PM", NOW)).toBe(new Date(2026, 11, 8, 13, 24).toISOString());
  });

  it("copes with Gmail's narrow no-break spaces", () => {
    expect(scheduledAt("Dec 9, 1:00 PM", NOW)).toBe(new Date(2026, 11, 9, 13, 0).toISOString());
  });

  it("gives null for text it can't read", () => {
    expect(scheduledAt("", NOW)).toBeNull();
    expect(scheduledAt("demain matin", NOW)).toBeNull();
  });
});

describe("cancelledIds", () => {
  const future = new Date(NOW + 86_400_000).toISOString();
  const past = new Date(NOW - 86_400_000).toISOString();
  const emails = [
    { id: "a", token: "tokA", subject: "Hello", sentAt: future },
    { id: "b", token: "tokB", subject: "Hello", sentAt: past },
    { id: "c", token: null, subject: "Other", sentAt: future },
  ];

  it("drops a still-scheduled record by token", () => {
    expect(cancelledIds(emails, ["tokA"], [], NOW)).toEqual(["a"]);
  });

  it("never drops an email already sent, even on a matching token or subject", () => {
    expect(cancelledIds(emails, ["tokB"], ["Hello"], NOW)).toEqual(["a"]);
  });

  it("matches checked list rows by subject", () => {
    expect(cancelledIds(emails, [], [" Other "], NOW)).toEqual(["c"]);
  });

  it("drops nothing when nothing matches", () => {
    expect(cancelledIds(emails, ["nope"], ["Nope"], NOW)).toEqual([]);
  });
});
