// Mail sent outside Gmail's compose window (Claude through the Gmail connector) still carries our
// pixel. Gmail sync finds those sent messages and records them so the dashboard tracks them too.
import { addresses, header, textParts, type GmailMessage } from "./gmail-sync";
import { trackerTokenFromSrc } from "./pixel";
import { prefillTags } from "./tags";
import type { TrackedEmail } from "./types";

/** The tracker token in a sent message's HTML, or null when it was sent without our pixel. */
export function pixelTokenIn(msg: GmailMessage, host: string): string | null {
  for (const part of textParts(msg.payload)) {
    if (part.mimeType !== "text/html") continue;
    // The Gmail connector drops <img> tags, so the pixel can also be a CSS background image.
    const srcs = [
      ...[...part.text.matchAll(/<img\b[^>]*?\bsrc\s*=\s*["']([^"']+)["']/gi)].map((m) => m[1]),
      ...[...part.text.matchAll(/url\(\s*["']?([^"')\s]+)/gi)].map((m) => m[1]),
    ];
    for (const src of srcs) {
      const token = trackerTokenFromSrc(src.replace(/&amp;/g, "&"), host);
      if (token) return token;
    }
  }
  return null;
}

/**
 * A record for a sent message that carries our pixel and has none yet, else null.
 * `known` holds the tokens already recorded; the extension's own sends are in it.
 */
export function recordFromSentMessage(msg: GmailMessage, host: string, known: Set<string>): TrackedEmail | null {
  const token = pixelTokenIn(msg, host);
  if (!token || known.has(token)) return null;
  const to = addresses(header(msg, "To"));
  const subject = header(msg, "Subject");
  return {
    id: token,
    token,
    tracked: true,
    to,
    subject,
    sentAt: new Date(Number(msg.internalDate)).toISOString(),
    seedTest: false,
    threadId: msg.threadId,
    gmailMessageId: msg.id,
    ...prefillTags(to, subject),
  };
}
