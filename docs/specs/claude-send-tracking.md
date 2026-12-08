# Track emails Claude sends

Mail Claude sends through the Gmail connector skips the extension, so it has no pixel and no dashboard record. This adds both without giving Claude the Worker secret.

## Decisions
- **Pixel:** a CSS background image, because the Gmail connector strips <img> tags (found in testing). `node scripts/track-html.mjs body.html [--sent-at ISO]` registers a token with the Worker (secret read from `worker/.dev.vars`, never printed) and prints the HTML with the pixel added. Claude sends that HTML with the connector's `send_message`.
- **Record:** Gmail sync (`importOutsideSends`) scans `in:sent newer_than:3d`, finds our pixel in the HTML, and creates the record (to, subject, time, thread). Messages already checked are remembered; the extension's own sends are skipped by token.
- **Privacy:** the Worker still stores only tokens and opens. Recipient data comes from Gmail into the browser.
- **Fail open:** if the script cannot register a token it exits non-zero; Claude tells the user and sends untracked only if they agree.
- **Scheduling:** the Gmail connector has no send-later. Claude registers the token with `--sent-at` set to the planned time, then a scheduled task sends the same HTML at that time. Gmail's own Schedule send stays tracked by the extension.
- **Needs:** Gmail connected in the extension (read-only), `worker/.dev.vars`, and the workers.dev host in `TRACKER_HOST` or `scripts/.tracker-host`.
- **Limits:** opens on your own Sent copy count unless the extension sees you view it in Gmail; sync runs on the extension's schedule, so the record appears after the next sync.

## How Claude sends a tracked email
1. Write the body as HTML to a scratch file.
2. `node scripts/track-html.mjs <file> > tracked.html` (add `--sent-at` for a later send).
3. `send_message` with `tracked.html` as the HTML body.
4. The dashboard shows it after the next Gmail sync.

## Progress
- [x] Earlier-opens flag on the "N earlier" toggle
- [x] `scripts/track-html.mjs` + `withPixel`/`newToken` helpers
- [x] `core/imported-sends.ts` with tests
- [x] `importOutsideSends` in Gmail sync
- [ ] Live check: send one tracked test email to yourself and confirm it appears and records an open
