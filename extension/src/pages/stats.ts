// Dashboard Stats page: controls, headline strip, breakdown tables. The numbers come
// from core/stats.ts; this file only draws them and remembers the controls.
import { computeStats, deliverabilityNote, formatRate, SMALL_SAMPLE, type KindFilter, type Provider, type RangeKey, type Stats, type StatGroup, type Week } from "../core/stats";
import type { EmailRow } from "../core/rows";
import { backfillProviders, cachedProviders, domainsToLookUp } from "../providers";
import { getSettings } from "../settings";
import { getStatsPrefs, saveStatsPrefs, type StatsPrefs } from "../stats-prefs";
import { placeIndicator } from "./indicator";
import { weekChartHTML, wireChartTooltip } from "./stats-chart";

const KINDS: [KindFilter, string][] = [["job", "Job"], ["general", "General"], ["all", "All"]];
const RANGES: [RangeKey, string][] = [["7d", "7d"], ["30d", "30d"], ["90d", "90d"], ["all", "All"]];

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

let prefs: StatsPrefs = { page: "emails", kind: "job", range: "30d" };
let providers = new Map<string, Provider>();
let getRows: () => EmailRow[] = () => [];
let checking = false;
let backfilled = new Set<string>();
let weeks: Week[] = [];
let lastChartHTML = "";

export const currentPrefs = () => prefs;

function rateCell(g: StatGroup, kind: "open" | "reply"): string {
  const r = g[kind];
  const pct = r.value === null ? 0 : Math.round(r.value * 100);
  const bar = r.value === null ? "" : `<span class="bar" data-kind="${kind}" aria-hidden="true"><i style="width:${pct}%"></i></span>`;
  return `<td class="rate"><span class="rate-value" title="${r.num} of ${r.den}">${formatRate(r)}</span>${bar}</td>`;
}

function tableHTML(title: string, groups: StatGroup[], note = ""): string {
  const body = groups
    .map((g) => {
      const n = g.small ? `n=${g.n} · small sample` : String(g.n);
      return `<tr${g.small ? ' class="is-small"' : ""}><th scope="row">${esc(g.label)}</th><td class="n">${n}</td>${rateCell(g, "open")}${rateCell(g, "reply")}</tr>`;
    })
    .join("");
  return `<section class="stats-table"><table class="breakdown" aria-label="${title}">
    <thead><tr><th scope="col">${title}</th><th scope="col">n</th><th scope="col">Open rate</th><th scope="col">Reply rate</th></tr></thead>
    <tbody>${body}</tbody></table>${note ? `<p class="caption faint">${note}</p>` : ""}</section>`;
}

function headlineHTML(s: Stats): string {
  const h = s.headline;
  const cell = (label: string, value: string, small: boolean, n: number, foot = "") => {
    const notes = [foot, small ? `n=${n} · small sample` : ""].filter(Boolean).join(" · ");
    return `<div class="headline-cell${small ? " is-small" : ""}"><div class="headline-value">${value}</div><div class="headline-label">${label}</div>${notes ? `<div class="caption faint">${notes}</div>` : ""}</div>`;
  };
  const openFoot = h.uncertainShare === null ? "" : `${Math.round(h.uncertainShare * 100)}% uncertain`;
  return [
    cell("Sent", String(h.sent), h.small.sent, h.sent),
    cell("Open rate", formatRate(h.open), h.small.open, h.open.den, openFoot),
    cell("Reply rate", formatRate(h.reply), h.small.reply, h.reply.den),
    cell("Bounce rate", formatRate(h.bounce), h.small.bounce, h.bounce.den),
  ].join("");
}

export function renderStats(): void {
  if (prefs.page !== "stats") return;
  const s = computeStats(getRows(), { now: Date.now(), range: prefs.range, kind: prefs.kind, providers });
  const empty = s.headline.sent === 0;
  $("statsEmpty").hidden = !empty;
  $("statsBody").hidden = empty;
  $("statsChecking").hidden = !checking;
  if (empty) return;
  $("statsHeadline").innerHTML = headlineHTML(s);
  const note = deliverabilityNote(s.warnings);
  $("statsNote").className = note.warn ? "health-card is-warning" : "deliverability caption";
  $("statsNote").innerHTML = note.warn
    ? `<svg class="icon" aria-hidden="true"><use href="#i-alert" /></svg><div><strong>Deliverability</strong>${note.lines.map((l) => `<p>${esc(l)}</p>`).join("")}</div>`
    : esc(note.summary);
  weeks = s.weeks;
  const chartHTML = weekChartHTML(s.weeks);
  if (chartHTML !== lastChartHTML) {
    lastChartHTML = chartHTML;
    $("statsChart").innerHTML = chartHTML;
  }
  $("statsTables").innerHTML =
    tableHTML("Variant", s.variants) +
    tableHTML("Role", s.roles) +
    tableHTML("Mail provider", s.providers, "Opens are reliable for Gmail, unreliable for Apple and Outlook.");
}

function renderControls(animate: boolean): void {
  for (const chip of $("statsKind").querySelectorAll<HTMLElement>(".chip")) chip.setAttribute("aria-checked", String(chip.dataset.value === prefs.kind));
  for (const chip of $("statsRange").querySelectorAll<HTMLElement>(".chip")) chip.setAttribute("aria-checked", String(chip.dataset.value === prefs.range));
  for (const g of [$("statsKind"), $("statsRange")]) placeIndicator(g, animate);
}

/** Looks up providers for domains not in the cache yet, a few at a time, redrawing as they land. */
async function backfill(): Promise<void> {
  const settings = await getSettings();
  providers = await cachedProviders();
  const missing = domainsToLookUp(getRows().map((r) => r.email), settings.neverTrack).filter((d) => !providers.has(d) && !backfilled.has(d));
  renderStats();
  if (!missing.length) return;
  missing.forEach((d) => backfilled.add(d)); // one attempt per page load; a failure retries next visit
  checking = true;
  renderStats();
  await backfillProviders(missing, undefined, (domain, provider) => {
    providers.set(domain, provider);
    renderStats();
  });
  checking = false;
  renderStats();
}

/** Called by the dashboard when the Stats page is shown or its data changed. */
export function refreshStats(): void {
  renderStats();
  void backfill().catch(() => {
    checking = false;
    renderStats();
  });
}

export function placeStatsIndicators(): void {
  renderControls(false);
}

export async function initStats(rowsOf: () => EmailRow[], onPage: (p: StatsPrefs["page"], animate: boolean) => void): Promise<void> {
  getRows = rowsOf;
  wireChartTooltip($("statsChart"), () => weeks);
  $("statsKind").insertAdjacentHTML("beforeend", KINDS.map(([v, l]) => `<button type="button" class="chip" role="radio" aria-checked="false" data-value="${v}">${l}</button>`).join(""));
  $("statsRange").insertAdjacentHTML("beforeend", RANGES.map(([v, l]) => `<button type="button" class="chip" role="radio" aria-checked="false" data-value="${v}">${l}</button>`).join(""));
  $("pageTabs").insertAdjacentHTML("beforeend", (["emails", "stats"] as const).map((p) => `<button type="button" class="chip" role="radio" aria-checked="false" data-value="${p}">${p === "emails" ? "Emails" : "Stats"}</button>`).join(""));

  const choose = (key: "kind" | "range") => (e: Event) => {
    const chip = (e.target as HTMLElement).closest<HTMLElement>(".chip");
    if (!chip) return;
    prefs = { ...prefs, [key]: chip.dataset.value } as StatsPrefs;
    void saveStatsPrefs(prefs);
    renderControls(true);
    renderStats();
  };
  $("statsKind").addEventListener("click", choose("kind"));
  $("statsRange").addEventListener("click", choose("range"));
  $("pageTabs").addEventListener("click", (e) => {
    const chip = (e.target as HTMLElement).closest<HTMLElement>(".chip");
    if (!chip || chip.dataset.value === prefs.page) return;
    prefs = { ...prefs, page: chip.dataset.value as StatsPrefs["page"] };
    void saveStatsPrefs(prefs);
    onPage(prefs.page, true);
  });

  prefs = await getStatsPrefs();
  onPage(prefs.page, false);
}
