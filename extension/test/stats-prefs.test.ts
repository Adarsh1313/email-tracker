import { describe, expect, it } from "vitest";
import { DEFAULT_STATS_PREFS, normaliseStatsPrefs } from "../src/stats-prefs";

describe("normaliseStatsPrefs", () => {
  it("defaults to Emails, Job, 30d", () => {
    expect(normaliseStatsPrefs(undefined)).toEqual(DEFAULT_STATS_PREFS);
    expect(DEFAULT_STATS_PREFS).toEqual({ page: "emails", kind: "job", range: "30d" });
  });
  it("keeps valid values and drops junk per field", () => {
    expect(normaliseStatsPrefs({ page: "stats", kind: "all", range: "7d" })).toEqual({ page: "stats", kind: "all", range: "7d" });
    expect(normaliseStatsPrefs({ page: "health", kind: "all", range: 5 })).toEqual({ page: "emails", kind: "all", range: "30d" });
  });
});
