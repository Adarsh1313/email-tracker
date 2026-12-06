# Email Tracker

*Private open tracking for Gmail cold email. Your recipient list never leaves your browser.*

> You send twenty careful emails to founders and recruiters. A week later you have no idea who read them, who ignored you, and who deserves one follow-up.

Email Tracker is a Chrome extension plus a tiny Cloudflare Worker that you own. It tells you who opened, who replied and who needs a nudge, without handing your contact list to anyone.

![The email list, one email's timeline, then the Stats page, all with demo data](docs/assets/tour.gif)

## Why I built it

I built it in the middle of a job search. Cold email only works if you know what happened next: did anyone open it, did anyone reply, which version of the pitch is landing.

Hosted trackers answer that by keeping your whole recipient list on their servers. That felt like a lot to give away just to learn who opened an email.

So the list stays in my browser. The only thing online is a pixel server I run myself, and it knows random tokens, not people.

## What it does

- **Tracks opens from Gmail.** The pixel is added when you press Send. If anything fails, the email still goes out and you see a "not tracked" warning.
- **Tells real opens from noise.** Each open is human, uncertain (Apple Mail preloads, Outlook proxies), automated (security scanners) or you.
- **Finds replies and bounces.** Optional, read-only Gmail access. A reply outranks an open, even if no open was recorded.
- **Points at follow-ups.** "Needs follow-up" lists emails that were opened and never answered. A Stats page shows open, reply and bounce rates, with a warning if deliverability slips.

## How it's built

TypeScript throughout. A Chrome MV3 extension, and a Cloudflare Worker with a D1 database.

- **Recipients stay local.** Names, addresses and subjects live in `chrome.storage` and IndexedDB. The Worker stores tokens and open events, never an address or a raw IP.
- **Fail open.** If the pixel or the Worker is down, the email still sends.
- **Gmail's markup is isolated.** Every selector lives in one file, so a Gmail change is a small fix.

Why each choice was made: [DECISIONS.md](DECISIONS.md).

## Run it yourself

You need Node.js, Chrome and a free [Cloudflare account](https://dash.cloudflare.com/sign-up).

```bash
git clone https://github.com/Adarsh1313/email-tracker.git
cd email-tracker
npm run setup
```

`npm run setup` installs dependencies, logs in to Cloudflare, creates the database, deploys the Worker with fresh secrets and builds the extension. It is safe to run again.

Then open `chrome://extensions`, turn on Developer mode, choose **Load unpacked** and pick `extension/dist`. In the extension's Settings, press **Send a test email**. Want to look around first? `npm run demo-data` loads fake emails into the dashboard.

Desktop Chrome and Gmail on the web only.

<details>
<summary><b>Privacy, limits and commands</b></summary>

### What lives where

| Where | What it holds |
|---|---|
| Your browser | Recipients, subjects, company and role tags, replies, bounces |
| Your Worker and D1 | Random tokens. Per open: time, user agent, network name, country, salted IP hash |
| Anywhere else | Nothing. No telemetry, no accounts, no hosted service |

Events are deleted after 90 days by default (configurable). Gmail access is read-only and used only for replies and bounces.

### Limits

- Apple Mail Privacy Protection preloads images, so some opens are not real. They show as "uncertain".
- Gmail's image proxy may cache the pixel, so the repeat-open count is a minimum. The first open is the reliable signal.
- Forwards can't be counted or attributed.
- Plain-text compose can't be tracked; you get a warning.
- "Separate" send (one draft per recipient) is experimental and loses attachments.

### Commands

| Where | Command |
|---|---|
| `worker/` | `npm test`, `npm run typecheck`, `npm run dev`, `npm run deploy` |
| `extension/` | `npm test`, `npm run typecheck`, `npm run dev` (rebuilds on save), `npm run build` |
| repo root | `npm run setup`, `npm run demo-data` |

More: [manual setup guide](docs/setup-guide.md) · [competitor notes](docs/research/competitors.md) · [specs](docs/specs/) · [design system](design/DESIGN.md)

</details>

## Where it's going

- Tracked links for a portfolio or resume, without redirects that hurt deliverability.
- Tagging which mail app opened each email.

---

The goal is simple: know who read my email, and keep everyone's address to myself.

MIT licensed.
