// Gmail adapter: every Gmail DOM selector lives here. Gmail changes its
// markup without notice; when tracking breaks, this is the file to fix.
// Selectors avoid localised text (aria-labels, tooltips) where possible.

const SEL = {
  /** Compose and reply bodies carry g_editable="true". */
  body: 'div[contenteditable="true"][g_editable="true"]',
  /** Send button (long-lived class names; tooltip as fallback). */
  send: 'div[role="button"].T-I.aoO, div[role="button"][data-tooltip^="Send"]',
  /** Arrow next to Send that opens "Schedule send". */
  moreSend: 'div[role="button"].T-I.hG',
  /** Schedule send dialog (verified Dec 2026). Preset rows carry the time in .Ay; "Pick date & time" is .AM. */
  scheduleDialog: 'div[role="dialog"].uW2Fw-bHo',
  schedulePreset: '[role="menuitem"].Az:not(.AM)',
  schedulePresetTime: ".Ay",
  /** The date picker's "Schedule send" button; its date and time are the dialog's two text inputs. */
  scheduleOk: 'button[data-mdc-dialog-action="ok"]',
  /** "Cancel send" on an open scheduled message (button in its "Send scheduled for…" banner), and in the toolbar (acts on checked rows or the open thread). Verified Dec 2026. */
  cancelInMessage: "div.bzc-Uw-LV-Zr button",
  cancelInToolbar: 'div[role="button"][act="320"]',
  /** One message in an open thread. */
  message: "div.adn",
  checkedRow: 'tr.zA:has([role="checkbox"][aria-checked="true"])',
  subjectInput: 'input[name="subjectbox"]',
  /** Hidden field in every compose's form, new or reopened from Drafts. */
  composeForm: 'input[name="composeid"]',
  /** Recipient chips in To/Cc/Bcc. */
  recipientChip: "[data-hovercard-id]",
  recipientInputs: 'input[name="to"], input[name="cc"], input[name="bcc"]',
  /** Subject heading of the open thread (for inline replies). */
  threadSubject: "h2.hP",
  /** Plain-text compose uses a textarea instead of the rich editor (unverified: check on a real compose). */
  plainTextBody: 'textarea[name="body"]',
  /** Rendered message bodies in an open thread (not compose). */
  messageBody: "div.a3s",
  /** Conversation list rows and their subject text (unverified: check on a real Sent list). */
  listRow: "tr.zA",
  listSubject: "span.bog",
  /** Recipient names in a Sent row carry the address in an email attribute (unverified). */
  listRecipient: "[email]",
} as const;

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;

export interface Compose {
  root: HTMLElement;
  body: HTMLElement;
  sendButton: HTMLElement;
}

/**
 * The smallest ancestor of a compose body that holds its Send button and its
 * compose form (To and subject). A draft reopened from Drafts nests Send in an
 * inner table without the header, so Send alone isn't enough.
 */
function composeRoot(body: HTMLElement): HTMLElement | null {
  let sendOnly: HTMLElement | null = null;
  for (let el = body.parentElement; el && el !== document.body; el = el.parentElement) {
    if (el.querySelectorAll(SEL.body).length > 1) break;
    if (!el.querySelector(SEL.send)) continue;
    if (el.querySelector(SEL.composeForm)) return el;
    sendOnly ??= el;
  }
  return sendOnly;
}

export function findComposes(): Compose[] {
  const out: Compose[] = [];
  for (const body of document.querySelectorAll<HTMLElement>(SEL.body)) {
    const root = composeRoot(body);
    const sendButton = root?.querySelector<HTMLElement>(SEL.send);
    if (root && sendButton) out.push({ root, body, sendButton });
  }
  return out;
}

export function composeForElement(el: Element | null): Compose | null {
  if (!el) return null;
  return findComposes().find((c) => c.root.contains(el)) ?? null;
}

export function isSendButton(el: Element | null): HTMLElement | null {
  return (el?.closest<HTMLElement>(SEL.send)) ?? null;
}

export function isMoreSendButton(el: Element | null): boolean {
  return !!el?.closest(SEL.moreSend);
}

/**
 * The control that commits a Schedule send (a preset row, or the date picker's
 * button) and the time it shows as text, or null when `el` is anything else.
 */
export function scheduleCommit(el: Element | null): { target: HTMLElement; timeText: string } | null {
  const dialog = el?.closest(SEL.scheduleDialog);
  if (!el || !dialog) return null;
  const preset = el.closest<HTMLElement>(SEL.schedulePreset);
  if (preset) return { target: preset, timeText: preset.querySelector(SEL.schedulePresetTime)?.textContent ?? "" };
  const ok = el.closest<HTMLElement>(SEL.scheduleOk);
  if (ok) {
    const [date, time] = [...dialog.querySelectorAll<HTMLInputElement>('input[type="text"]')].map((i) => i.value);
    return { target: ok, timeText: date && time ? `${date} ${time}` : "" };
  }
  return null;
}

/**
 * What a "Cancel send" click cancels: image sources of the scheduled messages
 * it applies to (their pixels name the tokens), and the subjects of checked
 * list rows (whose bodies aren't on the page). Null when `el` isn't one.
 */
export function cancelScheduled(el: Element | null): { srcs: string[]; subjects: string[] } | null {
  if (!el) return null;
  const imgSrcs = (root: ParentNode) =>
    [...root.querySelectorAll(`${SEL.messageBody} img`)].map((img) => img.getAttribute("src") ?? "");
  const inMessage = el.closest(SEL.cancelInMessage);
  if (inMessage) {
    const msg = inMessage.closest(SEL.message);
    return msg ? { srcs: imgSrcs(msg), subjects: [] } : null;
  }
  if (!el.closest(SEL.cancelInToolbar)) return null;
  const subjects = [...document.querySelectorAll(SEL.checkedRow)]
    .map((tr) => tr.querySelector(SEL.listSubject)?.textContent?.trim() ?? "")
    .filter(Boolean);
  return { srcs: subjects.length ? [] : imgSrcs(document), subjects };
}

/** Replays a click we held back on any element. */
export function replayClick(el: HTMLElement): void {
  const opts = { bubbles: true, cancelable: true, view: window };
  for (const type of ["mousedown", "mouseup", "click"]) el.dispatchEvent(new MouseEvent(type, opts));
}

export function recipients(compose: Compose): string[] {
  const found = new Set<string>();
  for (const chip of compose.root.querySelectorAll<HTMLElement>(SEL.recipientChip)) {
    const id = chip.getAttribute("data-hovercard-id") ?? "";
    if (id.includes("@")) found.add(id.toLowerCase());
  }
  for (const input of compose.root.querySelectorAll<HTMLInputElement>(SEL.recipientInputs)) {
    for (const m of input.value.match(EMAIL_RE) ?? []) found.add(m.toLowerCase());
  }
  return [...found];
}

export function subject(compose: Compose): string {
  const input = compose.root.querySelector<HTMLInputElement>(SEL.subjectInput);
  if (input?.value) return input.value;
  return document.querySelector(SEL.threadSubject)?.textContent?.trim() ?? "";
}

/** Removes our old pixels from the body, quoted text included. */
export function removePixels(compose: Compose, isOurs: (src: string) => boolean): void {
  for (const img of compose.body.querySelectorAll("img")) {
    if (isOurs(img.getAttribute("src") ?? "")) img.remove();
  }
}

export function appendPixel(compose: Compose, url: string): void {
  const img = document.createElement("img");
  img.src = url;
  img.width = 1;
  img.height = 1;
  img.alt = "";
  img.setAttribute("style", "display:block;border:0;width:1px;height:1px");
  compose.body.appendChild(img);
}

/** Replays a click on Send after we held it back. */
export function clickSend(compose: Compose): void {
  replayClick(compose.sendButton);
}

/** Image sources in rendered messages of the open thread (excludes compose bodies). */
export function threadImageSources(): string[] {
  const srcs: string[] = [];
  for (const body of document.querySelectorAll<HTMLElement>(SEL.messageBody)) {
    if (body.closest(SEL.body)) continue;
    for (const img of body.querySelectorAll("img")) srcs.push(img.getAttribute("src") ?? "");
  }
  return srcs;
}

/** Where to put our toggle: just after the Send button's group. */
export function toggleAnchor(compose: Compose): HTMLElement {
  return compose.sendButton.parentElement ?? compose.sendButton;
}

/** Composes in plain-text mode: the pixel can't be added, so these send untracked. */
export function plainTextComposes(): HTMLElement[] {
  const roots: HTMLElement[] = [];
  for (const area of document.querySelectorAll<HTMLTextAreaElement>(SEL.plainTextBody)) {
    for (let el = area.parentElement; el && el !== document.body; el = el.parentElement) {
      if (el.querySelector(SEL.send)) {
        roots.push(el);
        break;
      }
    }
  }
  return roots;
}

/** Where to put the plain-text banner: just after the Send button's group. */
export function bannerAnchor(root: HTMLElement): HTMLElement {
  const send = root.querySelector<HTMLElement>(SEL.send);
  return send?.parentElement ?? root;
}

/**
 * Rows of Gmail's Sent list with their subject text and the element a chip goes
 * after. Anything unexpected yields no rows (and so no chips), never an error.
 */
export function sentListRows(): { subject: string; anchor: HTMLElement; addresses: string[] }[] {
  try {
    if (!/^#sent/.test(location.hash)) return [];
    const rows: { subject: string; anchor: HTMLElement; addresses: string[] }[] = [];
    for (const tr of document.querySelectorAll<HTMLElement>(SEL.listRow)) {
      const anchor = tr.querySelector<HTMLElement>(SEL.listSubject);
      const subject = anchor?.textContent?.trim();
      if (!anchor || !subject) continue;
      const addresses = [...tr.querySelectorAll<HTMLElement>(SEL.listRecipient)].map((el) => el.getAttribute("email") ?? "").filter((a) => a.includes("@"));
      rows.push({ subject, anchor, addresses });
    }
    return rows;
  } catch {
    return [];
  }
}

/** Plain text of a compose body, without our pixel or other images. */
export function bodyText(compose: Compose): string {
  return compose.body.innerText.trim();
}
