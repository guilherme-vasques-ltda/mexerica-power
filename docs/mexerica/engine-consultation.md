# One consultation in the current Engine turn

This is a disabled integration contract. The server mounts the routes without
a mediator. In that configuration it omits `engineConsultation` from Bot
capabilities and returns 404 on all three routes, even with the Engine enabled.
Only tests supply a simulated mediator. No provider, worker, new chat, Task,
tool, account credential, or automatic delegation is involved.

## App contract

An app requires both Engine support and `engineConsultation: 1`. Older apps
ignore the additional capability. A missing capability or incompatible fleet
means no offer and no fallback to ordinary Tasks.

- `GET /agent/bots/consultations?teamId=…&version=1` returns `eligible` and
  `items` for the signed-in owner. The pair `sessionId` (the existing Bot)
  and `turnId` identifies a single row. It is not a new session address.
- `POST /agent/bots/:sessionId/consultation` requires `teamId`, `turnId`,
  `version: 1`, `consent: true` and only the selected `excerpt` (up to 2048
  UTF-8 bytes). The app explains the destination before sending. The server
  checks the owner's current app grant, including AI consent and a connection
  explicitly authorized for delegation. Only the excerpt and a cancellation
  signal reach the simulated call. No history, files, tools or credentials
  accompany it.
- `POST /agent/bots/:sessionId/consultation/stop` accepts just `teamId`,
  `turnId` and `version: 1`. Both mutations return `item`. Stopping prevents
  delivery; it cannot undo usage already incurred.

The app renders the projection in the existing Bot sub-tasks section. It
never opens a child conversation. The projection contains the parent and
turn IDs, status, timestamps, reserved and confirmed units, and a validated
result when completed. The server marks the result as external agent data
and limits it to 512 UTF-8 bytes. Only the original active turn can claim it
once. The mailbox does not enqueue a message or start a turn.

## Lifecycle under test

The simulated turn owner calls `openRequest` to reserve the parent maximum
before a consultation can compete for the remaining units and tokens. State
is nested in `mexericaEngineRequest` on that conversation, not a separate
collection. Reservation and delivery use conditional updates on the same
document. A stopped or expired turn can reconcile an authenticated receipt
without accepting an answer. Unknown usage remains reserved; overrun freezes
the request. A successor cannot replace a live or unsettled request.

An eventual production adapter must attest the complete replica and executor
set, authenticated app session, current membership, consent, connection
revision, and live generation. It must invalidate grants on changes or before
downgrading, bind real parent usage to the same ledger, and supply trusted
usage receipts. None of those production connections is installed here.
Team migration excludes the private request from the exported conversation.
On import, a session in an older archive may contain `mexericaEngineRequest`:
the validator discards the entire field before staging, without changing the
checksum of the original bytes or admitting unrelated fields. Conversation
history remains portable. Deleting the conversation removes its nested state.

Run `bun test src/mexerica/engine/consultation.mongo.test.ts` from
`apps/backend` with the repository's disposable Mongo test environment.
Without a test database only the capability test runs.
