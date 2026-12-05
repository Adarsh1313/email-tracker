# Spec: Stats view

Status: ready-for-agent
Sources: grill on 2026-12-05. Replaces `docs/specs/email-tracker.md` slice 9 (Stats view + headline strip) and absorbs part of slice 10 (Health view). Builds on the Job / General / Archived views and the `kind` field from `docs/specs/backlog-2026-12-05.md`, and on `design/DESIGN.md`.

## Problem Statement

The dashboard tells me what happened to each email but not what works. I can't see whether one subject line gets more opens than another, whether founders reply more than recruiters, or whether my week-on-week numbers are improving. Open rates are also misleading without knowing the recipient's mail provider: Gmail opens are reliable, Apple Mail and Outlook opens are not. And with the small numbers of a personal cold-email habit, a 100% rate from two sends looks like a signal when it's noise.

## Solution

A new **Stats** page beside Emails, reached by a top-level **Emails | Stats** switch. It shows:
- a headline strip (Sent · Open rate · Reply rate · Bounce rate) for the chosen range,
- breakdowns by variant, role and recipient mail provider as dense ledger rows with a thin inline bar,
- a weekly trend chart of sent, opened and replied,
- a small Deliverability note with the 7-day bounce warning and the Gmail open-drop warning.

Stats has its own **Job / General / All** control and a **7d / 30d / 90d / All** range. Groups with fewer than 10 emails are faded and marked "small sample". Mail provider comes from an MX lookup of the recipient's domain, done in the extension and cached.

## User Stories

1. As a sender, I want an Emails | Stats switch at the top of the dashboard, so that stats are one click away without leaving the page.
2. As a sender, I want a Job / General / All control on Stats (default Job), so that job outreach numbers aren't diluted by general outreach.
3. As a sender, I want archived emails included in stats, so that archiving tidies the list without rewriting history.
4. As a sender, I want range presets 7d / 30d / 90d / All (default 30d), so that I can compare recent work with my whole history.
5. As a sender, I want a headline strip (Sent · Open rate · Reply rate · Bounce rate) for the chosen range and kind, so that I get the summary at a glance.
6. As a sender, I want open and reply rate by variant (top 10 by sent count, the rest as "Other"), so that I can compare subject lines.
7. As a sender, I want open and reply rate by role (Founder / Hiring manager / Recruiter / Other / Untagged), so that I know who responds.
8. As a sender, I want open and reply rate by recipient mail provider (Gmail / Outlook / Apple / Other), so that I can discount providers where pixels are unreliable.
9. As a sender, I want a weekly chart of sent, opened and replied, so that I can see whether things are improving.
10. As a sender, I want groups with n < 10 shown faded with "n=7 · small sample", so that I don't over-read noise.
11. As a sender, I want the share of opens that are "uncertain" stated under the open rate, so that I know how much of it Apple-style preloads might be.
12. As a sender, I want a warning when my 7-day bounce rate is above 3%, so that I catch bad address guesses.
13. As a sender, I want a warning when my Gmail-recipient open rate in the last 7 days falls below half of the previous 2 weeks' rate, so that I spot possible spam placement.
14. As a sender, I want an empty state on Stats when the range has no emails, so that a blank page isn't confusing.
15. As a sender, I want provider looked up once per domain and remembered, so that stats don't wait on the network and my recipients' domains go out as rarely as possible.

## Implementation Decisions

### Counting rules (pure core, tested)
- **Unit:** one `TrackedEmail` = one email, however many recipients. Each "Send separately" copy is its own email.
- **Excluded everywhere:** `seedTest: true`.
- **Kind filter:** Job = `kind` missing or `"job"`; General = `"general"`; All = both. Archived emails are included.
- **Range:** by `sentAt`, relative to now. All = no lower bound.
- **Open rate** = tracked emails with status opened, opened (uncertain) or replied (a reply counts as an open, as in `deriveStatus`) ÷ tracked, non-bounced emails. Uses the same `deriveStatus` and overrides as the Emails view, so "That was me" corrections carry through.
- **Uncertain share** = opened (uncertain) ÷ all opened (the same set as the open-rate numerator), shown as a footnote ("18% uncertain").
- **Reply rate** = replied ÷ non-bounced emails, tracked or not.
- **Bounce rate** = bounced ÷ all emails.
- An empty denominator shows "—", not 0%.
- **Small sample:** a group whose rate denominator is < 10 is flagged. Its rate still shows.
- **Variants:** grouped by the stored `variant` string exactly (empty = "No variant"). Top 10 by email count; the rest merge into "Other".
- **Roles:** `RoleType` values; `""` shows as "Untagged".
- **Weeks:** ISO weeks (Monday start, local time), by `sentAt`. Each week counts sent, opened and replied (whenever the reply came, it counts in the week the email was sent).
- **Deliverability warnings:**
  - Bounce: bounced ÷ emails in the last 7 days > 3%, and at least 10 emails in that window.
  - Gmail open drop: open rate of Gmail-provider emails sent in the last 7 days < 50% of the rate for days 8–21, with both windows having at least 10 tracked Gmail emails. Below that, the note says "Not enough Gmail sends to judge".
  - These ignore the range control. They also ignore the kind control: deliverability is about the sending account, not the kind of outreach.

A single pure module (e.g. `core/stats.ts`) takes rows + provider map + now + range + kind and returns the strip, the three breakdowns, the weeks and the warnings. This is the test seam: one hand-counted fixture of 15+ emails covering every rule above.

### Mail provider lookup
- On send, the background looks up the recipient's domain via DNS-over-HTTPS: `https://cloudflare-dns.com/dns-query?name=<domain>&type=MX` with `accept: application/dns-json`. Only the domain is sent, never the address. Nothing goes through the Worker.
- MX host → provider, as a pure tested function:
  - `*.google.com` / `*.googlemail.com` → Gmail (covers Google Workspace),
  - `*.outlook.com` / `*.protection.outlook.com` → Outlook (covers Microsoft 365),
  - `*.icloud.com` / `*.me.com` / `*.mac.com` → Apple,
  - anything else, no MX, or a failed lookup → Other.
- Cache per domain in IndexedDB (a new `providers` store: domain → provider + checkedAt). No expiry in v1.
- A multi-recipient email takes the first recipient's domain.
- Backfill: when the Stats page opens, any domain in the stored emails with no cache entry is looked up, a few at a time. Until it resolves, the email counts under "Other", and a quiet "Checking mail providers…" line shows.
- Lookup failure never blocks a send (fail open). The send-time lookup runs after the email is recorded.
- Manifest adds `https://cloudflare-dns.com/*` to `host_permissions`.
- The never-track list still applies: never-tracked domains are not looked up.

### Dashboard
- Top-level switch **Emails | Stats** above the existing view tabs, using the sliding inverted-chip segmented control. The Job / General / Archived tabs and the status chips belong to Emails only.
- Stats page, top to bottom:
  1. Controls row: Job / General / All segmented, then 7d / 30d / 90d / All segmented.
  2. Headline strip: four serif numbers with small labels, plus the uncertain-share footnote under Open rate.
  3. Deliverability note: one line when everything is fine ("Bounces 1% this week · Gmail opens steady"), a health card in warning state when a rule trips.
  4. Weekly trend chart.
  5. Three breakdown tables: Variant, Role, Provider. Columns: group · n · open rate · reply rate, each rate with a thin inline bar. Sorted by n, descending. The Provider table carries the caveat "Opens are reliable for Gmail, unreliable for Apple and Outlook".
- Chart: sent bars in ink; opened and replied in their status inks (green, indigo). Numbers stay ink, with no trend arrows and no red/green deltas (DESIGN.md anti-slop list). Check it against the dataviz skill when building.
- Controls and the page are remembered across visits (same mechanism as the column choices).
- No motion on load. Segmented changes and the tab content swap use the existing DESIGN.md motion tokens. Inline bars don't animate.

### Design
- No full `/design-grill`. DESIGN.md already covers the headline strip, the health card, segmented controls and the chart ink rule. The first UI slice adds a short "Stats" section to DESIGN.md (breakdown row, inline bar, small-sample style, chart) and resolves the open question on Stats charts.
- Tokens only; no new colours. The small-sample fade uses an existing muted ink token.

## Testing Decisions

- **Stats core:** Vitest, pure functions, a hand-counted fixture of 15+ emails mixing kinds, roles, variants, providers, seed tests, archived, untracked, bounced, uncertain opens and overrides. Assert the strip, every breakdown row (including "Other" variants and "Untagged"), the weeks, small-sample flags, "—" for empty denominators and both warnings at and around their thresholds.
- **Provider mapping:** a table of real MX hosts → provider, plus empty and malformed answers.
- **DoH call and cache:** a test with a stubbed `fetch` checking only the domain is sent, the cache is hit second time round, and a failure yields "Other" without throwing.
- **Not automated:** the Stats page UI. Check it in the dashboard preview with demo data (`src/demo.ts` gains providers and enough emails for both warnings to trip).

## Out of Scope

- Seed tests: marking seed sends, recording placement (Inbox / Promotions / Spam / Missing), and the reminder to run one on a new variant. Moved to the backlog. The existing `seedTest` flag stays and is still excluded from stats.
- A stale "ignored or filtered" list: the Emails view's "Needs follow-up" filter covers it.
- A separate Health view.
- Custom date ranges, statistical significance tests, per-recipient stats in group emails.
- Sending stats to the Inspiration hub.
- Re-checking cached providers (domains rarely switch provider).

## Further Notes

- Volumes are small (a personal job search), so the n < 10 flag will be common at first. That is intended.
- `docs/specs/email-tracker.md` slices 9 and 10 should point here once this spec ships.

## Progress

- [x] 1. Stats core: `core/stats.ts` with counting rules, breakdowns, weeks, small-sample flags and both warnings; hand-counted fixture tests
- [x] 2. Provider lookup: MX → provider mapping, DoH client with IndexedDB `providers` cache, send-time lookup, Stats-open backfill, manifest host permission; tests (the backfill function is in; the Stats page calls it in slice 4)
- [x] 3. DESIGN.md Stats section (breakdown row, inline bar, small-sample style, chart; checked with the dataviz skill) and demo data for Stats
- [x] 4. Stats page: Emails | Stats switch, kind and range controls (remembered), headline strip, breakdown tables, empty state
- [ ] 5. Weekly trend chart and the Deliverability note / health card
- [ ] 6. Point `email-tracker.md` slices 9–10 at this spec; move seed tests to the backlog; manual check in the preview
