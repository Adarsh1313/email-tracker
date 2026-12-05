import { describe, expect, it } from "vitest";
import { providerFromDnsAnswer, providerFromMxHost } from "../../src/core/provider";

describe("providerFromMxHost", () => {
  it.each([
    ["aspmx.l.google.com.", "gmail"],
    ["alt1.aspmx.l.google.com", "gmail"],
    ["smtp.google.com", "gmail"],
    ["gmail-smtp-in.l.google.com", "gmail"],
    ["mx.googlemail.com", "gmail"],
    ["acme-io.mail.protection.outlook.com.", "outlook"],
    ["acme-com.mail.eo.outlook.com", "outlook"],
    ["mx01.mail.icloud.com.", "apple"],
    ["mx1.me.com", "apple"],
    ["mx1.mac.com", "apple"],
    ["mx.zoho.com.", "other"],
    ["mail.protonmail.ch", "other"],
    ["notgoogle.com", "other"], // suffix must be a whole label
    ["google.com.evil.io", "other"],
    ["", "other"],
  ])("%s → %s", (host, provider) => {
    expect(providerFromMxHost(host)).toBe(provider);
  });
});

describe("providerFromDnsAnswer", () => {
  const mx = (...data: string[]) => ({ Status: 0, Answer: data.map((d) => ({ name: "x.", type: 15, TTL: 300, data: d })) });

  it("reads Google Workspace and Microsoft 365", () => {
    expect(providerFromDnsAnswer(mx("1 aspmx.l.google.com.", "5 alt1.aspmx.l.google.com."))).toBe("gmail");
    expect(providerFromDnsAnswer(mx("0 acme.mail.protection.outlook.com."))).toBe("outlook");
  });

  it("the lowest preference wins, whatever the order", () => {
    expect(providerFromDnsAnswer(mx("20 mx.zoho.com.", "10 mx01.mail.icloud.com."))).toBe("apple");
  });

  it("no MX, an error status, junk or null is other", () => {
    expect(providerFromDnsAnswer({ Status: 0 })).toBe("other");
    expect(providerFromDnsAnswer({ Status: 3, Authority: [] })).toBe("other");
    expect(providerFromDnsAnswer({ Answer: [] })).toBe("other");
    expect(providerFromDnsAnswer({ Answer: [{ type: 5, data: "cname.example.com." }] })).toBe("other"); // not MX
    expect(providerFromDnsAnswer({ Answer: [{ type: 15, data: "nonsense" }] })).toBe("other");
    expect(providerFromDnsAnswer({ Answer: "x" })).toBe("other");
    expect(providerFromDnsAnswer(null)).toBe("other");
    expect(providerFromDnsAnswer(undefined)).toBe("other");
  });
});
