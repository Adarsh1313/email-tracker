import "fake-indexeddb/auto";
import { describe, expect, it, vi } from "vitest";
import { backfillProviders, domainsToLookUp, resolveProvider, type ProviderDeps } from "../src/providers";
import { db, type ProviderEntry } from "../src/db";
import type { TrackedEmail } from "../src/core/types";

function deps(answer: unknown, over: Partial<ProviderDeps> = {}) {
  const cache = new Map<string, ProviderEntry>();
  const fetchMock = vi.fn(async () => new Response(JSON.stringify(answer), { status: 200 }));
  const d: ProviderDeps = {
    fetch: fetchMock as unknown as typeof fetch,
    get: async (k) => cache.get(k),
    put: async (e) => void cache.set(e.domain, e),
    now: () => Date.parse("2026-12-05T12:00:00Z"),
    ...over,
  };
  return { d, cache, fetchMock };
}

const GOOGLE = { Status: 0, Answer: [{ type: 15, data: "1 aspmx.l.google.com." }] };

describe("resolveProvider", () => {
  it("sends only the domain, with the DoH accept header", async () => {
    const { d, fetchMock } = deps(GOOGLE);
    expect(await resolveProvider("Acme.IO", d)).toBe("gmail");
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://cloudflare-dns.com/dns-query?name=acme.io&type=MX");
    expect(url).not.toMatch(/@/);
    expect((init.headers as Record<string, string>).accept).toBe("application/dns-json");
  });

  it("hits the cache the second time round", async () => {
    const { d, fetchMock, cache } = deps(GOOGLE);
    await resolveProvider("acme.io", d);
    expect(cache.get("acme.io")).toMatchObject({ provider: "gmail", checkedAt: "2026-12-05T12:00:00.000Z" });
    expect(await resolveProvider("acme.io", d)).toBe("gmail");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("no MX is a real answer: other, cached", async () => {
    const { d, cache } = deps({ Status: 0 });
    expect(await resolveProvider("nomx.dev", d)).toBe("other");
    expect(cache.has("nomx.dev")).toBe(true);
  });

  it("a failure gives other without throwing and is not cached", async () => {
    for (const fetchFn of [
      async () => { throw new Error("offline"); },
      async () => new Response("", { status: 503 }),
      async () => new Response("not json", { status: 200 }),
    ]) {
      const { d, cache } = deps(null, { fetch: fetchFn as unknown as typeof fetch });
      expect(await resolveProvider("acme.io", d)).toBe("other");
      expect(cache.size).toBe(0);
    }
  });

  it("a cache failure still never throws", async () => {
    const { d } = deps(GOOGLE, { get: async () => { throw new Error("idb"); } });
    expect(await resolveProvider("acme.io", d)).toBe("other");
  });
});

describe("domainsToLookUp / backfillProviders", () => {
  const email = (to: string, over: Partial<TrackedEmail> = {}): TrackedEmail => ({
    id: to, token: "t", tracked: true, to: [to], subject: "", sentAt: "", company: "", role: "", variant: "", seedTest: false, ...over,
  });

  it("skips seed tests, never-track domains and recipient-less emails; dedupes", () => {
    const list = [
      email("a@acme.io"), email("b@ACME.io"), email("c@other.com"),
      email("seed@seed.com", { seedTest: true }), email("x@private.org"), email("", { to: [] }),
    ];
    expect(domainsToLookUp(list, ["private.org"]).sort()).toEqual(["acme.io", "other.com"]);
  });

  it("looks up only domains with no cache entry", async () => {
    const { d, cache, fetchMock } = deps(GOOGLE);
    cache.set("known.com", { domain: "known.com", provider: "apple", checkedAt: "" });
    const seen: string[] = [];
    await backfillProviders(["known.com", "a.io", "b.io", "c.io", "d.io", "e.io"], d, (dom) => seen.push(dom));
    expect(fetchMock).toHaveBeenCalledTimes(5);
    expect(seen.sort()).toEqual(["a.io", "b.io", "c.io", "d.io", "e.io"]);
  });
});

describe("providers store", () => {
  it("round-trips an entry and clearAll wipes it", async () => {
    await db.putProvider({ domain: "acme.io", provider: "outlook", checkedAt: "2026-12-05T00:00:00Z" });
    expect((await db.getProvider("acme.io"))?.provider).toBe("outlook");
    expect(await db.allProviders()).toHaveLength(1);
    await db.clearAll();
    expect(await db.allProviders()).toHaveLength(0);
  });
});
