---
type: subsystem
title: Triggers, reminders and webhooks
description: How Mexerica starts agent turns with nobody in the chat — cron and webhook Triggers bound to a conversation, their BullMQ scheduler, payload filters and flood guard, missed-run detection, and one-time reminders and scheduled tasks with exactly-once delivery semantics.
tags: [backend, triggers, cron, webhooks, reminders, scheduler]
verified:
  - by: openwiki/0.9.0
    at: 2026-12-01T18:49:58.420Z
sources:
  - id: openwiki-source-a940142c289d119c21a3e57a
    resource: repo://apps/backend/src/lib/agent/trigger-db-types.ts
  - id: openwiki-source-cb8837b7a255d723ef7363ff
    resource: repo://apps/backend/src/lib/agent/trigger-executor.ts
  - id: openwiki-source-24726300cd63b484732673fd
    resource: repo://apps/backend/src/lib/agent/trigger-held-claim.ts
  - id: openwiki-source-eb081751bd60686fe15ee137
    resource: repo://apps/backend/src/lib/agent/trigger-lost-turn.mongo.test.ts
  - id: openwiki-source-8ddc55fbb474f11ba5576d62
    resource: repo://apps/backend/src/lib/agent/trigger-payload-filter.ts
  - id: openwiki-source-755abfc7591117d494a25ec7
    resource: repo://apps/backend/src/lib/agent/trigger-run-anomalies.ts
  - id: openwiki-source-c874c06985c39aa0960e9038
    resource: repo://apps/backend/src/lib/agent/trigger-scheduler.ts
  - id: openwiki-source-bb814dc84ccb4ce5e15eb68b
    resource: repo://apps/backend/src/lib/agent/trigger-service/quota.ts
  - id: openwiki-source-0b6c3ec2c031dac55c762a1b
    resource: repo://apps/backend/src/lib/agent/trigger-service/shared.ts
  - id: openwiki-source-a9f7d10210fe516a2443f24d
    resource: repo://apps/backend/src/lib/cron-v4.test.ts
  - id: openwiki-source-3a5a2c0b7b9bc7faa77bbfd9
    resource: repo://apps/backend/src/lib/cron.ts
  - id: openwiki-source-5d5afb3868d4a73fe23f7878
    resource: repo://apps/backend/src/mexerica/agenda/audience-guard.test.ts
  - id: openwiki-source-bcc8ec62251fbd00d79ba8cc
    resource: repo://apps/backend/src/mexerica/agenda/follow-task-state.test.ts
  - id: openwiki-source-b293c0c429bbf93ddc2a4dac
    resource: repo://apps/backend/src/mexerica/agenda/follow-task-state.ts
  - id: openwiki-source-de04f15e80f4be0f07366b9d
    resource: repo://apps/backend/src/mexerica/home/automation-anomalies-retention.mongo.test.ts
  - id: openwiki-source-ad9cfdb20ab5555f5268f0cd
    resource: repo://apps/backend/src/mexerica/home/automation-anomalies.mongo.test.ts
  - id: openwiki-source-903f25bc099c1cb3d5472d17
    resource: repo://apps/backend/src/mexerica/trigger-auto-pause-flow.test.ts
  - id: openwiki-source-bae7fd7c4c05bbdb3df46296
    resource: repo://apps/backend/src/mexerica/trigger-guard-agents.test.ts
  - id: openwiki-source-d6b1dccb48f450231dc3dfc6
    resource: repo://apps/backend/src/mexerica/trigger-guard.ts
  - id: openwiki-source-0d96eda75c288bb187ae7de4
    resource: repo://apps/backend/src/routes/webhooks.ts
  - id: openwiki-source-1587d71f4a0019d0e773dd3e
    resource: repo://apps/desktop/src/mexerica/calendar/OccurrenceDetails.tsx
  - id: openwiki-source-f4d01eb617a93a40ebe7a69d
    resource: repo://apps/desktop/src/mexerica/calendar/calendarData.test.ts
  - id: openwiki-source-fb87bce9ece0be0366a7a6ed
    resource: repo://apps/desktop/src/views/triggers/calendar/cron-v4.test.ts
  - id: openwiki-source-17ee0e9ba6111e8bd5fc705a
    resource: repo://apps/desktop/src/views/triggers/calendar/occurrences.ts
  - id: openwiki-source-458457a97455a11661763fb9
    resource: repo://docs/reminders.md
generated: { by: "unspecified", at: "2026-12-01T18:49:58.420Z" }
---

# Triggers, reminders and webhooks

Two features put messages into a conversation on their own:

- **Triggers** — recurring work for a Bot: a cron schedule or an incoming
  webhook starts a turn in a bound conversation.
- **Reminders** — a one-time message (or a one-time task) at a chosen time.

Both reuse the normal turn machinery (see
[Conversations, messages and turns](conversations-and-turns.md)): a fire is
delivered into its conversation like a message, and a busy conversation parks it
until the running turn releases.

## Triggers

### Model

`TriggerType` is `cron`, `webhook` or `composio` (`lib/agent/trigger-db-types.ts`). A
trigger (`CreateTriggerInput` in `lib/agent/trigger-service/shared.ts`) has a
name, a cron expression and time zone (for cron), a **target conversation**
every fire is delivered into, a message template, optional expiry
(auto-disabled by an hourly sweep), an idempotency `dedupeKey`,
`minIntervalSeconds` (webhook flood guard) and `payloadFilters`. A trigger is
created in a conversation its creator owns, and that conversation's owner owns
it from then on. Webhook triggers carry a secret that can be rotated
(`rotate-secret.ts`).

Service functions live in `lib/agent/trigger-service/` (create with validation,
read, list filters, update with rollback, delete, quota); HTTP routes in
`routes/agent-triggers/` under `/agent/triggers`. Agents draft triggers with the
`triggers` built-in skill and the CLI has a `triggers` command (see
[CLI](../clients/cli.md)).

Bot-created automations start disabled. A Bot cannot enable or test-fire
its draft, or change an automation already armed by a person. The owner
can test and enable it. Five consecutive failed runs pause the automation
and notify its owner once. Different failure causes count together, but
the same run is not counted twice. Success or manual re-enabling resets
the count. A paused automation does not restart itself.

**Credentials**: a new trigger binds `selected` credentials when its caller names
a scope, otherwise `all`, so it keeps following the team's connectors instead of
freezing today's list. A trigger spawned from an agent session is bounded by that
session's scope only when the user actually narrowed it (`trigger-service/quota.ts`).

### Scheduling and execution

```mermaid
flowchart LR
  D[Bot draft] --> A{Owner enables}
  A -->|Cron| C[Active schedule]
  A -->|Webhook| W[Webhook delivery]
  C --> Q[(BullMQ on Redis)]
  W --> F{Filters and minimum interval}
  F -->|held| H[Flush later]
  F -->|fire| Q
  H --> Q
  Q --> X[trigger executor]
  X --> S[Start turn or park]
  S -->|Five consecutive failures| P[Pause and notify owner]
```

- `initTriggerScheduler` (`lib/agent/trigger-scheduler.ts`) creates a **BullMQ**
  queue and worker on Redis. Without Redis the scheduler is skipped (a warning is
  logged), so cron triggers do not fire in Redis-less setups. The same worker
  also runs other deferred jobs: task-report delivery and recovery,
  resource-session turns, answer delivery and held-delivery flushes.
- The backend validator and Desktop calendar preserve cron-parser 4.9
  behavior after moving to newer libraries. This keeps previews and missed-run
  checks aligned with the rules the BullMQ scheduler still uses.
- Stale cron schedules whose trigger is gone or no longer an enabled cron are
  dropped. A job whose runtime is gone fails at once instead of retrying.
- The executor (`trigger-executor.ts`) hands the fire to the bound conversation
  and resolves once it is accepted — started, or parked behind the running turn.
  A fire is attributed to the Trigger, never to
  the owner. Templates get a stable context: `trigger.*` always, and `payload.*`
  for a webhook body, so `{{payload.foo}}` works without special cases.
- Executor authorization re-checks the owner's access and the trigger's
  credential binding at fire time (`trigger-executor-authorization.ts`).
- **Missed runs** (`trigger-missed-runs.ts`): a scheduled occurrence that is
  overdue beyond a threshold and never fired is claimed once and reported, so a
  backend outage is visible in the trigger's history (`trigger-history.ts`).

### Agenda history

Each routine keeps its 20 most recent abnormal runs by due time. The owner
can distinguish a missed start from an interruption after tools ran, even
after a later success. A scheduled run keeps its original slot across retries;
**Run now** has its own entry. A delayed confirmation clears only a suspected
miss for its own slot. It does not erase a confirmed interruption or a later
outage. An inconclusive reconnect is not proof of completion.

Desktop uses recorded events, not reconstructed calendar dates. Older
servers can report a single missed run without a reason. When both the
legacy marker and the history describe the same occurrence, it appears once.

### Webhooks

`POST /webhooks/:triggerId` (`routes/webhooks.ts`) is public. The trigger decides how
it is authenticated: a provider HMAC signature (GitHub, Stripe, Linear, Sentry,
Standard Webhooks or generic HMAC), a GitLab token, a Bearer token, or the legacy
shared secret in the `X-Webhook-Secret` header or the `?secret=` query.

- **Payload filters** (`trigger-payload-filter.ts`): a webhook fires only when
  every rule holds — string values only, exact `in` / `notIn` matches, no
  expressions. A missing or non-string value never matches `in` and always passes
  `notIn`.
- **Flood guard** (`trigger-held-claim.ts`): `minIntervalSeconds` opens one fire
  window at a time; deliveries that arrive while it is closed are held (up to a
  cap, with visible drops) and fired together, in arrival order, when it opens.

Outgoing team webhooks — for example `task.reported` when a Task reports to its
parent — are a separate feature (`routes/team-webhooks.ts`, delivery loop started
at boot).

## Agenda rules

The Agenda helpers compute changes without writing them. Completing a task
closes open blocks through today and removes future ones. Cancelling skips
open blocks. Reopening a completed task can restore only today's block
closed by that completion. Personal tasks and routines cannot start Bot
work without the owner; a missing audience defaults to personal.

## Reminders

`docs/reminders.md` is the reference. Routes are `/agent/reminders` (and
`/teams/<teamId>/agent-reminders` for a conversation's own Bot, limited to its
own conversation); code is in `lib/agent/reminders.ts`, `reminder-*.ts`.

- A reminder **saves a message** into a conversation once at the due time. It
  needs no Bot turn and no model, so it still arrives when the runtime is down
  or the model quota is used up.
- A local time without a `timeZone` is rejected rather than guessed, as is a time
  in the past; `dedupeKey` makes a retried create return the same reminder. It can
  be cancelled only until a delivery attempt claims it.
- **Delivery semantics**: a sweeper runs every 30 seconds and claims due
  reminders under a two-minute lease; reminders that came due while the backend
  was down are delivered by the first sweep. The written message's id derives
  from the reminder id, so retries (up to five, with growing delays) never create
  duplicates. `delivered` is set only after the message is saved and the
  conversation and membership are re-checked.
- When delivery is impossible (conversation gone, archived or no longer the
  owner's, or attempts exhausted) the reminder becomes `failed`, and exactly one
  notice is written into the conversation plus one push.
- The sweeper does not need Redis.

### Scheduled tasks

`kind: "task"` hands the text to the conversation as a normal turn at the due
time. The turn carries the occurrence id and how to confirm it; the Bot calls
`POST /teams/<teamId>/agent-reminders/<id>/ack` with `done` or `failed` once the
work has actually finished. Only the conversation that received the task may
confirm it (others get `403`/`404`); repeats are no-ops and a contradicting
outcome is `409`. A task is dispatched exactly once: if it is not confirmed within
15 minutes (quota, crash, or the Bot never confirmed) it becomes `unconfirmed` and
is **never run again**, because the work may have happened; a late `done` still
corrects it. A task grants no extra authority, and the record notes whether the
owner or the conversation itself scheduled it.
