# Decisions

The choices behind Email Tracker, one line each. The full grilling notes are in [docs/decisions.md](docs/decisions.md) and the specs in [docs/specs/](docs/specs/).

## Privacy

- **Recipient data stays in the browser, not on a server**, because the point is to learn who opened without handing over a contact list. The Worker holds only random tokens and open events.
- **The Worker never stores names, addresses, subjects or raw IPs**, only a salted IP hash, so a leaked database says nothing about who I wrote to.
- **Events are deleted after 90 days (configurable)**, because old opens have no use and shouldn't pile up.
- **Gmail access is read-only**, used only to find replies and bounces.

## Sending

- **A Chrome extension over a separate "send tracked" app**, because it works inside Gmail where I already write. Trade-off: desktop Chrome and Gmail on the web only.
- **Tracking is on by default, with a per-email toggle and a "never track" list**, so one-offs and sensitive recipients are easy to skip.
- **Fail open**, because a tracking failure must never stop an email going out. It shows a "not tracked" warning instead.
- **All Gmail selectors in one file**, because Gmail changes its markup without notice and the fix should be small.
- **Company, role and variant are tagged automatically and edited later**, instead of extra fields in compose.

## Reading opens

- **Classify opens by who fetched the image, not by timing alone.** Gmail's image proxy counts as human, scanners are automated, Apple preloads are uncertain, and my own views are "you".
- **My own view of the Sent copy is suppressed by the extension**, which is more accurate than a grace window.
- **A reply outranks an open, even if no open was recorded.** Status order: Bounced, Replied, Opened, Opened (uncertain), Not opened.
- **"Needs follow-up" means opened and no reply**, so nudges go to people who saw it.
- **Small samples are flagged on Stats**, because a rate over a handful of emails is noise.

## Hosting

- **A free `*.workers.dev` Worker and D1, not a server**, because it costs nothing and one person's traffic is tiny. Polling stays far under the free request limit.
- **No click tracking or link rewriting in v1**, because redirects on a shared workers.dev domain hurt spam scoring. Resumes stay plain attachments.
- **Deliverability is a warning panel, not a blocker**: bounce rate and Gmail open-rate drops are shown on Stats.
