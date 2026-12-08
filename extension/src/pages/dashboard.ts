// Dashboard page: the Emails view (table, filters, detail panel, live updates).
import { loadDemoData } from "../demo";
import {
  exactTimeShort,
  filterConversations,
  gmailUrl,
  openCountLabel,
  repliedLine,
  openedBy,
  relativeTime,
  sortRows,
  defaultSortDir,
  inView,
  timelineOf,
  type EmailFilter,
  type SortDir,
  type SortKey,
  type StatusFilter,
  type View,
} from "../core/emails-view";
import { byRecipient, earlierEngagement, type Conversation } from "../core/groups";
import { buildRows, type EmailRow } from "../core/rows";
import type { EmailKind, RoleType, Status, TrackedEmail } from "../core/types";
import { getColumns, saveColumns, type ColumnPrefs } from "../columns";
import { db } from "../db";
import { getGmailState, type GmailState } from "../gmail";
import { send, type DataChanged } from "../messages";
import { getSettings } from "../settings";
import { placeIndicator } from "./indicator";
import { initStats, placeStatsIndicators, refreshStats } from "./stats";

type Mark = Status | "self";

const LABEL: Record<Mark, string> = {
  not_opened: "Not opened",
  opened: "Opened",
  opened_uncertain: "Opened (uncertain)",
  replied: "Replied",
  bounced: "Bounced",
  untracked: "Untracked",
  self: "Your own view",
};
const MARK: Record<Mark, string> = {
  not_opened: "m-check",
  opened: "m-double",
  opened_uncertain: "m-double",
  replied: "m-reply",
  bounced: "m-cross",
  untracked: "m-dash",
  self: "m-mirror",
};
const CHIPS: [StatusFilter, string][] = [
  ["all", "All"],
  ["follow_up", "Needs follow-up"],
  ["opened", "Opened"],
  ["replied", "Replied"],
  ["not_opened", "Not opened"],
  ["bounced", "Bounced"],
];
const VIEWS: [View, string][] = [
  ["job", "Job outreach"],
  ["general", "General"],
  ["archived", "Archived"],
];
/** Shown when a view has no emails at all (before any filter). */
const VIEW_EMPTY: Record<View, [string, string]> = {
  job: ["No job outreach here", "Emails you send show up here. Archived and General emails live in their own views."],
  general: ["No general outreach yet", "For an email that isn't about a job, open it and set Type to General under Tags."],
  archived: ["Nothing archived", "Archive an email to take it off your lists. Its opens and replies are kept here."],
};
const DEFAULT_FILTER: EmailFilter = { view: "job", status: "all", role: "any", rangeDays: null, search: "" };
const POLL_MS = 15_000;
const TOAST_MS = 6000;

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const tbody = $("rows");
const panel = $("panel");
const chips = $("statusChips");
const viewTabs = $("viewTabs");

let rows: EmailRow[] = [];
let page: "emails" | "stats" = "emails";
let followUpDays = 3;
let loaded = false;
let filter: EmailFilter = { ...DEFAULT_FILTER };
let sortKey: SortKey = "sent";
let sortDir: SortDir = defaultSortDir("sent");
let selectedId: string | null = null;
let lastStatus = new Map<string, Status>();
let loadSeq = 0;
let lastTableHTML = "";
/** Rows that changed recently, until when (ms): they keep the wash (and the landing stamp) across re-renders. */
const liveUntil = new Map<string, number>();
/** Conversations whose earlier emails are shown, by recipient key. */
const expanded = new Set<string>();
const landingUntil = new Map<string, number>();

const tokenMs = (name: string) => parseFloat(getComputedStyle(document.documentElement).getPropertyValue(name)) || 0;

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

function stamp(status: Mark, landing = false): string {
  return `<span class="stamp${landing ? " is-landing" : ""}" data-status="${status}" role="img" aria-label="${LABEL[status]}"><svg aria-hidden="true"><use href="#${MARK[status]}"/></svg></span>`;
}

function exactTime(iso: string): string {
  return new Date(iso).toLocaleString(undefined, {
    weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
  });
}

function timeHTML(iso: string | null): string {
  if (!iso) return '<span class="faint">—</span>';
  const now = Date.now();
  return `<time datetime="${esc(iso)}" title="${esc(exactTime(iso))}">${relativeTime(iso, now)}<small>${exactTimeShort(iso, now)}</small></time>`;
}

// ---------- Data ----------

async function load(): Promise<void> {
  // Loads overlap (sync, data-changed, saves); only the newest result is applied.
  const seq = ++loadSeq;
  const [emails, opens, selfViews, overrides, settings] = await Promise.all([
    db.allEmails(), db.allOpens(), db.allSelfViews(), db.overriddenOpenIds(), getSettings(),
  ]);
  if (seq !== loadSeq) return;
  followUpDays = settings.followUpDays;
  const next = buildRows(emails, opens, selfViews, undefined, overrides);
  if (loaded) {
    const now = Date.now();
    for (const r of next) {
      const prev = lastStatus.get(r.email.id);
      if (prev === r.status) continue;
      liveUntil.set(r.email.id, now + tokenMs("--duration-confirm"));
      if (prev !== undefined) landingUntil.set(r.email.id, now + tokenMs("--duration-bleed"));
    }
  }
  lastStatus = new Map(next.map((r) => [r.email.id, r.status]));
  rows = next;
  loaded = true;
  render();
}

// ---------- Table ----------

const conversationsIn = (view: View) => byRecipient(rows.filter((r) => inView(r.email, view)));

function renderChips(now: number, convs: Conversation[]): void {
  for (const chip of chips.querySelectorAll<HTMLButtonElement>(".chip")) {
    const status = chip.dataset.status as StatusFilter;
    chip.setAttribute("aria-checked", String(status === filter.status));
    chip.querySelector(".count")!.textContent = String(filterConversations(convs, { ...filter, status }, now, followUpDays).length);
  }
  // View counts ignore the other filters: they say how much lives in each list.
  for (const tab of viewTabs.querySelectorAll<HTMLButtonElement>(".chip")) {
    const view = tab.dataset.view as View;
    tab.setAttribute("aria-checked", String(view === filter.view));
    tab.querySelector(".count")!.textContent = String(conversationsIn(view).length);
  }
  // The first placement jumps; later filter changes slide.
  for (const group of [chips, viewTabs]) placeIndicator(group, group.querySelector<HTMLElement>(".indicator")!.style.width !== "");
}

const EARLIER_FLAG = { replied: "replied", opened: "opened", opened_uncertain: "maybe opened" } as const;

const isLive = (id: string, now: number) => (liveUntil.get(id) ?? 0) > now;
const isLanding = (id: string, now: number) => (landingUntil.get(id) ?? 0) > now;

/** "by priya@acme.io · 3 times" under Opened; earlier emails skip the "by", the conversation row already names them. */
function statusSubline(row: EmailRow, earlier = false): string {
  const parts = [earlier ? null : openedBy(row), repliedLine(row), openCountLabel(row.openCount)].filter(Boolean);
  return parts.length ? `<small>${esc(parts.join(" · "))}</small>` : "";
}

/** The toggle for earlier emails, left of the status stamp; a blank slot keeps single-email rows aligned with it. */
function toggleHTML(conv: Conversation): string {
  const earlier = conv.emails.length - 1;
  if (!earlier) return '<span class="earlier-toggle is-blank" aria-hidden="true"></span>';
  const open = expanded.has(conv.key);
  // Collapsed, a dot and the label say what the hidden emails hold, so an earlier reply or open is not missed.
  const hidden = open ? null : earlierEngagement(conv);
  const note = hidden ? `, ${EARLIER_FLAG[hidden]}` : "";
  const label = `${open ? "Hide" : "Show"} ${earlier} earlier email${earlier > 1 ? "s" : ""}${note}`;
  return `<button type="button" class="earlier-toggle${hidden ? " has-flag" : ""}" data-toggle="${esc(conv.key)}" aria-expanded="${open}" aria-label="${label}" title="${label}"><svg class="icon" aria-hidden="true"><use href="#i-chevron"/></svg></button>`;
}

/** The recipient cell; on an earlier email, its place in the conversation. */
function whoHTML(conv: Conversation, index: number): string {
  const { email } = conv.emails[index];
  if (index > 0) return `<td class="who is-earlier">Email ${conv.emails.length - index} of ${conv.emails.length}</td>`;
  return `<td class="who"><span class="who-name">${esc(email.to.join(", "))}</span><small>${esc(email.company)}</small></td>`;
}

function rowHTML(conv: Conversation, index: number, now: number): string {
  const row = conv.emails[index];
  const { email } = row;
  const id = esc(email.id);
  const landing = isLanding(email.id, now);
  // A conversation's rows read as one group: no rules inside it, only under its last row.
  const open = expanded.has(conv.key) && conv.emails.length > 1;
  const inGroup = open && index < conv.emails.length - 1;
  const classes = [isLive(email.id, now) && "is-live", index > 0 && "is-earlier", inGroup && "in-group"].filter(Boolean).join(" ");
  return `<tr data-id="${id}" tabindex="0" aria-selected="${email.id === selectedId}"${classes ? ` class="${classes}"` : ""}>
    <td><span class="status">${index === 0 ? toggleHTML(conv) : ""}${stamp(row.status, landing)}<span class="status-text"><span class="label">${LABEL[row.status]}</span>${statusSubline(row, index > 0)}</span></span></td>
    ${whoHTML(conv, index)}
    <td class="subject">${esc(email.subject || "(no subject)")}${email.seedTest ? '<span class="seed">Seed test</span>' : ""}</td>
    <td class="time">${timeHTML(email.sentAt)}</td>
    <td class="time">${timeHTML(row.firstOpenAt)}</td>
    <td class="time">${timeHTML(row.lastActivityAt)}</td>
    <td class="actions"><span class="row-flex">
      <a class="btn btn-icon" href="${esc(gmailUrl(email))}" target="_blank" rel="noopener" aria-label="Open in Gmail"><svg class="icon"><use href="#i-external"/></svg></a>
      <button type="button" class="btn btn-icon" data-archive aria-label="${email.archivedAt ? "Unarchive" : "Archive"}"><svg class="icon"><use href="#${email.archivedAt ? "i-unarchive" : "i-archive"}"/></svg></button>
      <button type="button" class="btn btn-icon" data-delete aria-label="Delete"><svg class="icon"><use href="#i-trash"/></svg></button>
    </span></td>
  </tr>`;
}

function render(): void {
  const now = Date.now();
  if (page === "stats") refreshStats();
  const convs = conversationsIn(filter.view);
  renderChips(now, convs);
  for (const th of table.querySelectorAll<HTMLElement>("th[data-sort]")) {
    if (th.dataset.sort === sortKey) th.setAttribute("aria-sort", sortDir === "asc" ? "ascending" : "descending");
    else th.removeAttribute("aria-sort");
  }
  // Sort conversations by their newest email; earlier emails follow it, newest first, when expanded.
  const byHead = new Map(filterConversations(convs, filter, now, followUpDays).map((c) => [c.emails[0], c]));
  const visible = sortRows([...byHead.keys()], sortKey, sortDir).map((head) => byHead.get(head)!);

  // Only touch the rows when they actually changed, so hover and running animations survive polls.
  const html = visible
    .flatMap((conv) => conv.emails.slice(0, expanded.has(conv.key) ? undefined : 1).map((_, i) => rowHTML(conv, i, now)))
    .join("");
  if (html !== lastTableHTML) {
    lastTableHTML = html;
    // Re-rendering replaces the rows; keep keyboard focus on the same email.
    const focusedId = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>("#rows tr")?.dataset.id;
    tbody.innerHTML = html;
    if (focusedId) rowElement(focusedId)?.focus();
  }
  for (const tr of tbody.querySelectorAll<HTMLElement>("tr.is-live")) {
    setTimeout(() => tr.classList.remove("is-live"), (liveUntil.get(tr.dataset.id!) ?? now) - now);
  }

  const inThisView = rows.some((r) => inView(r.email, filter.view));
  $("empty").hidden = rows.length > 0;
  $("emptyView").hidden = rows.length === 0 || inThisView;
  if (rows.length > 0 && !inThisView) [$("emptyViewTitle").textContent, $("emptyViewText").textContent] = VIEW_EMPTY[filter.view];
  $("noMatch").hidden = !inThisView || visible.length > 0;
  if (selectedId) fillPanel(false);
  for (const [id, until] of liveUntil) if (until <= now) liveUntil.delete(id);
  for (const [id, until] of landingUntil) if (until <= now) landingUntil.delete(id);
}

function renderSkeleton(): void {
  const cell = (size: string) => `<td><div class="skeleton ${size}"></div></td>`;
  tbody.innerHTML = Array.from({ length: 5 }, () =>
    `<tr class="is-skeleton" aria-hidden="true"><td><div class="skeleton square"></div></td>${cell("medium")}${cell("long")}${cell("short")}${cell("short")}${cell("short")}<td></td></tr>`,
  ).join("");
}

// ---------- Side panel ----------

function rowById(id: string): EmailRow | undefined {
  return rows.find((r) => r.email.id === id);
}

function rowElement(id: string): HTMLElement | null {
  return tbody.querySelector<HTMLElement>(`tr[data-id="${CSS.escape(id)}"]`);
}

function fillPanel(resetForm: boolean): void {
  const row = selectedId ? rowById(selectedId) : undefined;
  if (!row) return closePanel(false);
  const { email } = row;
  $("pCompany").textContent = email.company;
  $("pTo").textContent = email.to.join(", ");
  $("pSubject").textContent = email.subject || "(no subject)";
  const when = row.firstOpenAt ? ` · first opened ${relativeTime(row.firstOpenAt, Date.now())}` : "";
  $("pStatus").innerHTML = `${stamp(row.status, isLanding(email.id, Date.now()))}<span class="label">${LABEL[row.status]}${when}</span>`;
  $("pTimeline").innerHTML = timelineOf(row)
    .map((item) => {
      // Any open not already counted as me can be marked as mine (e.g. a phone-app read of my Sent copy).
      const mine =
        item.openId !== undefined && item.mark !== "self"
          ? `<button type="button" class="btn btn-ghost mine" data-open-id="${item.openId}">That was me</button>`
          : "<span></span>";
      return `<li>${stamp(item.mark)}<span${item.faded ? ' class="faded"' : ""}>${esc(item.label)}</span>${mine}${timeHTML(item.ts)}</li>`;
    })
    .join("");
  $("pArchive").querySelector("span")!.textContent = email.archivedAt ? "Unarchive" : "Archive";
  $("pArchive").querySelector("use")!.setAttribute("href", email.archivedAt ? "#i-unarchive" : "#i-archive");
  $<HTMLAnchorElement>("pGmail").href = gmailUrl(email);
  if (resetForm) {
    const form = $<HTMLFormElement>("tags");
    (form.elements.namedItem("kind") as HTMLSelectElement).value = email.kind ?? "job";
    (form.elements.namedItem("company") as HTMLInputElement).value = email.company;
    (form.elements.namedItem("role") as HTMLSelectElement).value = email.role;
    (form.elements.namedItem("variant") as HTMLInputElement).value = email.variant;
    $("saveTags").classList.remove("is-confirmed");
  }
}

function markSelected(): void {
  for (const tr of tbody.querySelectorAll<HTMLElement>("tr[data-id]")) {
    tr.setAttribute("aria-selected", String(tr.dataset.id === selectedId));
  }
}

function openPanel(id: string): void {
  const switching = selectedId !== id;
  selectedId = id;
  fillPanel(switching);
  markSelected();
  panel.classList.add("is-open");
  panel.setAttribute("aria-hidden", "false");
}

function closePanel(restoreFocus = true): void {
  const id = selectedId;
  selectedId = null;
  panel.classList.remove("is-open");
  panel.setAttribute("aria-hidden", "true");
  markSelected();
  if (restoreFocus && id) rowElement(id)?.focus();
}

let confirmTimer: ReturnType<typeof setTimeout> | undefined;

async function saveTags(event: SubmitEvent): Promise<void> {
  event.preventDefault();
  // Re-read the record: the background may have updated it since the last render.
  const email = selectedId ? await db.getEmail(selectedId) : undefined;
  if (!email) return;
  const data = new FormData(event.target as HTMLFormElement);
  const kind = String(data.get("kind") ?? "job") as EmailKind;
  await db.putEmail({
    ...email,
    kind,
    company: String(data.get("company") ?? "").trim(),
    role: String(data.get("role") ?? "") as RoleType,
    variant: String(data.get("variant") ?? "").trim(),
  });
  const button = $("saveTags");
  clearTimeout(confirmTimer);
  button.classList.remove("is-confirmed");
  void button.offsetWidth; // restart the confirm animation
  button.classList.add("is-confirmed");
  confirmTimer = setTimeout(() => button.classList.remove("is-confirmed"), tokenMs("--duration-confirm"));
  // A live email whose type changed now belongs to the other view.
  const moved = !email.archivedAt && (email.kind ?? "job") !== kind;
  if (moved) closePanel(false);
  await load();
  if (moved) toast(`Moved to ${kind === "general" ? "General" : "Job outreach"}.`);
}

// ---------- Delete with undo ----------

function toast(message: string, action?: { label: string; run: () => void }): void {
  const el = document.createElement("div");
  el.className = "toast";
  el.setAttribute("role", "status");
  el.append(message);
  let timer: ReturnType<typeof setTimeout>;
  const dismiss = () => {
    clearTimeout(timer);
    el.classList.remove("is-in");
    setTimeout(() => el.remove(), tokenMs("--duration-exit") + 50);
  };
  if (action) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "btn btn-ghost";
    button.textContent = action.label;
    button.addEventListener("click", () => {
      action.run();
      dismiss();
    });
    el.append(button);
  }
  $("toastHost").append(el);
  requestAnimationFrame(() => el.classList.add("is-in"));
  timer = setTimeout(dismiss, TOAST_MS);
}

async function deleteEmail(id: string): Promise<void> {
  const row = rowById(id);
  if (!row) return;
  const email: TrackedEmail = row.email;
  if (selectedId === id) closePanel(false);
  await db.deleteEmail(id);
  await load();
  toast(`Deleted the email to ${email.to[0] ?? "nobody"}.`, {
    label: "Undo",
    run: () => void db.putEmail(email).then(load),
  });
}

async function setArchived(id: string, archived: boolean): Promise<void> {
  // Re-read the record: the background may have updated it since the last render.
  const email = await db.getEmail(id);
  if (!email) return;
  const { archivedAt: _, ...rest } = email;
  await db.putEmail(archived ? { ...rest, archivedAt: new Date().toISOString() } : rest);
  // The email leaves the view it was in, so its panel goes too.
  if (selectedId === id) closePanel(false);
  await load();
  const home = email.kind === "general" ? "General" : "Job outreach";
  toast(archived ? `Archived the email to ${email.to[0] ?? "nobody"}.` : `Moved back to ${home}.`, {
    label: "Undo",
    run: () => void setArchived(id, !archived),
  });
}

async function markAsMe(openId: number): Promise<void> {
  await db.addOverride(openId);
  await load();
  toast("Marked that open as you.", { label: "Undo", run: () => void db.removeOverride(openId).then(load) });
}

// ---------- Sync ----------

let syncing = false;

function setBanner(html: string | null): void {
  $("banner").hidden = html === null;
  if (html !== null) $("bannerText").innerHTML = html;
}

/** Background checks stay quiet; only a click shows the busy button. */
async function sync(showBusy = false): Promise<void> {
  if (syncing) return;
  syncing = true;
  const button = $<HTMLButtonElement>("sync");
  const label = button.querySelector("span")!;
  const icon = button.querySelector("svg")!;
  const spinner = document.createElement("span");
  spinner.className = "spinner";
  if (showBusy) {
    button.disabled = true;
    icon.replaceWith(spinner);
    label.textContent = "Checking";
  }
  try {
    const settings = await getSettings();
    if (!settings.trackerHost || !settings.apiSecret) {
      setBanner('The tracker isn\'t set up, so new emails won\'t be tracked. Add the tracker host and API secret in <a href="settings.html">Settings</a>.');
    } else {
      const stored = await send<number | undefined>({ type: "sync-now" });
      if (stored === undefined) setBanner("Couldn't reach the tracker. Opens will update once it's back.");
      else {
        const gmail = await getGmailState();
        setBanner(
          gmail.status === "reconnect"
            ? 'Gmail access expired, so replies and bounces aren\'t being checked. <button type="button" class="link" data-action="gmail-connect">Reconnect Gmail</button>'
            : null,
        );
        $("syncNote").textContent = `Checked at ${new Date().toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}`;
      }
    }
  } catch {
    setBanner("Couldn't reach the extension's background worker. Reload the page.");
  } finally {
    if (showBusy) {
      spinner.replaceWith(icon);
      label.textContent = "Check now";
    }
    button.disabled = false;
    syncing = false;
  }
  await load();
}

// ---------- Wiring ----------

function syncControls(): void {
  $<HTMLInputElement>("search").value = filter.search;
  $<HTMLSelectElement>("role").value = filter.role;
  $<HTMLSelectElement>("range").value = filter.rangeDays === null ? "" : String(filter.rangeDays);
}

chips.insertAdjacentHTML(
  "beforeend",
  CHIPS.map(([status, label]) => `<button type="button" class="chip" role="radio" aria-checked="false" data-status="${status}">${label} <span class="count">0</span></button>`).join(""),
);
viewTabs.insertAdjacentHTML(
  "beforeend",
  VIEWS.map(([view, label]) => `<button type="button" class="chip" role="radio" aria-checked="false" data-view="${view}">${label} <span class="count">0</span></button>`).join(""),
);
viewTabs.addEventListener("click", (e) => {
  const tab = (e.target as HTMLElement).closest<HTMLElement>(".chip");
  if (!tab) return;
  filter.view = tab.dataset.view as View;
  render();
});
chips.addEventListener("click", (e) => {
  const chip = (e.target as HTMLElement).closest<HTMLElement>(".chip");
  if (!chip) return;
  filter.status = chip.dataset.status as StatusFilter;
  render();
});
$("search").addEventListener("input", (e) => {
  filter.search = (e.target as HTMLInputElement).value;
  render();
});
$("role").addEventListener("change", (e) => {
  filter.role = (e.target as HTMLSelectElement).value as RoleType | "any";
  render();
});
$("range").addEventListener("change", (e) => {
  const v = (e.target as HTMLSelectElement).value;
  filter.rangeDays = v ? Number(v) : null;
  render();
});
const table = document.querySelector<HTMLTableElement>(".ledger")!;
table.querySelector("thead")!.addEventListener("click", (e) => {
  const th = (e.target as HTMLElement).closest<HTMLElement>("th[data-sort]");
  if (!th) return;
  const key = th.dataset.sort as SortKey;
  // A second click on the same column flips the order.
  sortDir = key === sortKey ? (sortDir === "asc" ? "desc" : "asc") : defaultSortDir(key);
  sortKey = key;
  render();
});
$("clearFilters").addEventListener("click", () => {
  filter = { ...DEFAULT_FILTER, view: filter.view };
  syncControls();
  render();
});

tbody.addEventListener("click", (e) => {
  const target = e.target as HTMLElement;
  const tr = target.closest<HTMLElement>("tr[data-id]");
  const toggle = target.closest<HTMLElement>("[data-toggle]");
  if (toggle) {
    const key = toggle.dataset.toggle!;
    if (!expanded.delete(key)) expanded.add(key);
    render();
    tbody.querySelector<HTMLElement>(`[data-toggle="${CSS.escape(key)}"]`)?.focus();
    return;
  }
  if (!tr) return;
  if (target.closest("[data-delete]")) void deleteEmail(tr.dataset.id!);
  else if (target.closest("[data-archive]")) void setArchived(tr.dataset.id!, !rowById(tr.dataset.id!)?.email.archivedAt);
  else if (!target.closest(".actions")) openPanel(tr.dataset.id!);
});
tbody.addEventListener("keydown", (e) => {
  const tr = (e.target as HTMLElement).closest<HTMLElement>("tr[data-id]");
  if (tr && e.target === tr && (e.key === "Enter" || e.key === " ")) {
    e.preventDefault();
    openPanel(tr.dataset.id!);
  }
});
$("closePanel").addEventListener("click", () => closePanel());
$("pTimeline").addEventListener("click", (e) => {
  const button = (e.target as HTMLElement).closest<HTMLElement>("[data-open-id]");
  if (button) void markAsMe(Number(button.dataset.openId));
});
addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  if (columnsOpen()) {
    setColumnsMenu(false);
    $("columnsButton").focus();
  } else if (selectedId) closePanel();
});

// ---------- Columns ----------

let columns: ColumnPrefs;

function applyColumns(): void {
  for (const [key, on] of Object.entries(columns) as [keyof ColumnPrefs, boolean][]) {
    table.classList.toggle(`hide-${key}`, !on);
    $<HTMLInputElement>(`col-${key}`).checked = on;
  }
}

const columnsOpen = () => $("columnsButton").getAttribute("aria-expanded") === "true";

function setColumnsMenu(open: boolean): void {
  $("columnsButton").setAttribute("aria-expanded", String(open));
  $("columnsMenu").classList.toggle("is-open", open);
}

$("columnsButton").addEventListener("click", () => setColumnsMenu(!columnsOpen()));
$("columnsMenu").addEventListener("change", (e) => {
  const input = e.target as HTMLInputElement;
  const key = input.id.replace("col-", "") as keyof ColumnPrefs;
  columns = { ...columns, [key]: input.checked };
  applyColumns();
  void saveColumns(columns);
});
document.addEventListener("click", (e) => {
  if (columnsOpen() && !(e.target as HTMLElement).closest(".columns")) setColumnsMenu(false);
});
void getColumns().then((prefs) => {
  columns = prefs;
  applyColumns();
});

// The header sticks just under the filter band, whatever height the band wraps to.
new ResizeObserver(([entry]) => {
  document.documentElement.style.setProperty("--band-height", `${entry.borderBoxSize[0].blockSize}px`);
}).observe($("filterBand"));
$<HTMLFormElement>("tags").addEventListener("submit", (e) => void saveTags(e));
$("pArchive").addEventListener("click", () => {
  const row = selectedId ? rowById(selectedId) : undefined;
  if (row) void setArchived(row.email.id, !row.email.archivedAt);
});
$("pDelete").addEventListener("click", () => selectedId && void deleteEmail(selectedId));
$("sync").addEventListener("click", () => void sync(true));
$("bannerText").addEventListener("click", async (e) => {
  if (!(e.target as HTMLElement).closest('[data-action="gmail-connect"]')) return;
  if (await send<GmailState | undefined>({ type: "gmail-connect" })) void sync(true);
});

chrome.runtime.onMessage.addListener((msg: DataChanged | { type: string }) => {
  if (msg.type === "data-changed") void load();
});
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") void sync();
});
setInterval(() => {
  if (document.visibilityState === "visible") void sync();
}, POLL_MS);
const pageTabs = $("pageTabs");

/** Emails | Stats. The shown page fades in; the first placement and reduced-motion jump. */
function showPage(next: "emails" | "stats", animate: boolean): void {
  page = next;
  $("emailsPage").hidden = next !== "emails";
  $("statsPage").hidden = next !== "stats";
  for (const chip of pageTabs.querySelectorAll<HTMLElement>(".chip")) chip.setAttribute("aria-checked", String(chip.dataset.value === next));
  placeIndicator(pageTabs, animate);
  const shown = $(next === "emails" ? "emailsPage" : "statsPage");
  if (animate) {
    shown.classList.remove("is-swapping");
    void shown.offsetWidth; // restart the fade
    shown.classList.add("is-swapping");
  }
  if (next === "stats") {
    refreshStats();
    placeStatsIndicators();
  } else {
    [chips, viewTabs].forEach((g) => placeIndicator(g, false));
  }
}

const placeAll = () => {
  [chips, viewTabs, pageTabs].forEach((g) => placeIndicator(g, false));
  placeStatsIndicators();
};
addEventListener("resize", placeAll);
void document.fonts.ready.then(placeAll);

renderSkeleton();
void initStats(() => rows, showPage);
void loadDemoData()
  .then(() => load())
  .then(() => sync());
