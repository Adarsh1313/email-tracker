// The Stats page's remembered choices, kept in chrome.storage.local like the column choices.
import type { KindFilter, RangeKey } from "./core/stats";

export type Page = "emails" | "stats";

export interface StatsPrefs {
  page: Page;
  kind: KindFilter;
  range: RangeKey;
}

export const DEFAULT_STATS_PREFS: StatsPrefs = { page: "emails", kind: "job", range: "30d" };

const PAGES: Page[] = ["emails", "stats"];
const KINDS: KindFilter[] = ["job", "general", "all"];
const RANGES: RangeKey[] = ["7d", "30d", "90d", "all"];

/** Anything stored that isn't a known value falls back to the default. */
export function normaliseStatsPrefs(stored: unknown): StatsPrefs {
  const s = (stored ?? {}) as Partial<Record<keyof StatsPrefs, unknown>>;
  const pick = <T extends string>(v: unknown, allowed: T[], fallback: T): T => (allowed.includes(v as T) ? (v as T) : fallback);
  return {
    page: pick(s.page, PAGES, DEFAULT_STATS_PREFS.page),
    kind: pick(s.kind, KINDS, DEFAULT_STATS_PREFS.kind),
    range: pick(s.range, RANGES, DEFAULT_STATS_PREFS.range),
  };
}

export async function getStatsPrefs(): Promise<StatsPrefs> {
  const stored = await chrome.storage.local.get("statsPrefs");
  return normaliseStatsPrefs(stored.statsPrefs);
}

export async function saveStatsPrefs(prefs: StatsPrefs): Promise<void> {
  await chrome.storage.local.set({ statsPrefs: prefs });
}
