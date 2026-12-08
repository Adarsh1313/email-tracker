// Adds a tracking pixel to an email body so mail sent by Claude through the Gmail connector is tracked.
//   node scripts/track-html.mjs body.html [--sent-at 2026-12-10T09:00:00Z]
// Registers a new token with the Worker, then prints the HTML with the pixel added. The extension's
// Gmail sync imports the sent message into the dashboard. The secret stays in worker/.dev.vars.
// The Worker host comes from TRACKER_HOST or the first line of scripts/.tracker-host (gitignored).
import { existsSync, readFileSync } from "node:fs";
import { newToken, withPixel } from "./lib.mjs";

const args = process.argv.slice(2);
const at = args.indexOf("--sent-at");
const sentAt = at >= 0 ? args.splice(at, 2)[1] : new Date().toISOString();
const file = args[0];
const fail = (msg) => {
  console.error(msg);
  process.exit(1);
};
if (!file || !existsSync(file)) fail("Usage: node scripts/track-html.mjs <body.html> [--sent-at <ISO time>]");
if (Number.isNaN(Date.parse(sentAt))) fail(`--sent-at is not a date: ${sentAt}`);

const hostFile = new URL("./.tracker-host", import.meta.url);
const host = (process.env.TRACKER_HOST || (existsSync(hostFile) ? readFileSync(hostFile, "utf8").split("\n")[0] : ""))
  .trim().replace(/^https?:\/\//, "").replace(/\/+$/, "");
if (!host) fail("Set TRACKER_HOST, or put the workers.dev host in scripts/.tracker-host (shown in the extension's Settings).");

// The deployed Worker's secret: scripts/.tracker-secret (gitignored), else worker/.dev.vars (local dev only).
const secretFile = new URL("./.tracker-secret", import.meta.url);
const devVars = new URL("../worker/.dev.vars", import.meta.url);
const secret = existsSync(secretFile)
  ? readFileSync(secretFile, "utf8").split(/\r?\n/)[0].trim()
  : existsSync(devVars) ? readFileSync(devVars, "utf8").match(/^API_SECRET=(.+)$/m)?.[1].trim() : "";
if (!secret) fail("No API secret: put the deployed one (extension Settings) in scripts/.tracker-secret.");

const token = newToken();
const res = await fetch(`https://${host}/api/tokens`, {
  method: "POST",
  headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
  body: JSON.stringify({ token, sent_at: new Date(sentAt).toISOString() }),
}).catch((e) => fail(`Tracker unreachable: ${e.message}. Send without tracking or fix the Worker first.`));
if (!res.ok) fail(`Worker refused the token (${res.status}). Check the host and API_SECRET match the deployed Worker.`);

process.stdout.write(withPixel(readFileSync(file, "utf8"), host, token));
console.error(`Registered token ${token}`);
