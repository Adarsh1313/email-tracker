// Weekly trend chart: grouped bars (sent, opened, replied) per ISO week, drawn as SVG.
// Series colours come from CSS classes (design tokens); geometry numbers live here.
import { labelEvery, weekLabel, yTicks } from "../core/chart";
import type { Week } from "../core/stats";

const W = 720;
const H = 220;
const PAD = { left: 32, right: 8, top: 8, bottom: 24 };
const BAR = 8; // bar width, the DESIGN.md maximum
const GAP = 2; // surface gap between the bars of a group
const SERIES = [
  ["sent", "Sent"],
  ["opened", "Opened"],
  ["replied", "Replied"],
] as const;

/** A bar with a rounded top end, anchored to the baseline. */
function barPath(x: number, base: number, h: number): string {
  const r = Math.min(BAR / 2, h);
  return `M${x} ${base}V${base - h + r}Q${x} ${base - h} ${x + r} ${base - h}H${x + BAR - r}Q${x + BAR} ${base - h} ${x + BAR} ${base - h + r}V${base}Z`;
}

export function weekChartHTML(weeks: Week[]): string {
  const max = Math.max(0, ...weeks.flatMap((w) => [w.sent, w.opened, w.replied]));
  const ticks = yTicks(max);
  const top = ticks[ticks.length - 1];
  const plotW = W - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;
  const base = PAD.top + plotH;
  const y = (v: number) => base - (v / top) * plotH;
  const slot = plotW / weeks.length;
  const groupW = SERIES.length * BAR + (SERIES.length - 1) * GAP;
  const every = labelEvery(weeks.length);

  const grid = ticks
    .map((t) => `<line class="grid" x1="${PAD.left}" x2="${W - PAD.right}" y1="${y(t)}" y2="${y(t)}"/><text class="tick" x="${PAD.left - 6}" y="${y(t) + 4}" text-anchor="end">${t}</text>`)
    .join("");

  const groups = weeks
    .map((w, i) => {
      const cx = PAD.left + slot * i + slot / 2;
      const x0 = cx - groupW / 2;
      const bars = SERIES.map(([key], s) => {
        const v = w[key];
        return v > 0 ? `<path class="bar-${key}" d="${barPath(x0 + s * (BAR + GAP), base, base - y(v))}"/>` : "";
      }).join("");
      const label = (weeks.length - 1 - i) % every === 0 ? `<text class="tick" x="${cx}" y="${H - 6}" text-anchor="middle">${weekLabel(w.start)}</text>` : "";
      const tip = `Week of ${weekLabel(w.start)}: ${w.sent} sent, ${w.opened} opened, ${w.replied} replied`;
      return `${bars}${label}<rect class="week-hit" x="${PAD.left + slot * i}" y="${PAD.top}" width="${slot}" height="${plotH}" tabindex="0" data-i="${i}" data-cx="${cx}" aria-label="${tip}"/>`;
    })
    .join("");

  const legend = SERIES.map(([key, label]) => `<li><span class="swatch swatch-${key}" aria-hidden="true"></span>${label}</li>`).join("");
  const rows = weeks.map((w) => `<tr><th scope="row">${weekLabel(w.start)}</th><td>${w.sent}</td><td>${w.opened}</td><td>${w.replied}</td></tr>`).join("");

  return `<ul class="legend">${legend}</ul>
    <div class="chart-wrap"><svg class="week-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Emails sent, opened and replied per week">${grid}${groups}</svg><div class="chart-tip" role="status" hidden></div></div>
    <table class="sr-only"><caption>Emails per week</caption><thead><tr><th scope="col">Week of</th><th scope="col">Sent</th><th scope="col">Opened</th><th scope="col">Replied</th></tr></thead><tbody>${rows}</tbody></table>`;
}

/** Shows the tooltip for the hovered or focused week. Call once on the chart's container. */
export function wireChartTooltip(container: HTMLElement, weeks: () => Week[]): void {
  const show = (target: Element | null) => {
    const tip = container.querySelector<HTMLElement>(".chart-tip");
    const hit = target?.closest<SVGElement>(".week-hit");
    if (!tip) return;
    if (!hit) {
      tip.hidden = true;
      return;
    }
    const w = weeks()[Number(hit.dataset.i)];
    if (!w) return;
    tip.innerHTML = `<strong>Week of ${weekLabel(w.start)}</strong><span>${w.sent} sent</span><span>${w.opened} opened</span><span>${w.replied} replied</span>`;
    tip.hidden = false;
    const svg = container.querySelector<SVGElement>("svg")!;
    const scale = svg.getBoundingClientRect().width / W;
    tip.style.left = `${Number(hit.dataset.cx) * scale}px`;
  };
  container.addEventListener("mouseover", (e) => show(e.target as Element));
  container.addEventListener("focusin", (e) => show(e.target as Element));
  container.addEventListener("mouseleave", () => show(null));
  container.addEventListener("focusout", () => show(null));
}
