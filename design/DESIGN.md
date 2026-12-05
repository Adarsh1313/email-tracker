# Email Tracker — design system

## What this is
The UI of a personal Chrome extension that tracks opens and replies to cold emails sent from Gmail.
Surfaces: the dashboard page (Emails, Stats, Health, Settings), plus two small pieces inside Gmail:
the compose tracking toggle and the "sent without tracking" toast.
One user, used daily. Mostly **read** (scan who opened, who to nudge), occasionally **operate**
(fix a tag, delete a test). Values live in `design/tokens.css`; the extension imports that file as is.

## Direction
**Quiet ledger.** A calm, paper-like ledger of sent mail where status ink is the only colour on the page.
Rows are lines in a book, separated by hairline rules. Nothing moves until something actually happens.

## Signature element: the ink stamp
Every email's status is a small stamped mark in its status ink, using read-receipt language:

| Status | Mark | Ink | Frame |
|---|---|---|---|
| Not opened (sent) | ✓ | `--ink-pending` | solid hairline |
| Opened | ✓✓ | `--ink-opened` | solid |
| Opened (uncertain) | ✓✓ | `--ink-uncertain` | dashed (doubt) |
| Replied | ↩ | `--ink-replied` | filled wash |
| Bounced | × | `--ink-bounced` | filled wash |
| Untracked | — | `--ink-faint` | dashed, faint |

When a status changes live, the new mark **stamps in**: it lands from slightly larger and transparent,
and a single ink-bleed ring spreads and fades behind it. That is the only expressive motion in the product.
The stamp always has a text label next to it or an accessible name; colour is never the only signal.

## Colour
- **Paper and ink.** Warm off-white paper, near-black warm ink. Dark mode is warm charcoal paper with cream ink.
  Neutrals are warm (yellow-brown cast), never blue-grey.
- **No brand accent.** Status inks are the only colour: green opened, indigo replied, ochre uncertain,
  brick bounced, graphite pending. Each has a `-wash` tint for filled stamps and soft backgrounds.
- **Active / selected = inverted ink chip.** Current tab, active filter and segmented choice are solid ink
  with paper-coloured text. One shared chip slides between items. A selected **row** uses `--selection-tint`
  instead (full inversion is too heavy on rows).
- Status inks never appear on buttons, links or chrome. Links are ink with an underline.
- Errors use `--ink-bounced`; warnings use `--ink-uncertain`. No other alert colours.

## Type
- `--font-serif` Newsreader for page titles, the headline numbers and empty-state headings only.
- `--font-sans` Inter Tight for everything else. Tabular figures (`--numeric`) for times, counts and rates.
- Scale: caption 12 · label 13 · body 14 · title 22 (serif) · display 34 (serif numbers).
- Weights: 400 body, 500 labels and emphasis, 600 only for the inverted chip and column headers.
- Sentence case everywhere, including buttons and headers. No all-caps except the tiny column-header style
  (`--text-overline`, tracked).
- Fonts are OFL-licensed and must be bundled in the extension (no remote font loading in production).

## Shape and space
- 4px base spacing scale (`--space-*`). Rows are 40px (`--row-height`), compact but breathable.
- Hairline rules (`--hairline` in `--rule`) separate rows and sections. No zebra striping.
- Radius: `--radius-control` 6px (buttons, inputs, chips, stamps), `--radius-panel` 10px (cards, side panel, toast).
- Depth: flat by default. Only the side panel and toast cast `--shadow-float`. No glows, no glass.

## Components (v1)
Each has default, hover, pressed, focus, disabled and (where relevant) loading, empty and error states.
- **Buttons:** primary (ink fill), secondary (hairline outline), ghost (text only), icon button.
- **Tabs / segmented / filter chips:** inverted ink chip that slides.
- **Search input, select, text input** (inline tag editor).
- **Switch** (settings) and the **compose tracking toggle** (inside Gmail: an eye mark, on = ink, off = faint with a slash).
- **Headline strip:** four serif numbers (Sent · Open rate · Reply rate · Bounce rate) with small labels.
- **Emails table + row**, stamp, relative time with the exact time on hover, row hover actions.
- **Side panel:** timeline of events (sent, opens with classification, reply, bounce) + tag editor.
- **Toast, skeleton rows, empty state, error banner, health card** (ok / warning).

## Stats
The Stats page (Emails | Stats switch, then Job / General / All and 7d / 30d / 90d / All segmented controls) is a ledger too.
No cards. Counting rules are in `docs/specs/stats-view.md`.

- **Breakdown row:** the Emails row at `--row-height`, hairline rules, no zebra. Columns: group name (`--text-body`),
  n (`--numeric`, `--ink-muted`), open rate, reply rate. A rate is the percentage in `--numeric` plus an inline bar.
  Column headers use `--text-overline`. Sorted by n, descending; "Other" and "No variant" sit where their n puts them,
  except variant "Other", which is always last.
- **Inline bar:** 4px high, `--radius-control`, track `--paper-sunken`, fill `--ink-opened` (open rate) or
  `--ink-replied` (reply rate), width = the rate. The rate in text is the value; the bar only compares rows.
  Bars don't animate. An empty denominator shows "—" and no bar.
- **Small sample** (rate denominator under 10): the whole row drops to `--ink-faint` text with the bar at
  `--disabled-opacity`, and the n cell reads "n=7 · small sample". The rate still shows. No warning colour: it is
  doubt, not an error.
- **Headline strip:** the existing strip. Numbers stay `--ink`, no deltas or arrows. The open-rate footnote
  ("18% uncertain") is `--text-caption` in `--ink-muted`. Each of the four numbers is flagged on its own count
  (Sent on emails, each rate on its denominator): under 10, the number drops to `--ink-faint` and its caption adds
  "n=8 · small sample".
- **Deliverability note:** one line in `--ink-muted` when fine. When a rule trips it becomes the health card in
  warning state (`--ink-uncertain` on `--ink-uncertain-wash`, with a "!" mark and the sentence; never colour alone).
- **Weekly chart** (checked against the dataviz skill):
  - Form: grouped bars, three per ISO week (sent, opened, replied), one y-axis in emails. Not a line: weeks are
    counts of separate events, and bars read small numbers honestly.
  - Series order is fixed: sent `--ink`, opened `--ink-opened`, replied `--ink-replied`. The colours follow the
    status, never the rank. The three are separated by a 2px `--paper` gap and by position, since green and ink
    are close under tritanopia; a legend (always shown, three entries, each with its swatch) carries identity,
    and a screen-reader table of the same numbers sits under the chart.
  - Marks: bars 8px wide at most, 4px radius on the top end, anchored to the baseline. Gridlines are `--rule`
    hairlines, at most 4, with no axis line. Tick labels `--text-caption` `--ink-faint`; week labels are the
    Monday's day and month ("30 Nov"), thinned to avoid collisions. No value labels on bars; the tooltip on
    hover or focus gives the week's three numbers in `--paper-raised` with `--shadow-float`.
  - No trend line, no smoothing, no dual axis. Reply-rate or open-rate lines are not drawn: rates belong to the tables.
  - Palette check (validator, light and dark): contrast against paper passes 3:1 for all three; green/indigo
    separation passes (ΔE 18 deutan, 19.5 normal). The validator's lightness-band and chroma-floor checks fail by
    design, because ink is neutral and the status inks are muted. The ink-to-green tritan separation is under the
    floor, which is why the gap, the legend and the table are required here.
- **Motion:** none on load. The segmented controls and the tab content swap use the existing tokens. Bars and
  the chart do not animate.

## Voice
- Short, plain, sentence case. Facts first: "Opened 2h ago", "No reply yet", "Bounced: address not found".
- Name the thing, not the feeling. No exclamation marks, no "Oops", no "Awesome".
- Banned: crush, boost, supercharge, magic, seamless, unlock, hack, 🚀.
- Uncertainty is stated, not hidden: "Opened (uncertain): Apple Mail may preload images".

## Motion
Personality: calm and precise. my-motion defaults apply; this table is the full list of moments.

| Moment | What moves | Token |
|---|---|---|
| Button / chip / row hover | background and colour fade | `--duration-hover`, `--ease-colour` |
| Press | scale to `--press-scale` | `--duration-hover`, `--ease-out` |
| Tab / filter / segmented change | one inverted chip slides; labels crossfade | `--duration-move`, `--ease-out` |
| Tab content swap | content fades .4 → 1 | `--duration-swap` |
| Switch / compose toggle | knob glides, track fades; knob stretches on hold | `--duration-move` |
| Side panel open | fades in and rises from the right edge; contents follow 80ms later | `--duration-enter` |
| Side panel close | contents fade, panel leaves | `--duration-exit` |
| Toast | fades in, rises `--rise-distance`; leaves faster | `--duration-enter` / `--duration-exit` |
| **Stamp lands (signature)** | mark lands from `--stamp-from-scale`, ink ring spreads and fades | `--duration-stamp`, `--duration-bleed` |
| Live row update | row washes `--selection-tint`, then fades back | `--duration-confirm` |
| Inline tag saved | field swaps to a ✓ "Saved" confirm, reverts | `--duration-move`, `--duration-confirm` |
| Skeleton loading | slow shimmer (the only loop, only while loading) | `--duration-shimmer` |

Nothing animates on page load except skeletons. Typing, sorting and keyboard navigation have no motion.
Reduced motion: every duration becomes 0, things jump to their end state, and the shimmer stops.

## Anti-references
- Mailtrack / Mailsuite's mint-on-dark-green SaaS marketing look.
- Generic Tailwind admin dashboards: slate greys, blue primary buttons, KPI cards with coloured icons.
- Purple or blue gradients, glassmorphism, neon glows, confetti.
- LocalFlow's Graphite Capsule (graphite surfaces, white-means-active, capsule shapes).
- Gmail's Material look; this lives beside Gmail and shouldn't pretend to be part of it.

## Anti-slop watchlist
- A status chip with an icon in a pastel pill: use the stamp.
- Cards around everything: rows and hairlines are the structure.
- Coloured headline numbers or trend arrows in green and red: numbers stay ink.
- Emoji in UI copy, "✨" anything, gradient text.
- Drop shadows on rows or buttons; more than two radii.
- Animating every number or row on load.

## Open questions
- Fonts are loaded from Google Fonts in `system.html` only; bundle Newsreader and Inter Tight woff2 into
  the extension when building slice 7.
- Should the compose toggle show the eye icon, or a tiny stamp to echo the signature? Decide in the polish pass.
