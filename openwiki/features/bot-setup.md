---
type: feature
title: Bot setup
description: The tools a person uses to set up a Bot before they trust it — sample-case interviews, a comparison of old and new instructions, saved instruction versions, importing a Bot from another platform, questions one Bot asks another, and the Maintenance specialist. Covers where each part lives, its limits, its switch and how it fails.
tags: [bots, instructions, interviews, migration, specialists, questions, desktop]
generated: { by: "unspecified", at: "2027-01-02T00:00:00.000Z" }
sources:
  - id: openwiki-source-91326e5a471587b59cb76190
    resource: repo://apps/backend/src/config/agent.ts
  - id: openwiki-source-fdebe9243d506604db990732
    resource: repo://apps/backend/src/config/mexerica-bot-questions.ts
  - id: openwiki-source-e328f2cf6f24b2f00097e336
    resource: repo://apps/backend/src/config/mexerica-instruction-compare.ts
  - id: openwiki-source-951e7b3365e2e84e9f884936
    resource: repo://apps/backend/src/config/mexerica-specialists.ts
  - id: openwiki-source-7e5b817c9933dd22f540c77c
    resource: repo://apps/backend/src/mexerica/bot-interview/ask.ts
  - id: openwiki-source-99354837ccc8b08e16484771
    resource: repo://apps/backend/src/mexerica/bot-interview/store.ts
  - id: openwiki-source-944be0b8cc409f45fd447847
    resource: repo://apps/backend/src/mexerica/bot-migration/admission.ts
  - id: openwiki-source-a23b5ad6d95ce435881167ca
    resource: repo://apps/backend/src/mexerica/bot-questions/pass.ts
  - id: openwiki-source-7d9f35efea481913227c5642
    resource: repo://apps/backend/src/mexerica/instruction-compare/offer.ts
  - id: openwiki-source-6c961f56027987cabc29ab13
    resource: repo://apps/backend/src/mexerica/instruction-compare/routes.ts
  - id: openwiki-source-443a8b3de4333b1a78bfe9e3
    resource: repo://apps/backend/src/mexerica/instruction-compare/run.ts
  - id: openwiki-source-d03efbaf67f619eace8260dc
    resource: repo://apps/backend/src/mexerica/instruction-compare/store.ts
  - id: openwiki-source-53bfcab0677bfdc3b95092e8
    resource: repo://apps/backend/src/mexerica/instruction-versions/routes.ts
  - id: openwiki-source-ee28e9da12949e4d3f5f4457
    resource: repo://apps/backend/src/mexerica/instruction-versions/store.ts
  - id: openwiki-source-42f3af0ea72a58bfcaa956b5
    resource: repo://apps/backend/src/mexerica/specialists/maintenance.ts
  - id: openwiki-source-7a35b1dda05170dfb975b151
    resource: repo://apps/backend/src/mexerica/specialists/report.ts
  - id: openwiki-source-8f380c1691316e68f737e726
    resource: repo://apps/backend/src/mexerica/specialists/store.ts
verified:
  - by: openwiki/0.9.0
    at: 2027-01-02T05:26:41.431Z
---

# Bot setup

A Bot is an AI with standing instructions, a runtime and a place to work. This
page covers the parts a person uses to check a Bot before relying on it. It
covers interviews with sample cases, a comparison of old and new instructions,
saved versions of instructions, and importing a Bot from another platform. It
also covers the questions one Bot asks another, and the Maintenance specialist.

The server code is in `apps/backend/src/mexerica/bot-interview/`,
`instruction-compare/`, `instruction-versions/`, `bot-migration/`,
`specialists/` and `bot-questions/`. The Electron side of the import is in
`apps/desktop/electron/mexerica/bot-migration/`. The Desktop dialogs are in the
folders with the same names under `apps/desktop/src/mexerica/`.

## Interviews with sample cases

An interview runs sample cases against a Bot. Each case has a title, a prompt
and a thing to watch for. The cases are kept in `mexerica_bot_interviews`. Only
the owner of the Bot reads a case or its answer.

`MAX_INTERVIEWS` in `bot-interview/store.ts` keeps at most 50 cases per Bot. A
case still running after `INTERVIEW_STALE_MS` (150 seconds) is marked failed
with a timeout.

The routes sit under `/conversations/:sessionId/interviews` in
`bot-interview/routes.ts`. They list, start, suggest, cancel, review and adjust
cases. Each case asks one question to the AI the Bot already runs on. The
question runs in a session that cannot use tools, through `askInterview` in
`ask.ts`. It stops after `ASK_TIMEOUT_MS`, which is 120 seconds. `canInterview`
checks that the Bot's runtime can answer without tools.

## Comparing old and new instructions

A comparison answers the same sample cases twice, once with the previous
instructions and once with the new ones. The person then chooses, case by case,
which answer is better. The two sides are labelled `a` and `b`. `drawSide` in
`instruction-compare/run.ts` draws the side for each case at random. The side
that holds the new text stays hidden until every case has a choice.

The switch is `MEXERICA_INSTRUCTION_COMPARE` in
`apps/backend/src/config/mexerica-instruction-compare.ts`. It is on by default.
When it is off, the routes answer 404.

A comparison uses between 3 and 5 approved cases (`MIN_CASES` and `MAX_CASES` in
`offer.ts`). The answers are asked one after another. The list keeps the 20 most
recent comparisons, and the store is `mexerica_bot_comparisons`.

## Saved instruction versions

Each saved version of a Bot's standing instructions is written in the same
transaction as the instructions. Versions are kept in
`mexerica_bot_instruction_versions` by `instructionVersions` in
`instruction-versions/store.ts`. At most 50 versions are kept per Bot
(`MAX_INSTRUCTION_VERSIONS`). The oldest ones are removed as new ones arrive.

The routes list, read, delete and restore a version under
`/conversations/:sessionId/instructions/versions`. A restore makes the saved
text the Bot's current instructions, unless that text is already in use.

## Importing a Bot from another platform

A migration bundle is marked with `application: 'mexerica-migration'`, and it
names its origin as `openbot` or `grok-bot`. `migrationSource` in
`bot-migration/contract.ts` checks that shape.

`requireMigrationAccess` in `bot-migration/admission.ts` allows the import only
when `MEXERICA_BOT_MIGRATION` is on and the person is signed in. The switch
defaults to on. Otherwise the answer is 403.

Each selected model must come from the destination's own list of model ids.
`checkMigrationModels` refuses a model that is repeated, or that the selection
does not name.

On the Desktop, the bundle is read and converted in a worker thread. The worker
is started in `apps/desktop/electron/mexerica/bot-migration/ipc.ts`.

## Maintenance specialist

The Maintenance specialist checks disk space on the person's own Macs. It stays
out of every list, and it runs when the person or their Berga calls it. Its
settings are in `apps/backend/src/config/mexerica-specialists.ts`.

- `MEXERICA_MAINTENANCE_BOT` turns the specialist on. It defaults to on.
- `MEXERICA_MAINTENANCE_CLEANUP` turns on the cleanup offer. It defaults to on.

The routes are in `apps/backend/src/routes/mexerica-specialists.ts`. They answer
`capabilities`, the maintenance setting, analyses and cleanups. Every route
requires a signed-in person.

`analyzeSpace` in `specialists/maintenance.ts` answers 404 when the specialist
is off. `diskReport` in `specialists/report.ts` accepts only disk areas from a
closed list, so a path or a name sent by the Desktop is refused. `keepCleanup`
accepts a cleanup only for one of the person's own Macs. Runs are kept for 90
days, because the index on `at` removes older runs.

## Questions between Bots

One Bot can ask another Bot a question. `askBot` and `planQuestion` in
`bot-questions/ask.ts` handle the question. `nextPass` in
`bot-questions/pass.ts` counts the passes of a chain. A chain stops after
`MAX_PASSES`, which is 3. At most `MAX_WAITING`, which is 20, replies can wait
at one time.

`refuse` in `bot-questions/refusal.ts` builds the refusal for a question that is
stopped. A reason such as `passes` carries the limit that was reached.

The per-day cap is `MEXERICA_BOT_QUESTIONS_PER_DAY`. It defaults to 200 and must
be between 1 and 10,000. `MEXERICA_BOT_QUESTION_LIMITS` turns the limits on. It
defaults to on.

## Limits

- Interviews: 50 cases per Bot, and 120 seconds for one answer.
- Comparisons: 3 to 5 cases, and 20 kept per Bot.
- Instruction versions: 50 per Bot.
- Bot questions: 3 passes per chain, 20 waiting replies, 200 per day by default.

## How it fails

- A comparison with the switch off: 404.
- A migration without a signed-in person, or with the switch off: 403.
- A model outside the destination's list, or one repeated: refused before the
  Bot is made.
- A Maintenance analysis with the specialist off: 404.
- A Maintenance cleanup on a device that is not one of the person's Macs: 404.
- A Bot question past its pass limit: refused.

## Related pages

- [Projects](projects.md): project folders and the Bots that work in them.
- [Inbox and questions](inbox-and-questions.md): how an Agent asks a person for
  a decision.
- [Engine](engine.md): the runtimes a Bot runs on, and how a turn picks one.
