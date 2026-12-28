# Direct reply push trial

The notifier still sends immediately. Each `push.reply_window` log entry describes one
window for an admitted, audible account alert. Count the alert once even if several
phones ring. Passive cards, badges, channels, Bot child work and decisions stay out.

Count `push.reply_admitted` once per alert. Compare each `window_ms` (15000,
30000 or 45000) separately with that same baseline. Allow 45 seconds plus query
time for windows to finish; a restart can lose timers. Never add the three groups.
Within each group:

- Estimate avoidable alerts per thousand with `1000 * sum(avoidable) / sum(eligible)`.
  Include `immediate` (no recent focused Desktop for that team and account).
- Report `sum(eligible) / admissions` for sample completeness, and
  `sum(covered) / sum(eligible)` for conclusive checks (`send` or `read`).
  Break out counts for `immediate` (no focus evidence), `unknown` (missing,
  conflicting or unavailable evidence) and `ineligible` (lost access, changed
  preference or no original ringing destination left). Keep all three in the
  denominator. A zero denominator means no estimate.
- Average `projected_delay_ms` over eligible alerts to estimate the added send wait.
  `confirmed_read_ms` is the time to a confirmed read observed by the deadline.
  Measuring the actual change in time to open requires a controlled delivery trial.

The window starts at the focus snapshot for an admitted alert. Deadlines are
inclusive: a receipt at 15000 ms qualifies for all three, at 30001 ms only for
45000, and at 45001 ms for none. A late timer never extends a deadline. An exact
receipt already present counts at zero. The latest marker must still cover the
reply at recheck. A cumulative marker alone is `unknown`, not proof that the
person saw each reply. A missing receipt with a valid lower marker projects `send`.

Focus is a visible, focused sidebar poll, not attention to a particular chat.
Each login can switch teams independently (up to 32 recent logins per account).
Closing, locking or suspending may leave a hint for **less than 9 seconds**.
Without a login or hint, no wait is projected. Redis, when configured, provides
one clock and expiring keys across replicas; otherwise signals are process-local
and suitable only for a single instance. There is one write per hint or exact
receipt (60 s retention), one focus lookup per admission and up to three receipt
and eligibility checks per focused alert. Original targets are matched by digest.
No account, team, session, token or message goes into the sample.

`read` confirms a client acknowledgement, not human attention. Opening the
immediate notification can itself produce that acknowledgement. Neither causal
savings nor additional opening time can be inferred from this observation.
