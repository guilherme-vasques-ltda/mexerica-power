# @mexerica/notice-rule

Whether a notice may ring now (MEP-1773). Pure TypeScript with no Node or browser API, so the
server and the Desktop import the same file. A new reason to hold a notice grows
`mayNotifyNow`; no surface writes its own check.

- `mayNotifyNow({ kind, silencedUntil, now })` answers whether a notice of that `kind` may ring.
  A Bot waiting for the person (`needs_you`) and account security (`security`) always may.
- `activeSilence(value, now)` reads a saved silence: an ISO date, `manual` (until the person
  turns it off) or `null`. A date that passed, cannot be read or is more than 25 hours away
  counts as off, so a wrong clock never mutes everything.
- `silenceEnd(choice, now, timeZone)` turns what the person picked into the value to save.

A held notice is only not announced: it stays in the Inbox, still counts as unread, and is not
announced later.
