---
type: feature
title: Inbox and questions
description: How an Agent asks a person something and gets an answer back — the personal inbox with Slack and Asana, kept answers, quick questions, scheduled group questions, questions about one excerpt, files and pictures on a question, plans that wait for approval, and the approval and request screens in Desktop.
tags: [inbox, questions, answers, approvals, plans, files, desktop]
generated: { by: "unspecified", at: "2027-01-02T00:00:00.000Z" }
sources:
  - id: openwiki-source-601ce29484e00526c63bf9ea
    resource: repo://apps/backend/src/config/mexerica-decision-files.ts
  - id: openwiki-source-fb3744ea721d87feb5ca0349
    resource: repo://apps/backend/src/config/mexerica-personal-inbox.ts
  - id: openwiki-source-afcb1dedca0ff2387fc06fcd
    resource: repo://apps/backend/src/mexerica/decision-answer-files/scope.ts
  - id: openwiki-source-e21740009296a10d7e379c9e
    resource: repo://apps/backend/src/mexerica/decision-answer-files/validate.ts
  - id: openwiki-source-c7b3a793d89bc802e5266c94
    resource: repo://apps/backend/src/mexerica/excerpt-question/service.ts
  - id: openwiki-source-9596560e09754939a9017fbb
    resource: repo://apps/backend/src/mexerica/group-questions/delivery.ts
  - id: openwiki-source-f8dddf6dfbe45b189b6ac903
    resource: repo://apps/backend/src/mexerica/group-questions/schedule.ts
  - id: openwiki-source-5717dbdc9c401283dec3bc5e
    resource: repo://apps/backend/src/mexerica/personal-inbox/availability.ts
  - id: openwiki-source-e0b947e2fc0d328e749958a9
    resource: repo://apps/backend/src/mexerica/personal-inbox/replies.ts
  - id: openwiki-source-7f839c403c644345b03b1df0
    resource: repo://apps/backend/src/mexerica/plan-first/gate.ts
  - id: openwiki-source-587eeada56fb92fae6ab6e93
    resource: repo://apps/backend/src/mexerica/plan-first/runtime.ts
  - id: openwiki-source-8730d739217e69d2ffec8421
    resource: repo://apps/backend/src/mexerica/plan-first/stages.ts
  - id: openwiki-source-f4ce8bbafa4692acff932b8f
    resource: repo://apps/backend/src/mexerica/quick-question/routes.ts
  - id: openwiki-source-f97f88a2aec148efce9fa857
    resource: repo://apps/backend/src/mexerica/saved-answers/routes.ts
  - id: openwiki-source-9c44a655ded9985490183d3a
    resource: repo://apps/backend/src/mexerica/saved-answers/service.ts
verified:
  - by: openwiki/0.9.0
    at: 2027-01-02T05:24:43.852Z
---

# Inbox and questions

An Agent often needs a person to decide something. It asks with a card that
holds a question and, often, options. This page covers how a question reaches a
person and how the answer comes back. It also covers the personal inbox, where
items from outside services wait for a reply.

The server code is in `apps/backend/src/mexerica/personal-inbox/`,
`saved-answers/`, `quick-question/`, `group-questions/`, `excerpt-question/`,
`decision-answer-files/`, `option-images/` and `plan-first/`. The Desktop code
is in folders with the same names under `apps/desktop/src/mexerica/`, plus
`approvals/`, `question-drafts/` and `my-requests/`.

## Personal inbox

The inbox lists a person's own Slack and Asana items. It is on by default.
`mexericaPersonalInboxConfig` in
`apps/backend/src/config/mexerica-personal-inbox.ts` turns it off when
`MEXERICA_PERSONAL_INBOX` is `0`, `false`, `no` or `off`. The Slack and Asana
apps read their own client values. They are separate from the apps the Agents
use.

`inboxAvailable` in `personal-inbox/availability.ts` needs three things: the
switch is on, the sealing key exists, and the callback address is set.

Accounts, pending items and marks are stored in `mexerica_inbox_accounts`,
`mexerica_inbox_pending` and `mexerica_inbox_marks`. The team routes in
`personal-inbox/routes.ts` start and complete a sign-in. They also follow an
account, set its gap, and remove it.

A reply carries an operation id. A second send with the same id and the same
text returns the first result. The same id with a different account, key or text
gets a conflict. A send still marked `sending` after 60 seconds is treated as
lost.

## Kept answers

A kept answer keeps the answer to a question the person already closed. The
switch is `mexericaSavedAnswers` in `apps/backend/src/config.ts`, read from
`MEXERICA_SAVED_ANSWERS`. It is on by default. When it is off, the routes
answer 404.

Only the signed-in app can call the routes. `createSavedAnswerRoutes` refuses
any other caller with 403. `answered` in `saved-answers/service.ts` refuses a
question that came from a cited Agent's side conversation in a project, a
conversation that read the browser, or an answer that looks sensitive.

Each kept answer has one scope: an Agent, a project or the team. A list returns
at most 500 answers, newest first. Desktop shows them in the memories and
instructions screen. `used.ts` shows the step in a conversation where a kept
answer was used.

## Quick questions

A quick question is one answer from the person's own AI. It has no Agent, no
tools and no history. The route is `/mexerica-quick-question`, mounted in
`apps/backend/src/index-app.ts`. An older server answers 404, and the app then
offers nothing.

The route answers 404 to an agent run, a command-line token, or a request with
no session. Web research is optional, and the person turns it on. The service is
`quick-question/service.ts`. The Desktop dialog is `QuickQuestionDialog.tsx`.

## Scheduled group questions

A group question is a question that a group Agent asks at a set time. The switch
is `mexericaGroupQuestions` in `apps/backend/src/config.ts`. It defaults to on
and reads `MEXERICA_GROUP_QUESTIONS_ENABLED`.

`questionRequest` in `group-questions/schedule.ts` limits the text to 2,000
characters. `scheduleQuestion` refuses a time that is not in the future and a
time zone that is not valid. It checks the group and the chosen Agent before it
saves the question, and a failed check is a conflict.

`deliverGroupQuestions` in `group-questions/delivery.ts` takes one due reminder
at a time. It moves the reminder's retry time forward while it works. The
reminder then ends as `delivered`, or as `failed` with a reason.

## Questions about one excerpt

A person can ask about one excerpt of a conversation. The route is
`/excerpt-question` in `apps/backend/src/mexerica/chat-summary/routes.ts`. The
answer is limited to 2,200 characters. Each person may ask six times a minute. A
channel, or a chat the person cannot reply to, is refused.

## Files on a question

A question can carry files only when `MEXERICA_DECISION_FILES` is on. The
default is off. `mexericaDecisionFilesConfig` in
`apps/backend/src/config/mexerica-decision-files.ts` reads it.
`decisionFilesEnabled` in `apps/backend/src/mexerica/decision-files.ts` checks
it when a question is asked.

A free-answer card accepts files only in a private conversation. That means one
owner, no channel, no public access, no external source and no guest Agent.
`privateAnswerConversation` in `decision-answer-files/scope.ts` checks this.

`validateAnswerAttachments` in `decision-answer-files/validate.ts` looks up the
uploads in the answerer's own conversation and question. It refuses an answer
that has neither a file nor a text or choice. Desktop shows the file row in
`AnswerFilesRow.tsx`.

## Option pictures and details

A question's option details are kept on the question. A closed question keeps
them too, so the owner can read them later. `closedDetails` in
`option-images/closed.ts` builds that record. Desktop shows an option picture
with `OptionPicture.tsx`.

## Plans that wait for approval

A plan-first request asks the Agent to plan before it changes anything. The
providers are `claude-code`, `codex`, `opencode` and `pi`. They are listed in
`plan-first/runtime.ts`.

`startPlanFirst` in `plan-first/stages.ts` moves the conversation to a copy of
the project folder and sets the stage to `planning`. `planReady` moves it to
`waiting` when the plan is ready. `approvePlan` sets it to `approved` with one
conditional write, so a second click or a second server cannot approve the same
plan. It then points the workspace back at the original folder.

While a plan waits, `planFirstGate` in `plan-first/gate.ts` refuses every call
that is not a read. A request for a token or credentials is not a read, so it is
refused too.

## Approvals and requests in Desktop

`whatItAsks` in `approvals/what-it-asks.ts` turns an approval request into the
words its card shows. It reads a payment first, then changed files, then the
command. `ExpiredApprovals.tsx` reads the same words for requests that ran out.

`my-requests/requests.ts` lists the requests a person made. `matchRequest` finds
a request by its text and its attachment name.

## Limits

- An inbox reply can be retried with the same operation id only for the same
  account, key and text.
- A group question can be scheduled only for a time in the future.
- An excerpt question answers one excerpt, at most 2,200 characters.
- A kept answer list shows at most 500 answers.

## How it fails

- Inbox switch off, no sealing key, or no callback address: the inbox is not
  available.
- Saved answers off: 404. A call that is not from the app: 403.
- A quick question from an agent run or a command-line token: 404.
- A group question whose group or Agent cannot be used: a conflict.
- A plan decided twice, or changed since it was read: a conflict, and the plan
  must be read again.
- A plan still waiting: every call that is not a read is refused.

## Related pages

- [Skyberga](skyberga.md): the on-screen assistant, which asks its own questions
  before it sends, deletes or pays.
- [Projects](projects.md): project folders and the shared conversation that
  holds cited Agents.
- [Engine](engine.md): the runtimes that a plan and a quick question run on.
