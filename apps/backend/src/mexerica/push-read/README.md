# Direct reply push trial

The notifier still sends immediately. Each `push.reply_window` log entry describes one
window for an admitted, audible account alert. Count the alert once even if several
phones ring. Passive cards, badges, channels, Bot child work and decisions stay out.

Group by `window_ms` (15000, 30000 or 45000). Within each group:

- Estimate avoidable alerts per thousand with `1000 * sum(avoidable) / sum(eligible)`.
  Include `immediate` (no recent focused Desktop for that team and account).
- Average `projected_delay_ms` over eligible alerts to estimate the added send wait.
  `confirmed_read_ms` is the time to a confirmed read observed by the deadline.
  Measuring the actual change in time to open requires a controlled delivery trial.
- Track `unknown` and `ineligible` separately. Neither earns an avoided alert.
  A withdrawn destination or preference is independent of reading.

Only an accepted read of the exact sequence plus a still-valid server marker can
earn a `read`. Signals are short-lived and process-local. Requests split across
replicas can undercount reads and focus. An immediate alert can itself cause a
read, so these estimates do not establish that waiting would have prevented it.
No account, team, session, token or message goes into the sample.
