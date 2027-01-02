---
type: feature
title: Routines and connected work
description: The services a routine or an Agent can reach — Todoist tasks, the routine agenda, routine completion emails, reconnecting a routine whose account signed out, automations by place, reviews of pull requests without waking a sleeping Box, guest folders, the support chat and the payment card. Covers each part's code, switch, limits and failures.
tags: [routines, automations, todoist, email, guests, support, payments, desktop]
generated: { by: "unspecified", at: "2027-01-02T00:00:00.000Z" }
sources:
  - id: openwiki-source-6339350e979219e091af3692
    resource: repo://apps/backend/src/config/mexerica-gate-reads.ts
  - id: openwiki-source-e244492577f3b4d92fb23619
    resource: repo://apps/backend/src/config/mexerica-support-tickets.ts
  - id: openwiki-source-763058b5640deaebeabe040c
    resource: repo://apps/backend/src/config/mexerica-todoist.ts
  - id: openwiki-source-43087e621093574bcf3e1017
    resource: repo://apps/backend/src/mexerica/guest-folders/access.ts
  - id: openwiki-source-f055e803e2d485f023a45b6f
    resource: repo://apps/backend/src/mexerica/guest-folders/quota.ts
  - id: openwiki-source-cd64f65604e019500c50af9b
    resource: repo://apps/backend/src/mexerica/place-automations/place.ts
  - id: openwiki-source-77d2f94b653181d48b570414
    resource: repo://apps/backend/src/mexerica/routine-agenda/tools.ts
  - id: openwiki-source-eba1b6bc874730f34092acc9
    resource: repo://apps/backend/src/mexerica/routine-notices/availability.ts
  - id: openwiki-source-53cd7739e99f6a7d1facf186
    resource: repo://apps/backend/src/mexerica/routine-notices/completed.ts
  - id: openwiki-source-ab30bed56ab2fa1c7126d7e3
    resource: repo://apps/backend/src/mexerica/routine-notices/delivery.ts
  - id: openwiki-source-c63da3ec57d419c8816ee582
    resource: repo://apps/backend/src/mexerica/routine-reconnect/decide.ts
  - id: openwiki-source-6ae0ca6b4647de335db64bb5
    resource: repo://apps/backend/src/mexerica/routine-reconnect/state.ts
  - id: openwiki-source-7b3172fd4bb40263309100f0
    resource: repo://apps/backend/src/mexerica/sleep-review/asleep.ts
  - id: openwiki-source-382e6e9df40306d81f012eb4
    resource: repo://apps/backend/src/mexerica/sleep-review/prompt.ts
  - id: openwiki-source-a74c8dabed7c10023dc660e8
    resource: repo://apps/backend/src/mexerica/sleep-review/review.ts
  - id: openwiki-source-6f2bd61fc5f82a6047c6a6de
    resource: repo://apps/backend/src/mexerica/sleep-review/store.ts
  - id: openwiki-source-7d3fb69526b113f0c6dd635d
    resource: repo://apps/backend/src/mexerica/support-chat/allowance.ts
  - id: openwiki-source-75f0df49381b22c11d587e58
    resource: repo://apps/backend/src/mexerica/todoist/deletion.ts
  - id: openwiki-source-f63bab194c6f9ac339bbfbd1
    resource: repo://apps/backend/src/mexerica/todoist/place.ts
  - id: openwiki-source-278d7b00ebfdafcd334dfe3c
    resource: repo://apps/backend/src/mexerica/todoist/store.ts
verified:
  - by: openwiki/0.9.0
    at: 2027-01-02T05:33:13.674Z
---

# Routines and connected work

A routine is work that an Agent runs on a schedule or when something happens. A
routine can reach other services, and people can reach its results from outside
the app. This page covers those connected parts. Each one has its own folder,
its own switch and its own limits. Work that runs on a computer is covered in
[Work and delegation](work-and-delegation.md). Cloud computers are covered in
[Cloud computers](cloud-computers.md).

The server code is in `apps/backend/src/mexerica/todoist/`, `routine-agenda/`,
`routine-notices/`, `routine-reconnect/`, `place-automations/`, `sleep-review/`,
`guest-folders/`, `support-chat/` and `payment-card/`. Most of them have a
Desktop folder with the same name under `apps/desktop/src/mexerica/`; the
agenda, automations by place and sleep reviews do not. `guest-folders/` also has
code under `apps/desktop/electron/mexerica/`.

## Todoist

Todoist lets an Agent read and change a person's own Todoist tasks. The switch
is `MEXERICA_TODOIST`. It is on unless the value is `0`, `false`, `no` or `off`.
The draft access switch `MEXERICA_TODOIST_DRAFT_ACCESS` is read on its own. Both
are in `apps/backend/src/config/mexerica-todoist.ts`.

A Todoist account is stored with a purpose of `bots` or `sync`
(`TODOIST_PURPOSES` in `todoist/store.ts`). The person's authorizations are
listed in `todoist/connections.ts`.

A deletion is read whole before the person is asked. `deletionOf` in
`todoist/deletion.ts` reads the task, its project and every open task under it.
Todoist has no undo, so the person sees that full list before they agree.

`turnPlace` in `todoist/place.ts` says where a Bot's turn is answered. The
result is `chat`, `schedule` or `null`.

Desktop shows the Todoist page, open tasks, held tasks and sync conflicts in
`apps/desktop/src/mexerica/todoist/`.

## Routine agenda

The routine agenda is a read-only tool for a Bot. It lists the person's
scheduled routines that run next, up to seven days ahead. `projectAgenda` in
`routine-agenda/tools.ts` returns only the name, next time and time zone of each
one, never its instructions. The tool answers only in the owner's private Bot
conversation, when the owner asked or their agenda schedule started the turn.

## Routine completion emails

A routine can send the person an email when one of its runs completes.
`enqueueCompletedSlots` in `routine-notices/completed.ts` queues one notice for
each completed slot. It does nothing when `routineEmailAvailable` is false.

`routineEmailAvailable` in `routine-notices/availability.ts` needs three things:
the `MEXERICA_ROUTINE_EMAILS` switch, which is on by default, a configured email
sender, and a sender that is not in the development log mode.

`deliverNextRoutineNotice` in `routine-notices/delivery.ts` takes the next
queued notice that is due. A person may receive at most `DAILY_NOTICES`, which
is 20 a day. The routes in `routine-notices/routes.ts` read a notice, request a
confirmation code, and change the email address. They refuse calls without a
signed-in session, and calls made with a command-line token.

## Routine reconnect

A routine can stop when the account it uses signs out. `holdSignedOutRoutine` in
`routine-reconnect/state.ts` holds it until the person reconnects.
`reconnectTarget` covers only schedules in the owner's own private conversation,
with Claude Code on the owner's computer. The switch is
`MEXERICA_ROUTINE_RECONNECT`, and it is on by default.

`sweepRoutineReconnects` in `routine-reconnect/decide.ts` dispatches up to 25
routines whose recovery time has come. `decideRoutineReconnect` applies the
person's choice to one held routine. When the switch is off, the decision is
refused as gone. Desktop shows the held routine in `RoutineReconnectItem.tsx`.

## Automations by place

An automation can start when its owner arrives at a place or leaves it. The two
events are `arrive` and `leave`. `parsePlaceStart` in
`place-automations/place.ts` accepts exactly one field, `event`. Any other field
is refused, so a place is never stored. The switch is
`MEXERICA_PLACE_AUTOMATIONS`, and it is on by default.

## Reviews of pull requests while the Box sleeps

A sleep review answers a request to review a GitHub pull request without waking
a Box that is asleep. The server reads the pull request and asks the AI itself.
When that cannot give a review, the Box is woken and its Agent does the work.
The switch is `MEXERICA_SLEEP_REVIEW`, and it is on by default.

`sleepingBox` in `sleep-review/asleep.ts` returns a computer only when it is a
Box, is not a cloud work computer, and is not connected now. The review may take
`REVIEW_TIMEOUT_MS`, which is 90 seconds. Once `WAKE_TIMEOUT_MS`, which is 15
minutes, has passed since the request, the server no longer tries to wake the
Box for it.

`REVIEW_SYSTEM` in `sleep-review/prompt.ts` tells the model that it has no
tools. It reads only the quoted request and the diff. A request to run or change
anything is marked as work for the machine, which wakes the Box. `WakeReason` in
`sleep-review/store.ts` lists why the Box was woken instead, such as
`too_large`, `not_pull`, `no_ai` and `off`.

## Guest folders

A guest folder is a set of files that an owner shares with guests. The switch is
`MEXERICA_GUEST_FOLDERS`, and it is on by default. It is read in
`apps/backend/src/config/mexerica-guest-folders.ts`.

A guest enters with a session cookie or an invitation token. Both are kept as
hashes, in `guest-folders/access.ts`.

`canSend` in `guest-folders/quota.ts` lets a guest comment only when the folder
gives the comment right. A request needs the request right as well. `balance`
reports what a guest may still send today and in total. The owner functions in
`guest-folders/owner.ts` read, publish, invite, update and revoke a folder.

## Support chat

The support chat lets a person write to support from the app. It runs only on
the official server, with the ticket switch, the chat switch and the management
area on. `supportChatAvailable` in `config/mexerica-support-tickets.ts` checks
these. The chat switch `MEXERICA_SUPPORT_CHAT_ENABLED` is off by default.
`supportChatOn` in `support-chat/switch.ts` reads it for the routes.

`TICKETS_PER_DAY` is 10, and `MESSAGES_PER_10_MINUTES` is 20. `TEXT_MAX` in
`support-chat/routes.ts` caps one message at 4,000 characters.

## Payment card

The payment card is the card that the server shows before a payment leaves. It
shows what the request says, and it leaves out what the request does not say.
`askPayment` in `payment-card/ask.ts` asks for the person's yes.

`notAsApproved` in `payment-card/approved.ts` checks each call against the yes.
A yes is changed only as it was read. Of two calls at once, the second finds the
yes changed and asks again. A call that is not the approved one gets a new card.
`payment-card/mark.ts` keeps a mark of the exact call, and it holds no amount,
name or address.

## Limits

- Routine completion emails: 20 a day per person.
- Support chat: 10 tickets a day, and 20 messages every 10 minutes.
- Support messages: 4,000 characters.
- Sleep review: 90 seconds for the review, and 15 minutes from the request to
  wake the Box instead.
- Automations by place: exactly one field, `event`.

## How it fails

- A routine whose account signed out is held until the person reconnects.
- A place automation with any extra field gets `invalid_place`.
- A sleep review that cannot be given wakes the Box. After 15 minutes, the
  request is refused.
- A guest without the comment right cannot send.
- A payment call that differs from the approved one gets a new card.
- Routine reconnect with its switch off: the decision is refused as gone.

## Related pages

- [Work and delegation](work-and-delegation.md): the turns that routines start,
  and how they continue after limits.
- [Inbox and questions](inbox-and-questions.md): the questions and approvals a
  routine can ask the person.
- [Projects](projects.md): the projects that routines and Bots belong to.
