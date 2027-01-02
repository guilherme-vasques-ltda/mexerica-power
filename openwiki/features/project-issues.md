---
type: feature
title: Project issues and goals
description: Linear issues inside a Mexerica project — the link record, who may read and change it, the sync gate, the repository and Bot folders on this computer, and Bot goals that count overdue or manual work.
tags: [projects, issues, linear, goals, repositories, desktop]
generated: { by: "unspecified", at: "2027-01-02T00:00:00.000Z" }
sources:
  - id: openwiki-source-c956aedc350a0a8afdda5d25
    resource: repo://apps/backend/src/mexerica/goals/policy.ts
  - id: openwiki-source-c3218fa04ccbcf2964c31420
    resource: repo://apps/backend/src/mexerica/goals/routes.ts
  - id: openwiki-source-47d9c7c769750ca51883bf06
    resource: repo://apps/backend/src/mexerica/goals/service.ts
  - id: openwiki-source-84d8bb073bfcab0a8e922461
    resource: repo://apps/backend/src/mexerica/linear/availability.ts
  - id: openwiki-source-d24ee7c6fc410418d8657492
    resource: repo://apps/backend/src/mexerica/personal-tasks/availability.ts
  - id: openwiki-source-3a35671d8783e81f101b8fbe
    resource: repo://apps/backend/src/mexerica/project-issues/link.ts
  - id: openwiki-source-70693d517cd21bf5dbf04cf5
    resource: repo://apps/backend/src/mexerica/project-issues/open.ts
  - id: openwiki-source-b5094a6755578f74c1d667d3
    resource: repo://apps/backend/src/mexerica/project-issues/routes.ts
  - id: openwiki-source-586410edf10814e2d438cd84
    resource: repo://apps/backend/src/mexerica/project-issues/scope.ts
  - id: openwiki-source-7c6ff83693c522c67dfc0911
    resource: repo://apps/backend/src/mexerica/project-issues/store.ts
  - id: openwiki-source-63b225c7471b17d229bc99c9
    resource: repo://apps/backend/src/mexerica/project-issues/sync-gate.ts
  - id: openwiki-source-f55f626cca37bb27e92fc6a4
    resource: repo://apps/backend/src/mexerica/project-issues/viewer.ts
  - id: openwiki-source-ffafd0770453b05c3d20ccd2
    resource: repo://apps/desktop/electron/mexerica/project-bot-folder/transport.ts
  - id: openwiki-source-5b8571d8e578ad7b6fe0f03e
    resource: repo://apps/desktop/electron/mexerica/project-repos/linked.ts
verified:
  - by: openwiki/0.9.0
    at: 2027-01-02T05:33:02.798Z
---

# Project issues and goals

A Mexerica project can link to Linear. Its tasks can then open Linear issues,
and each person reads them through a Linear account they may use. This page
covers that link, the sync gate, the folders that connect a project to this
computer, and the goals a Bot can track. For the project record, read
[Projects](projects.md).

The server code is in `apps/backend/src/mexerica/project-issues/` and
`apps/backend/src/mexerica/goals/`. The Desktop screens are in
`apps/desktop/src/mexerica/project-issues/` and
`apps/desktop/src/mexerica/goals/`. The folder code is in
`apps/desktop/electron/mexerica/project-repos/` and
`apps/desktop/electron/mexerica/project-bot-folder/`.

## The Linear link

The link is one record per project, in `mexerica_project_issue_links`. It holds
ids, a scope, sync settings, a revision and a generation. Titles and issue
content are not stored. They are read from Linear when someone looks.

The scope is a Linear team, a Linear project, or the whole organization.
`inScope` in `project-issues/scope.ts` checks an issue against it. `issueFilter`
adds the scope to the Linear query as one more `and` part, so filters can narrow
the list but never widen it. A unique index on `teamId` and `projectId` allows
one link per project.

## Who may read and change

The routes sit under `/:projectId/issues`. Each request passes three checks.

1. Linear must be on. When it is off, every issues route answers 404.
2. The person must see the project. A project they cannot see answers as not
   found.
3. The role must fit. Reading needs sight of the project. Changing the link
   needs the maker or an administrator. Creating, editing and commenting need a
   role other than viewer.

`mexericaLinearConfig` in `apps/backend/src/config/mexerica-linear.ts` keeps
Linear on unless `MEXERICA_LINEAR` is `0`, `false`, `no` or `off`. The default
is on.

## Reading issues

`viewerAccount` in `project-issues/viewer.ts` picks the account that reads. It
uses the person's own Linear account in that organization. Without one, it uses
the team's Linear workspace, when its access rules let the person use it. A
person with neither gets no issues. A change always needs the person's own
account; the team workspace only reads. `readLink` turns a Linear error with a
`linear_` code into the link's access state. The request does not fail.

## Saving the link

`saveLink` in `project-issues/link.ts` writes the first link with sync and issue
creation on, and gives it a new random generation. The generation ties each
person's consent to this exact link. A new organization or scope gives a new
generation, and tasks linked under the old one stop syncing. A save with a stale
revision is refused.

`saveSync` changes only the two sync switches. The first time creation is
switched on, the record also gets `createSince`.

## The sync gate

`checkTask` in `project-issues/sync-gate.ts` runs before each sync write. It
stops in these cases:

- Linear is off. The reason is `linear_off`.
- Sync is off on the link. The reason is `sync_off`.
- The person has not agreed to the current generation. The reason is
  `no_consent`.
- The task's generation no longer matches the link. The reason is
  `link_changed`.

`mayCreate` allows a new issue only when creation is on, the person agreed to
it, the task was made after `createSince`, and the task has no issue yet.
`authorize` needs the person's own Linear account for a write. Without one, the
sync waits with `linear_own_account_required`.

## Goals

A goal is a target for a Bot's counter. It belongs to one person in one team, as
`ownerOf` in `goals/service.ts` names it. A goal counts from one of two sources.
An overdue source counts the owner's overdue items in one My tasks list. A
manual source takes a value the owner types.

The goal routes answer 404 for agent callers, CLI tokens, requests with no
browser session, and previews of someone else's conversation. `goalAccess` needs
team membership. An overdue goal also needs My tasks on for that person, through
`personalTasksEnabled`.

## Goal limits

- The deadline must be at least one minute away and at most 30 days away.
  `createGoal` checks this, using `GOAL_DAYS` and `MIN_CHECK_GAP` from
  `goals/policy.ts`.
- A person can have 20 goals at a time (`GOAL_CAPACITY`).
- A goal must be created from the owner's own chat. A channel or an archived
  conversation does not count. `ownRoom` checks this.

## How an overdue count is read

`overdueCount` in `goals/policy.ts` skips items that are completed, archived,
appointments, or have no due time. An instant counts when it is before now. A
calendar day counts when it is before today in the owner's time zone.

`checkGoal` stores each reading. Unless the deadline has passed, an automatic
goal is read at most once every 60 seconds. When the owner or the chat is no
longer available, the reading records no value.

## Changing, removing and checking a goal

`changeGoal` changes the target or the status. A goal that is closed, expired or
past its deadline answers `goal_ended`. The change carries the revision the
client read, so a stale change gets a conflict. The `remove` command deletes the
goal. A manual goal needs a value with each check, and after its deadline it
ends with no value. A `check` on a goal that is not active, not manual, or past
its deadline gets a conflict.

`sweepGoals` runs in the background. It checks up to 30 due active goals, and it
turns paused goals past their deadline into expired goals.

## Agents in the project chat

The project's own Agent answers in the project chat. A message can cite other
Agents with an `@` chip, and each chip has the form `agent:wake:<id>`. `citedIn`
in `apps/desktop/src/mexerica/project-agents/route.ts` sorts the cited ids into
the project's Agents and its own Agent.

## Repositories on this computer

A project repository can point to a folder on this computer. Nothing is moved or
copied. `placeLink` in `apps/desktop/electron/mexerica/project-repos/linked.ts`
puts a link to the folder in the project's folder, and picks a free name when
the repository's own name is taken.

`isCheckoutOf` accepts a folder only when one of its git remotes names the same
repository. `findFolders` in `project-repos/find.ts` looks only at folders the
app already wrote down for the same person and team. It links a repository when
one folder matches. When several match, the person chooses.

## The Bot folder for a project

`project-bot-folder/transport.ts` gives a project's own Bot its folder. The
server sends a grant with each message. The grant names the user, the team, the
session, the project and the folder. The app accepts it only when it expires
within 15 seconds and its session matches the message's conversation.

When the grant is accepted, the app adds one line to the prompt that names the
folder. It removes the grant before the frame reaches the Agent runtime. A
command that starts with `/` is passed on without the line.

## How it fails

- Linear off: every issues route answers 404.
- A project the person cannot see: not found. A change the role forbids:
  forbidden.
- A stale revision on a link or goal change: a conflict. The client reloads.
- A sync with no consent, no own Linear account, or a changed generation: the
  task waits or stops, and the reason is kept.

## Related pages

- [Projects](projects.md): the project record, access, the Wiki and the shared
  conversation.
- [Engine](engine.md): how a turn picks the runtime that reads the project.
