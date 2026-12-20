# Personal tasks

My tasks is on by default for every signed-in member of a team;
`MEXERICA_PERSONAL_TASKS_ENABLED=false` turns it off, and a non-empty
`MEXERICA_PERSONAL_TASKS_PILOT` (comma-separated `teamId:userId` pairs) limits it to
those people. People and Notes follow the same pattern with
`MEXERICA_PERSONAL_PEOPLE_*` and `MEXERICA_PERSONAL_NOTES_*`. The backend accepts
version 1 requests only from an active human sign-in session with team
membership. The same gate serves the capability check, reads and writes. Team administrators have no
special access to another person's list. Desktop keeps its current server,
account and team together; the feature adds no local task cache or credential store.

MongoDB keeps one bounded document per server, signed-in user and team. Its
primary key includes the server's configured auth base URL; keep that URL stable
for an installation (changing it does not move the data). Each replacement
checks the previous document revision before atomically writing the new content
and its operation receipt. The online limits are 50 named lists, 500 tasks and
4,000 writes per private scope in the receipt window. The fingerprint uses the
server signing secret; rotating that secret can invalidate in-flight retries,
which should be reconciled by reloading. Operation IDs may be retried for 24
hours; expired requests are rejected, not replayed as new writes.
The server rechecks expiration after each read and before a transaction writes.

The pilot requires MongoDB with transactions. Writes check that the account
and team are still active and the person still belongs to the team, inside the
same transaction as the list update. The data eraser removes lists and receipts
for a deleted team or a due account; it also closes writes for a due account
before that account's identity is gone. Lists and notes are not included in the
team ZIP or its reconnect checklist.

The pilot does not queue edits offline. A missing write response can be retried
with the same operation from the open page. When a refresh fails temporarily,
the open page keeps its draft in memory for the same server, account and team,
marks the list as possibly out of date, and blocks writes until the next
successful refresh. An access denial or scope change clears the draft and list.
Before offering offline edits, add
an account-scoped, protected local store with a durable outbox; then verify
restart, lost responses, reconciliation, logout and missing system protection.
There are no agent, calendar, notification or external-account side effects.
