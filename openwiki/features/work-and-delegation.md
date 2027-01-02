---
type: feature
title: Work and delegation
description: How work handed to an Agent is recorded and carried on — the settings a request can set, how a turn ends, agent-to-agent exchanges, manual compaction, continuing after a usage limit, what survives a server restart or a computer move, and the Desktop views of the work tree, delegation cards, results and local sessions.
tags: [work, delegation, turns, limits, restarts, compaction, desktop]
generated: { by: "unspecified", at: "2027-01-02T00:00:00.000Z" }
sources:
  - id: openwiki-source-d51d2c2d0dbc0ee46a922023
    resource: repo://apps/backend/src/config/mexerica-agent-exchanges.ts
  - id: openwiki-source-4ae6e81416459a929a3cba86
    resource: repo://apps/backend/src/mexerica/agent-exchanges/availability.ts
  - id: openwiki-source-1b1c44c9e78b7ddd192a70a0
    resource: repo://apps/backend/src/mexerica/agent-exchanges/collect.ts
  - id: openwiki-source-45203ff5ca165c86cbd16373
    resource: repo://apps/backend/src/mexerica/calm-shutdown/moving.ts
  - id: openwiki-source-6dd97523028650b10aa8ce2f
    resource: repo://apps/backend/src/mexerica/calm-shutdown/streams.ts
  - id: openwiki-source-fe6ace57158dc0ad422793b2
    resource: repo://apps/backend/src/mexerica/limit-continuation/continue.ts
  - id: openwiki-source-9dee88de9b5623e31705d07f
    resource: repo://apps/backend/src/mexerica/manual-compaction/service.ts
  - id: openwiki-source-7e7a3a6c920a3c60b6cfa072
    resource: repo://apps/backend/src/mexerica/work-executor/contract.ts
  - id: openwiki-source-f0bc6bdc634b1fbd7db34d0d
    resource: repo://apps/backend/src/mexerica/work-executor/request.ts
  - id: openwiki-source-6816820be39a2b6a686a018c
    resource: repo://apps/backend/src/mexerica/work-executor/turn.ts
  - id: openwiki-source-1d728d847f207647261b6ad8
    resource: repo://apps/desktop/src/mexerica/continue-sessions/useLocalSessions.ts
  - id: openwiki-source-e32ea9b851cc79301d5a6338
    resource: repo://apps/desktop/src/mexerica/delegation-card/delegation.ts
  - id: openwiki-source-71bd64e61b332fd0a005effb
    resource: repo://apps/desktop/src/mexerica/work-delivery/album.ts
  - id: openwiki-source-75fd01b2e32cc68cb67e3159
    resource: repo://apps/desktop/src/mexerica/work-tree/tree.ts
verified:
  - by: openwiki/0.9.0
    at: 2027-01-02T05:33:03.110Z
---

# Work and delegation

When an Agent hands work to another Agent, or a person sends a long task, the
work becomes a turn with a record. This page covers how that record is kept,
what a person can see about it, and what happens when a limit or a restart cuts
it short. Cloud work and the agent on a cloud computer are covered in
[Cloud computers](cloud-computers.md). The runtime a turn runs on is covered in
[Engine](engine.md).

The server code is in `apps/backend/src/mexerica/work-executor/`,
`agent-exchanges/`, `manual-compaction/`, `limit-continuation/`, `turn-restart/`
and `calm-shutdown/`. The Desktop code is in
`apps/desktop/src/mexerica/work-tree/`, `work-delivery/`, `delegation-card/`,
`continue-sessions/` and `where-it-runs/`.

## Work settings and endings

A work request can ask for three settings: `model`, `effort` and `fast`. They
are listed in `SETTINGS` in `work-executor/contract.ts`. Each asked setting
records whether it was chosen or inherited, and whether it was applied.
`notAppliedOf` in `work-executor/request.ts` lists the settings the runtime did
not apply, so the delegating Agent can be told.

A turn ends as `normal`, `interrupted` or `failed`. `recordLastTurn` in
`work-executor/turn.ts` stores that ending with the turn and its models.

A handed turn is followed by the session that received it. `followHandedTurn` in
`work-executor/handed.ts` takes the turn over, and `loseHandedTurn` gives it up.

## Agent exchanges

An agent exchange shows the messages that two Agents sent each other. It is on
by default. `MEXERICA_AGENT_EXCHANGES_ENABLED` turns it off, and
`MEXERICA_AGENT_EXCHANGES_PILOT` limits it to the listed team ids.
`agentExchangesEnabled` in `agent-exchanges/availability.ts` checks both.

The route `/:sessionId/:peerId` is refused for agent runs, command-line tokens,
previews and requests with no session. `collectExchange` in
`agent-exchanges/collect.ts` merges the delivered and pending messages of both
sides. Each message appears once.

## Manual compaction

A person can compact an Agent's session with the `/compact` action. The session
is compacted with the Agent's own command, which `nativeCompactCommand` in
`manual-compaction/outcome.ts` chooses. When the Agent has no such command, the
app can start a new session on the recent history instead, after the person
agrees.

`compactSession` in `manual-compaction/service.ts` checks the session first. It
answers `busy` when a turn is running or waiting, or when a question or an
approval card is open. It answers `nothing` when the session has no live
attachment. It answers `failed` when the conversation is archived or belongs to
someone else.

## Continuing after a usage limit

A usage limit can stop a turn after the Agent already acted.
`continueAfterLimit` in `limit-continuation/continue.ts` puts the rest of the
turn back in the queue. When the limit renews, the Agent is asked to go on from
where it stopped, in the same session.

A limit that renews continues by itself. Any other failure after the Agent acted
waits for the person to ask. A message with its own rules is not continued.
Those rules are a consent gate, a rehearsal, a routine recovery, a relayed Bot
topic, and a usage that was already spent.

A turn cut by memory is continued at most `MEMORY_CUTS` times, which is 3. After
that, the person is asked. `timesCut` in `limit-continuation/note.ts` counts the
cuts of one message.

`endUsageWait` in `limit-continuation/moved.ts` ends the usage wait of messages
that were held for an AI that ran out.

## What survives a restart or a move

A server that is stopping can hand its work to another server. These parts keep
that safe.

- `closeStreamsForRestart` in `calm-shutdown/streams.ts` closes the app streams
  one after another, spread over the time it is given. Otherwise every app would
  reconnect at the same moment.
- `endCallsForRestart` in `calm-shutdown/calls.ts` lets live voice calls run
  until a notice time. Then it marks the calls as ending and waits for them to
  finish.
- `markMoving` in `calm-shutdown/moving.ts` marks a computer as moving. It uses
  a short time when the line dropped, and a longer time when the server moved
  it.
- `offerTurnsOfDeadServers` in `calm-shutdown/carried.ts` offers the turns of a
  server that died to another server.
- `newOutput` in `calm-shutdown/received-output.ts` takes the pieces of an
  answer as they arrive, so a reconnect asks only for what came after the last
  piece.

`restartedToolText` in `turn-restart/tool-text.ts` gives the text that a tool
call shows when a restart cut it, in the person's language.

## Desktop: the work tree

`buildWorkTree` in `work-tree/tree.ts` builds the tree of work for a person. The
tree goes at most `MAX_TREE_DEPTH` levels deep, which is 10. Rows are ordered by
`WORK_ORDER`, so work that waits for the person comes first, then failed and
blocked work, then running work. `gatherFinished` in `work-tree/folds.ts` folds
finished work under one row per parent. `workStatusOf` in
`work-tree/workStatus.ts` gives the status each row shows.

## Desktop: delegation cards

A delegation card shows a delegated request as part of a chat. `readDelegation`
in `delegation-card/delegation.ts` reads the request from a card part.
`partStatusOf` turns each step into a status. A step that asks for attention, or
that stopped short of its goal, waits for the person. A step held for usage is
paused.

## Desktop: results, local sessions and places

`albumBySource` in `work-delivery/album.ts` groups the images of a result by
source. `imageIsNew` marks the images that were not seen on the last visit.

`ContinueSessions.tsx` lists the AI sessions on this computer that a person can
continue. `useLocalSessions` asks this computer for them, one list per runtime.

`places` in `where-it-runs/places.ts` works out where a chat is running, and
which places the person can pick from.

## Limits

- A memory cut is continued at most 3 times for one message.
- The work tree shows at most 10 levels.
- A restart closes app streams over the time it is given, never at once.

## How it fails

- A setting the runtime cannot apply is reported, not dropped in silence.
- An exchange requested by an agent run, a command-line token or a preview is
  refused.
- A compaction while a turn or a question is open answers `busy`.
- A limit that does not renew, or a message with its own rules, waits for the
  person.
- Input for a computer that is changing servers waits for it instead of hearing
  that it is offline.

## Related pages

- [Cloud computers](cloud-computers.md): cloud work and the agent on a cloud
  computer.
- [Engine](engine.md): how a turn picks its runtime.
- [Inbox and questions](inbox-and-questions.md): the questions and approvals a
  turn can wait for.
