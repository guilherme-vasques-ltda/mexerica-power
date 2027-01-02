---
type: feature
title: Projects
description: Team Projects on the server — a project holds GitHub repositories, instructions and rules, and who sees it; tasks and Bots open inside it. Covers the project record, access rules, the Bot move, groups, Wiki, Vault choices, the shared conversation, deliverables and issue links, with the flags that switch each part on.
tags: [projects, teams, access, wiki, vault, deliverables, desktop]
generated: { by: "unspecified", at: "2027-01-02T00:00:00.000Z" }
sources:
  - id: openwiki-source-285debd9e1273ddf4e5c523f
    resource: repo://apps/backend/src/config/mexerica-memory.ts
  - id: openwiki-source-6cd186f5cace577bd41094c2
    resource: repo://apps/backend/src/mexerica/projects/access.ts
  - id: openwiki-source-1c9233d554996b85bde65244
    resource: repo://apps/backend/src/mexerica/projects/area.ts
  - id: openwiki-source-a890ddf405f2d40f1dcbc224
    resource: repo://apps/backend/src/mexerica/projects/conversation.ts
  - id: openwiki-source-6dd8dca8f4e7578034a2290a
    resource: repo://apps/backend/src/mexerica/projects/routes.ts
  - id: openwiki-source-291d23556f8f34b941c08cb8
    resource: repo://apps/backend/src/mexerica/projects/schema.ts
  - id: openwiki-source-9c979c066810cfca64e5d1db
    resource: repo://apps/backend/src/mexerica/projects/service.ts
  - id: openwiki-source-1704e4432cc48ea458585312
    resource: repo://apps/backend/src/mexerica/projects/store.ts
  - id: openwiki-source-4eec67d1f5e14aff8e964aae
    resource: repo://apps/backend/src/mexerica/projects/talk/access.ts
  - id: openwiki-source-63b2a64097c43beb08e337a4
    resource: repo://apps/backend/src/mexerica/projects/talk/store.ts
  - id: openwiki-source-99dc352d2216eba59a2608d2
    resource: repo://apps/backend/src/mexerica/projects/vault/gate.ts
  - id: openwiki-source-995cff3967c974fc32bbcb27
    resource: repo://apps/backend/src/mexerica/projects/wiki/due.ts
  - id: openwiki-source-01374ec23ad6616c1f7ed029
    resource: repo://apps/backend/src/mexerica/projects/wiki/store.ts
  - id: openwiki-source-024a1788877141be851b3448
    resource: repo://apps/backend/src/routes/teams.ts
verified:
  - by: openwiki/0.9.0
    at: 2027-01-02T03:47:46.168Z
---

# Projects

A Mexerica project is a team's shared workspace. It names one or more GitHub
repositories, each on one branch, and it holds the instructions and rules that
every AI working in it follows. Tasks and Bots open inside a project. A project
also has its own Wiki, a Vault choice per person, an optional shared
conversation, deliverables, and links to issues.

The server side lives in `apps/backend/src/mexerica/projects/`. The Desktop
screens live in `apps/desktop/src/mexerica/projects-area/` and in the
`project-*` folders beside it. Each sub-area has its own folder and store. They
meet only through the project record.

## What a project holds

`ProjectDoc` in `projects/schema.ts` is the project record. It holds:

- `name`, a `category`, and a `folder` that is fixed when the project is made.
- `repos`, a list of `{ fullName, branch }` items. `useWithBots: false` keeps a
  repository linked while its tasks and Bots stop getting it.
- `instructions`, up to 8,000 characters, and `rules`, up to 30 rules of 400
  characters each. Only an active rule reaches the project's tasks and Bots.
- `visibility`, one of `team`, `private` or `members`, with `memberIds`.
- `revision`, which counts saves, and `createdBy`.

The collection is `mexerica_projects` (`projects/store.ts`). Its store has a
unique index on `teamId` and `folder`, and an index on `memberIds`.

## Who sees and edits a project

`canSeeProject` in `projects/access.ts` decides visibility:

- `team`: every member of the team sees it.
- `members`: the maker and the people in `memberIds` see it.
- `private`: only the maker sees it.

`canEditProject` lets the maker or a team administrator change a project.
Viewers cannot create or edit one. Only the maker changes `rules`, and the
service checks that before any write.

The routes are mounted once, at `/teams/:teamId/mexerica-projects`, from
`apps/backend/src/routes/teams.ts`. Agent runs and agent CLI tokens get
`project_people_only` from the route middleware in `projects/routes.ts`.
Projects are managed by people, never by an AI acting for them.

## Main path: making and changing a project

1. A person posts a name, the repositories and the visibility. `createProject`
   in `projects/service.ts` builds the folder with `folderFor` and writes the
   record.
2. If the folder is taken, `createProject` tries numbered folders, up to twenty
   names, then adds a random suffix. A unique index makes the last check.
3. A `PATCH` runs `updateProject`. It compares the sent `expectedRevision` with
   the stored one. A stale save gets `project_changed` (HTTP 409), and the app
   must refresh.
4. When instructions or repositories change, the Wiki is marked due through
   `wikiDue` in `projectDataDeps` (`projects/cleanup.ts`).
5. A `DELETE` runs `deleteProject`. It records a deletion in
   `mexerica_project_deletions` before it removes anything. If a later step
   fails, the sweep finishes the deletion.

## Tasks and Bots inside a project

A task takes its project with its first message. `placeNewTask` in
`projects/conversation.ts` writes `mexericaProjectId` only when the task has no
project yet, the sender is its owner, and the owner can see the project.
Anything else leaves the task where it is, and the turn still runs.

A Bot moves with `moveBot` in the same file. Only the Bot's owner moves it. A
Bot that others talk to (public, in a channel, external, with teammates, or open
for replies) can join only a project with `visibility: team`. Otherwise the
route answers `project_bot_shared`. A project-owned Bot cannot be moved by hand.

Inside a project, each person keeps a private layout of groups and placements
(`projects/area.ts`). Groups live in `mexerica_project_groups` and placements in
`mexerica_project_placements`. Moving a task between groups changes only that
layout. A task in no group sits in "Soltas".

## The Wiki

`projects/wiki/` keeps one book per project, written by the owner's own AI. The
collections are `mexerica_project_wikis` and `mexerica_project_wiki_versions`.

- A change marks the Wiki due. `wiki/due.ts` holds the timing: a 15 minute calm
  period, a two hour maximum wait, and at most three books written at once by
  one server.
- A run takes a lease of 10 minutes (`WIKI_LEASE_MS` in `wiki/store.ts`). The
  claim is one `findOneAndUpdate`, so two runs do not write the same book.
- `startProjectWikiJobs` starts a sweep every minute and a check of repository
  heads every ten minutes. `apps/backend/src/index-app.ts` calls it at startup.

## The Vault choice

Each person chooses which of their own Vault items a project may use. The choice
is stored in `mexerica_project_vault_choices` as item ids, never names or
values. `vaultGate` in `projects/vault/gate.ts` checks it on every turn and only
takes items away. An item that cannot be read passes nothing.

## Shared conversation

A shared project can have one conversation. Messages go to
`mexerica_project_talk_messages`, and one run per message, sender and Agent goes
to `mexerica_project_talk_runs` (`projects/talk/store.ts`). A `private` project
is refused (`sharedProject` in `talk/access.ts`), and the conversation keeps at
most 2,000 messages.

## Deliverables and issue links

Deliverables live in `mexerica_project_deliverables`, with their versions,
comments and corrections in their own collections. A deleted deliverable goes to
the trash and stays there for `DELIVERABLE_TRASH_DAYS`, 30 days. Issue links are
kept in `mexerica_project_issue_links`, `mexerica_project_issue_tasks` and
`mexerica_project_issue_consents`. The apps show the issue feature only when the
server reports it, which depends on `linearEnabled`.

## Switches

These are read in `apps/backend/src/config/mexerica-memory.ts` and
`mexerica-deliverables.ts`.

| Variable                        | Default | Turns off                                       |
| ------------------------------- | ------- | ----------------------------------------------- |
| `MEXERICA_PROJECT_NOTES`        | `true`  | the "Só eu" notes routes                        |
| `MEXERICA_PROJECTS_AREA`        | `true`  | groups, the area and project-linked tasks       |
| `MEXERICA_PROJECT_WIKI`         | `true`  | the Wiki routes and the sweep                   |
| `MEXERICA_PROJECT_TALK`         | `false` | the shared conversation                         |
| `MEXERICA_PROJECT_MANAGEMENT`   | `true`  | the page that lists every project               |
| `MEXERICA_PROJECT_VAULT`        | `true`  | the Vault page; choices already made still hold |
| `MEXERICA_PROJECT_DELIVERABLES` | `true`  | deliverable routes (404 when off)               |
| `MEXERICA_DELIVERABLE_COMMENTS` | `true`  | comments on deliverables                        |

The Desktop shows the Projects area only when the server announces it. Without
that, `ProjectsPage` in `projects-area/ProjectsPage.tsx` shows a "not available
on this server yet" message.

## What is easy to break

- Access is checked in several places: the list route, the single-project
  route, the conversation route and the Vault choice. A new route that reads a
  project must use `canSeeProject` or its own check, never only the team id.
- A write that depends on who sees a project must check again inside the write.
  `holdTalk` in `talk/access.ts` does this for messages.
- Instruction and repository changes must mark the Wiki due. Without it the book
  keeps describing the old project.
- The folder is fixed at creation. Renaming a project never moves its clone.
- Turning a switch off hides the screen but deletes nothing. Stored choices,
  Wiki books and deliverables stay until their own deletion runs.

## Related pages

- [Bots](../backend/bots.md) and [Conversations and turns](../backend/conversations-and-turns.md) cover the Bot and task side.
- [Data model and persistence](../backend/data-model-and-persistence.md) explains how collections are named and cleaned.
- [Authentication and identity](../backend/auth-and-identity.md) covers team roles.
- [Features index](index.md) lists the other feature pages.
