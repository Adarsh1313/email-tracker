// Geometry helpers for the weekly chart. Pure.

/** Top of the y axis and its gridline values: 4 steps of 1, 2, 5 or 10 × a power of ten. */
export function yTicks(max: number): number[] {
  const steps = 4;
  const raw = Math.max(max, steps) / steps; // whole emails: never finer than 1
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * pow).find((s) => s >= raw) ?? raw;
  return Array.from({ length: steps + 1 }, (_, i) => i * step);
}

/** Which of `n` week labels to draw so they don't collide: every k-th, ending on the newest. */
export function labelEvery(n: number, maxLabels = 8): number {
  return Math.max(1, Math.ceil(n / maxLabels));
}

/** "2026-11-30" → "30 Nov". */
export function weekLabel(start: string): string {
  const [y, m, d] = start.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}
