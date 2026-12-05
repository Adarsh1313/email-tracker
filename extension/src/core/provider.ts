// Mail provider from a recipient domain's MX records. Pure: no Chrome, DOM or network.
import type { Provider } from "./stats";

const SUFFIXES: [Provider, string[]][] = [
  ["gmail", ["google.com", "googlemail.com"]], // also Google Workspace
  ["outlook", ["outlook.com"]], // also Microsoft 365 (*.protection.outlook.com)
  ["apple", ["icloud.com", "me.com", "mac.com"]],
];

/** "aspmx.l.google.com." → gmail. Anything unknown or empty is "other". */
export function providerFromMxHost(host: string): Provider {
  const h = host.trim().toLowerCase().replace(/\.$/, "");
  for (const [provider, suffixes] of SUFFIXES) {
    if (suffixes.some((s) => h === s || h.endsWith(`.${s}`))) return provider;
  }
  return "other";
}

/**
 * Provider from a DNS-over-HTTPS JSON answer (type MX). The lowest-preference
 * record decides. No MX, an error status or a malformed answer is "other".
 */
export function providerFromDnsAnswer(json: unknown): Provider {
  const answers = (json as { Answer?: unknown } | null)?.Answer;
  if (!Array.isArray(answers)) return "other";
  const mx = answers
    .filter((a): a is { type: number; data: string } => !!a && a.type === 15 && typeof a.data === "string")
    .map((a) => {
      const [pref, host = ""] = a.data.trim().split(/\s+/);
      return { pref: Number(pref), host };
    })
    .filter((m) => Number.isFinite(m.pref) && m.host)
    .sort((x, y) => x.pref - y.pref);
  return mx.length ? providerFromMxHost(mx[0].host) : "other";
}
