// Mail provider lookup: recipient domain → Gmail / Outlook / Apple / Other via an MX
// query to Cloudflare DNS-over-HTTPS. Only the domain is sent, never the address, and
// nothing goes through the Tracker Worker. Results are cached per domain, forever.
import { providerFromDnsAnswer } from "./core/provider";
import { recipientDomain, type Provider } from "./core/stats";
import { isNeverTrack } from "./core/tags";
import type { TrackedEmail } from "./core/types";
import { db, type ProviderEntry } from "./db";

const DOH_URL = "https://cloudflare-dns.com/dns-query";
const TIMEOUT_MS = 5000;
const CONCURRENCY = 4;

export interface ProviderDeps {
  fetch: typeof fetch;
  get(domain: string): Promise<ProviderEntry | undefined>;
  put(entry: ProviderEntry): Promise<void>;
  now(): number;
}

export const defaultDeps: ProviderDeps = {
  fetch: (input, init) => fetch(input, init),
  get: (d) => db.getProvider(d),
  put: (e) => db.putProvider(e),
  now: () => Date.now(),
};

/**
 * The provider for `domain`. Cached answers are used as they are. A failed lookup
 * (network, HTTP error, timeout) gives "other" and is not cached, so a later visit retries.
 * "No MX record" is a real answer and is cached.
 */
export async function resolveProvider(domain: string, deps: ProviderDeps = defaultDeps): Promise<Provider> {
  const d = domain.trim().toLowerCase();
  if (!d) return "other";
  try {
    const hit = await deps.get(d);
    if (hit) return hit.provider;
    const res = await deps.fetch(`${DOH_URL}?name=${encodeURIComponent(d)}&type=MX`, {
      headers: { accept: "application/dns-json" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) return "other";
    const provider = providerFromDnsAnswer(await res.json());
    await deps.put({ domain: d, provider, checkedAt: new Date(deps.now()).toISOString() });
    return provider;
  } catch {
    return "other";
  }
}

/** Domains worth looking up: real sends only, never the never-track list. */
export function domainsToLookUp(emails: TrackedEmail[], neverTrack: string[]): string[] {
  const out = new Set<string>();
  for (const e of emails) {
    const d = recipientDomain(e.to);
    if (d && !e.seedTest && !isNeverTrack(e.to.slice(0, 1), neverTrack)) out.add(d);
  }
  return [...out];
}

/** Looks up every domain that has no cache entry, a few at a time. `onResolved` fires as each one lands. */
export async function backfillProviders(
  domains: string[],
  deps: ProviderDeps = defaultDeps,
  onResolved: (domain: string, provider: Provider) => void = () => {},
): Promise<void> {
  const queue: string[] = [];
  for (const d of domains) if (!(await deps.get(d).catch(() => undefined))) queue.push(d);
  const worker = async () => {
    for (let d = queue.shift(); d !== undefined; d = queue.shift()) onResolved(d, await resolveProvider(d, deps));
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, queue.length) }, worker));
}

/** Cached domain → provider, for the Stats core. */
export async function cachedProviders(): Promise<Map<string, Provider>> {
  return new Map((await db.allProviders()).map((e) => [e.domain, e.provider]));
}
