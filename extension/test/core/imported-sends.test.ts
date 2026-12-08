import { describe, expect, it } from "vitest";
import type { GmailMessage } from "../../src/core/gmail-sync";
import { pixelTokenIn, recordFromSentMessage } from "../../src/core/imported-sends";

const HOST = "tracker.me.workers.dev";
const TOKEN = "AbCdEfGhIjKlMnOpQrStUv";
const b64 = (s: string) => btoa(s).replace(/\+/g, "-").replace(/\//g, "_");

function msg(html: string, id = "m1"): GmailMessage {
  return {
    id,
    threadId: "t1",
    internalDate: String(Date.parse("2026-12-08T10:00:00Z")),
    payload: {
      mimeType: "multipart/alternative",
      headers: [{ name: "To", value: "Priya <priya@acme.io>" }, { name: "Subject", value: "Hello" }],
      parts: [{ mimeType: "text/html", body: { size: html.length, data: b64(html) } }],
    },
  };
}
const pixel = `<img src="https://${HOST}/p/${TOKEN}.gif" width="1" height="1">`;

describe("pixelTokenIn", () => {
  it("finds the token in a sent HTML body", () => expect(pixelTokenIn(msg(`<p>Hi</p>${pixel}`), HOST)).toBe(TOKEN));
  it("finds a CSS background pixel", () => {
    const bg = `<div style="width:1px;height:1px;background-image:url('https://${HOST}/p/${TOKEN}.gif')"></div>`;
    expect(pixelTokenIn(msg(`<p>Hi</p>${bg}`), HOST)).toBe(TOKEN);
  });
  it("is null without our pixel", () => {
    expect(pixelTokenIn(msg("<p>Hi</p>"), HOST)).toBeNull();
    expect(pixelTokenIn(msg(pixel), "other.workers.dev")).toBeNull();
  });
});

describe("recordFromSentMessage", () => {
  it("builds a tracked record from the message", () => {
    const r = recordFromSentMessage(msg(pixel), HOST, new Set())!;
    expect(r).toMatchObject({ id: TOKEN, token: TOKEN, tracked: true, to: ["priya@acme.io"], subject: "Hello", threadId: "t1", gmailMessageId: "m1", sentAt: "2026-12-08T10:00:00.000Z" });
  });
  it("skips a token that already has a record", () => {
    expect(recordFromSentMessage(msg(pixel), HOST, new Set([TOKEN]))).toBeNull();
  });
});
