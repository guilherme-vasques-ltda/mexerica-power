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
`POST /apply` answers with the new revision. With `Prefer: return=representation` it also
answers with the whole list as saved (`snapshot`, the same as `GET /snapshot`), so the page
does not read it again; receipts never hold that list.

The pilot requires MongoDB with transactions. Writes check that the account
and team are still active and the person still belongs to the team, inside the
same transaction as the list update. The data eraser removes lists and receipts
for a deleted team or a due account; it also closes writes for a due account
before that account's identity is gone. Lists and notes are not included in the
team ZIP or its reconnect checklist.

Time set aside for a task (`blocks`) lives in the same document, so a task and its
time change in one write, and one erasure removes both. It is on by default and
announced as the `blocks` feature; `MEXERICA_PERSONAL_TASKS_BLOCKS=false` hides and
refuses only it, without deleting what was saved. Completing a task closes its time up
to today, in the zone each one was set in, and removes what was ahead; archiving skips
it; reopening on the same day brings today's back; deleting the task removes it. A
finished occurrence of a repeating task takes the time set before the next one. The
limit is 500 per list; finished time older than 90 days makes room for new. A server
from before this feature keeps tasks working but drops the reserved time of a list it
writes to, which matters only when rolling a server back. An older app ignores it.

Quick tasks typed in a row on Desktop wait in memory and are saved one at a time, after any
change already being saved. The first failure, or a list that can no longer be read, gives
the texts not saved back to the field; leaving the page does not stop them, and a request
for an account that is no longer signed in is refused before it leaves the computer.

The pilot does not queue edits offline. A missing write response can be retried
with the same operation from the open page. When a refresh fails temporarily,
the open page keeps its draft in memory for the same server, account and team,
marks the list as possibly out of date, and blocks writes until the next
successful refresh. An access denial or scope change clears the draft and list.
A write refused with 404 may mean either a task or list deleted on another device
or an area no longer available, so the client reads the list again once: that read
clears everything if access ended, and otherwise the draft stays with a message.
Before offering offline edits, add
an account-scoped, protected local store with a durable outbox; then verify
restart, lost responses, reconciliation, logout and missing system protection.
There are no notification or external-account side effects, and reserved time never
starts a Bot or an automation.

Meeting steps on Desktop can create and open tasks in the owner’s list. The `meetingTasks`
capability enables the link. The same replacement that creates the task stores the link, scoped
to the owner, team, note, and normalized step text and quote. A retry reconciles with that
link, including after its task is deleted. Recreating requires the ID of the task whose deletion
was confirmed. The record holds up to 10,000 links per private scope and keeps deleted links to
stop old requests from bringing back deleted tasks. Team or account erasure removes the links
with the tasks. Older Desktop versions and servers still allow ordinary task creation. They
create tasks from meeting steps without durable links. A server rollback that writes to a list
can discard links, as with other additions to the task record.

Before creating or recreating a task, the Desktop saves the note and checks that its current
saved version still contains the selected step with the same text and quote. If saving fails
or the note has conflicting edits, resolve the note before trying again. If the step changes,
review the latest note and choose the step again. If task availability cannot be checked
temporarily, the steps remain visible with **Try again**.
