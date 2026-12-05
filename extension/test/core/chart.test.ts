import { describe, expect, it } from "vitest";
import { labelEvery, weekLabel, yTicks } from "../../src/core/chart";

describe("chart helpers", () => {
  it("yTicks gives 4 even steps above the max", () => {
    expect(yTicks(0)).toEqual([0, 1, 2, 3, 4]);
    expect(yTicks(6)).toEqual([0, 2, 4, 6, 8]);
    expect(yTicks(13)).toEqual([0, 5, 10, 15, 20]);
    expect(yTicks(40)).toEqual([0, 10, 20, 30, 40]);
    expect(yTicks(41).at(-1)).toBeGreaterThanOrEqual(41);
  });
  it("labelEvery thins long axes", () => {
    expect([labelEvery(5), labelEvery(8), labelEvery(13), labelEvery(40)]).toEqual([1, 1, 2, 5]);
  });
  it("weekLabel is day and month", () => {
    expect(weekLabel("2026-11-30")).toBe("30 Nov");
  });
});
