// Pushes email summaries to the Inspiration hub (optional; off until a hub URL and token are set).
// The Tracker Worker is not involved: this goes straight from the extension to the hub.
import { db } from "./db";
import { chunks, hubOrigin, hubSummaries } from "./core/hub-summary";
import { buildRows } from "./core/rows";
import { getSettings } from "./settings";

const META_KEY = "hubSyncedAt";
const MIN_GAP_MS = 10 * 60_000;

export type HubCheck = { ok: true; upserted: number } | { ok: false; error: string };

async function post(origin: string, token: string, emails: unknown[]): Promise<HubCheck> {
  try {
    const res = await fetch(`${origin}/api/agent/outreach`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ emails }),
    });
    const body = (await res.json().catch(() => ({}))) as { upserted?: number; error?: string };
    return res.ok ? { ok: true, upserted: body.upserted ?? 0 } : { ok: false, error: body.error ?? `Hub said ${res.status}.` };
  } catch {
    return { ok: false, error: "The hub is unreachable." };
  }
}

/** Push every recent email's summary. Throttled to once every 10 minutes unless `force`. */
export async function pushToHub(force = false): Promise<HubCheck | null> {
  const s = await getSettings();
  const origin = hubOrigin(s.hubUrl);
  if (!origin || !s.hubToken) return null;
  if (!(await chrome.permissions.contains({ origins: [`${origin}/*`] }))) return { ok: false, error: "Chrome hasn't been allowed to reach the hub yet (Settings → Test hub)." };
  const last = (await db.getMeta<number>(META_KEY)) ?? 0;
  if (!force && Date.now() - last < MIN_GAP_MS) return null;

  const [emails, opens, selfViews, overrides] = await Promise.all([db.allEmails(), db.allOpens(), db.allSelfViews(), db.overriddenOpenIds()]);
  const summaries = hubSummaries(buildRows(emails, opens, selfViews, undefined, overrides), Date.now());
  let upserted = 0;
  for (const batch of chunks(summaries)) {
    const r = await post(origin, s.hubToken, batch);
    if (!r.ok) return r; // the cursor stays put, so the next sync retries everything
    upserted += r.upserted;
  }
  await db.setMeta(META_KEY, Date.now());
  return { ok: true, upserted };
}

/** Settings page: ask Chrome for access to the hub, then check the token with an empty push. */
export async function testHub(hubUrl: string, token: string): Promise<HubCheck> {
  const origin = hubOrigin(hubUrl);
  if (!origin) return { ok: false, error: "Enter the hub's https address." };
  if (!token.startsWith("huba_")) return { ok: false, error: "Use an agent token (starts with huba_) with the cold-email scope." };
  const granted = await chrome.permissions.request({ origins: [`${origin}/*`] });
  if (!granted) return { ok: false, error: "Chrome needs permission to reach the hub." };
  return post(origin, token, []);
}
