---
type: subsystem
title: Memory, skills and instructions
description: How Mexerica gives every agent shared context without extra installs — the pluggable team/personal memory store with save and search tools, the S3-backed skill store and built-in skills synced to runtimes as versioned bundles, and team, personal and Bot instructions injected into the prompt.
tags: [backend, memory, skills, instructions, prompt]
verified:
  - by: openwiki/0.9.0
    at: 2027-01-02T17:08:41.733Z
sources:
  - id: openwiki-source-3689385dcd5d5b5076d3a06d
    resource: repo://apps/backend/src/lib/agent/memory-native/error-sig.mongo.test.ts
  - id: openwiki-source-9eb177169f9cd715222d22a3
    resource: repo://apps/backend/src/lib/agent/memory-native/error-sig.test.ts
  - id: openwiki-source-55402c056b312b9cb4cf5f9e
    resource: repo://apps/backend/src/lib/agent/memory-native/error-sig.ts
  - id: openwiki-source-547065a9ee025e76326c41fe
    resource: repo://apps/backend/src/lib/agent/memory-native/store/error-sig-search.ts
  - id: openwiki-source-385809949c57785ab6b151eb
    resource: repo://apps/backend/src/lib/agent/memory-native/store/proposals.ts
  - id: openwiki-source-5e1188a3e2980a5125975301
    resource: repo://apps/backend/src/lib/agent/memory-native/store/search.ts
  - id: openwiki-source-e26b850cea5c31064c0c5852
    resource: repo://apps/backend/src/lib/agent/memory-native/types.ts
  - id: openwiki-source-a072e25c85f7f7622a1cdbc4
    resource: repo://apps/backend/src/lib/agent/memory-slots/index.ts
  - id: openwiki-source-c6914b120cad59b439619db9
    resource: repo://apps/backend/src/lib/agent/skill-store/github/assess.ts
  - id: openwiki-source-13f32e56082df6680254e262
    resource: repo://apps/backend/src/lib/agent/skill-store/github/install.ts
  - id: openwiki-source-121c12dfdd13485262ad7ef5
    resource: repo://apps/backend/src/lib/agent/skill-store/scope.ts
  - id: openwiki-source-a7eed2d6b4cc512b9e57b35b
    resource: repo://apps/backend/src/lib/agent/skill-store/service/delete.ts
  - id: openwiki-source-ec49d56ea758a5813c947078
    resource: repo://apps/backend/src/lib/agent/skill-store/service/promote.ts
  - id: openwiki-source-bd189d2b9db31b32e0d7c87d
    resource: repo://apps/backend/src/lib/agent/skill-store/service/put.ts
  - id: openwiki-source-e54807c7a9b45c9207b706c3
    resource: repo://apps/backend/src/lib/agent/skill-store/skills-s3.ts
  - id: openwiki-source-e250d0fbe5ad98eee37798fa
    resource: repo://apps/backend/src/lib/claude-code-preview/native-skills.ts
  - id: openwiki-source-330621ff5e16cf0a1f076297
    resource: repo://apps/backend/src/lib/claude-code-preview/nuphos-tools-mcp.ts
  - id: openwiki-source-05ab293c73fa18b0ee3694bb
    resource: repo://apps/backend/src/lib/instructions/prompt.ts
  - id: openwiki-source-1980834117354dbbfcd125a3
    resource: repo://apps/backend/src/mexerica/agent-prompt/identity.ts
  - id: openwiki-source-546f1a0c5a4f69c6485ca451
    resource: repo://apps/backend/src/mexerica/berga/autopilot-rules-policy.ts
  - id: openwiki-source-994b610a30e89afb2b38f368
    resource: repo://apps/backend/src/mexerica/berga/autopilot-rules-store.ts
  - id: openwiki-source-9ba5038e13d1bd3cc22d24b6
    resource: repo://apps/backend/src/mexerica/berga/autopilot-rules.ts
  - id: openwiki-source-d6a2f5e5b3ccd27a7699d5b6
    resource: repo://apps/backend/src/mexerica/berga/memory.ts
  - id: openwiki-source-0f754ca49103d5deca3c1f2f
    resource: repo://apps/backend/src/mexerica/language-prompt.test.ts
  - id: openwiki-source-540db9dc60a4e5b4f65a4046
    resource: repo://apps/backend/src/mexerica/language-prompt.ts
  - id: openwiki-source-d00b2449c1d0863fc808cbe6
    resource: repo://apps/backend/src/mexerica/memory-control/evidence.ts
  - id: openwiki-source-0f530f5a98eacd962b4e8307
    resource: repo://apps/backend/src/mexerica/memory-control/owner-dm-turn.ts
  - id: openwiki-source-a87992aed9777d538d9893df
    resource: repo://apps/backend/src/mexerica/memory-control/unattended-guard.ts
  - id: openwiki-source-b2777262cc3a38db576631ce
    resource: repo://apps/backend/src/mexerica/notebooks/store.ts
  - id: openwiki-source-ca27b34fc2a0394ec59135ae
    resource: repo://apps/backend/src/mexerica/notebooks/take-home.ts
  - id: openwiki-source-240434bb9e33ccbdc59e3509
    resource: repo://apps/backend/src/mexerica/personal-areas-tools/gate.ts
  - id: openwiki-source-2ecca034bbe3fc59d01d3762
    resource: repo://apps/backend/src/mexerica/projects/area-refs.ts
  - id: openwiki-source-1c9233d554996b85bde65244
    resource: repo://apps/backend/src/mexerica/projects/area.ts
  - id: openwiki-source-624c311e36855e5585313bf0
    resource: repo://apps/backend/src/mexerica/projects/notes.ts
  - id: openwiki-source-a9d1a31702358896edf071aa
    resource: repo://apps/backend/src/mexerica/projects/prompt.ts
  - id: openwiki-source-291d23556f8f34b941c08cb8
    resource: repo://apps/backend/src/mexerica/projects/schema.ts
  - id: openwiki-source-be91c870c6a2459c101dec46
    resource: repo://apps/backend/src/mexerica/projects/sealed.mongo.test.ts
  - id: openwiki-source-f09a30b95ea9525b36f8ca9b
    resource: repo://apps/backend/src/mexerica/projects/sealed.ts
  - id: openwiki-source-a28389e82a90b50f672d6550
    resource: repo://apps/backend/src/mexerica/skill-links/hourly-watch.ts
  - id: openwiki-source-37737b8d19b6f141b5e525dc
    resource: repo://apps/backend/src/mexerica/skill-links/watch.ts
  - id: openwiki-source-550294fd6bcbb14a23f4ab87
    resource: repo://apps/backend/src/mexerica/skill-validation/delivery.ts
  - id: openwiki-source-220b16e69b0fe33f98dd6bfb
    resource: repo://apps/backend/src/mexerica/skill-validation/problem.ts
  - id: openwiki-source-66db1dca30ca56d99c0c42dd
    resource: repo://apps/backend/src/mexerica/skill-validation/scan.ts
  - id: openwiki-source-2fa8b19b0961feaef61f6ea1
    resource: repo://apps/backend/src/routes/claude-code-runtime-skills.ts
  - id: openwiki-source-50ace6a01501ac1af8305e96
    resource: repo://apps/desktop/electron/mexerica/project-notes/current-key.ts
  - id: openwiki-source-0fdddf8d5dd61c85173fcec3
    resource: repo://apps/desktop/electron/mexerica/project-notes/key-cache.ts
  - id: openwiki-source-5f55cb0ce87403039631af7a
    resource: repo://apps/desktop/electron/mexerica/project-notes/keyring.ts
  - id: openwiki-source-04c381c57e5671910d68dccb
    resource: repo://apps/desktop/electron/mexerica/project-notes/private-notes.test.ts
  - id: openwiki-source-48d086c1111caf1fac00235f
    resource: repo://apps/desktop/electron/mexerica/project-notes/private-notes.ts
  - id: openwiki-source-ae75a900d14d02fab49749a9
    resource: repo://apps/desktop/electron/mexerica/project-notes/reset.ts
  - id: openwiki-source-fdb8ea0fa519b4924b0f593b
    resource: repo://apps/desktop/electron/mexerica/project-notes/rotation.ts
  - id: openwiki-source-f74194bf41e827ceeeff4c1e
    resource: repo://apps/desktop/src/mexerica/projects-area/berga-suggestion.test.tsx
  - id: openwiki-source-d8de7ff9f7cc961e093e70d7
    resource: repo://apps/desktop/src/mexerica/projects-area/BergaSuggestion.tsx
  - id: openwiki-source-30d350a06e34fc1c6d7cc78d
    resource: repo://apps/desktop/src/mexerica/projects-area/model.ts
  - id: openwiki-source-a859eabb6bc6901b9f1d3d50
    resource: repo://apps/desktop/src/mexerica/projects-area/suggest.test.ts
  - id: openwiki-source-27058ecf86679587888b4752
    resource: repo://apps/desktop/src/mexerica/projects-area/suggest.ts
  - id: openwiki-source-64678db908c22a994d4dc73a
    resource: repo://apps/desktop/src/mexerica/projects-area/view-state.ts
  - id: openwiki-source-35a3aaf41697535b8095a960
    resource: repo://apps/desktop/src/mexerica/projects-area/views.tsx
  - id: openwiki-source-081bd5f9350235cf2ac0039d
    resource: repo://apps/desktop/src/mexerica/projects/PrivateStartOver.tsx
  - id: openwiki-source-ac29011173900d1263c94068
    resource: repo://apps/desktop/src/mexerica/projects/ProjectNotes.tsx
  - id: openwiki-source-8ff6354fc0a5659bd5ee5fa5
    resource: repo://apps/desktop/src/mexerica/skill-problem.ts
generated: { by: "unspecified", at: "2026-12-01T18:49:58.420Z" }
---

# Memory, skills and instructions

Three kinds of standing context reach an agent session:

| Kind             | Who writes it                                   | Where it lives                      | How the agent gets it                             |
| ---------------- | ----------------------------------------------- | ----------------------------------- | ------------------------------------------------- |
| **Memory**       | agents (`save_memory`)                          | MongoDB, native memory provider     | prompt index + `memory_get` / search tools        |
| **Skills**       | built in, team admins, members, GitHub installs | S3 (`ATLAS_SKILLS_*`) + local cache | bundle synced into the runtime's skills directory |
| **Instructions** | team, each member, the Bot itself               | MongoDB (`lib/instructions/`)       | system context block in the prompt                |

## Memory

Only a verified live user turn counts as attended. A scheduled run, webhook,
delegation or unknown origin may propose a memory but cannot save, replace
or delete it directly. Even in an attended turn, Bot tools cannot change or
delete entries written or approved by the owner.

### Provider registry

`lib/agent/memory-slots/index.ts` is a registry of memory providers and the only
place that imports provider implementations; call sites resolve providers
through it. Today it registers one provider, `native`. At boot, `setup()` runs
for every registered provider so dormant stores keep valid indexes; a failing
setup marks that provider as errored and startup continues. Provider ids match
`^[a-z][a-z0-9-]{1,31}$`, with `runtime` reserved for runtime-owned collections.

`memory-slots/` also handles attribution (which turn produced or used a memory),
ingest event ids, a per-turn accumulator and conformance checks shared by any
provider.

### Native memory

`lib/agent/memory-native/` stores two shapes (`types.ts`):

- **Cases** — one concrete handling record: problem, outcome (`confirmed`,
  `partial`, `failed`), root cause, actions and evidence pointers. Sanitised
  assertions only — never raw tool output, credentials or unverified guesses.
- **Playbooks** — a reusable investigation strategy distilled from cases:
  trigger signals, an investigation path of steps with checks, traps and when
  not to use it. Status is `active`, `needs_review`, `superseded` or `rejected`.

Records have a **scope**: `team` for shared infrastructure state, operational
decisions and reusable findings, or `personal` for user-specific preferences.
The `nuphos-tools` instructions tell agents to pass the scope explicitly.

Writes go through **proposals** (`store/proposals.ts`): saving or superseding a
team record creates a proposal keyed so retries do not duplicate, and publishing
inserts the memory with a fixed id, so a crash between claim and insert is
repaired by re-publishing. Superseding resolves a lineage rather than editing in
place.

Reads (`store/search.ts`): the prompt carries a compact index of the most
relevant records; full-text search covers the entire readable set (personal pool
plus the team's team-scope records) when the index is not enough; playbook recall
returns summaries and the agent loads detail with `memory_get`. Loading a memory
bumps a relevance clock without touching `updatedAt`, so index ordering and the
cached prompt do not churn on reads.

### Matching recurring errors

Publishing a Playbook indexes deterministic signatures of the problem,
cause and signals. The signature uses the first 16 normalized words and
ignores changing details such as paths, timestamps, URLs and hashes. Exact
matches rank ahead of keyword and semantic matches, but the same team,
visibility and source exclusions still apply. Only active Playbooks qualify.
Older Playbooks without signatures remain searchable by keyword.

### Saving a channel post privately

On supported servers, choose **Take to my notebook** from a channel post
and select one of your own Bots. The server reads the original post, checks
access and stores the channel and author with the quoted text. The Bot sees
a quotation, not an instruction from its owner. No announcement is posted
to the channel. Duplicate copies and posts containing credentials are refused.

### Owner direct-message turns

When the owner posts to a Bot in their own private chat in the signed-in app,
the Bot's turn runs as a channel trigger. Memory access for that turn is
granted only if the server verified the exact owner post. Group chats,
delegations, schedules, Slack and guest access never receive this grant.

## Skills

### The skill store

A skill can be linked to a GitHub source. A background check runs every six hours
and only records that a newer version exists, for the Skills page. It never changes
the skill: the person reviews each new version before updating.

`lib/agent/skill-store/` keeps skill files (a `SKILL.md` plus scripts) in S3
under **scopes** (`scope.ts`): `global`, `teams/<teamId>`, and
`teams/<teamId>/users/<userId>` for personal skills. The bucket is the
process-level one from `ATLAS_SKILLS_*`; the resolver already accepts a team id
so a per-team bucket could be added later (`skills-s3.ts`). The backend keeps a
local cache per scope (`sync.ts`) with one sync per scope at a time and
concurrent fetches, and a revision token for cache invalidation. `merge.ts`
layers built-in, global and team skills. Personal skills are delivered separately.

Team skill routes (`routes/team-skills.ts`) expose the manifest, objects,
single object and history, plus writes, promotion and deletion
(`service/put.ts`, `promote.ts`, `delete.ts`). Skills can be installed from
GitHub at the exact commit the member previewed (`github/install.ts`), and
updates are discovered and retried (`github/updates.ts`).

### Validating external skills

GitHub installs, curated packs, updates, uploads and promotions check the
complete resulting package before accepting a write. A partial edit checks
the untouched files too, and a refused update leaves the installed version
unchanged. Removing a refused file is allowed even if other files still
prevent delivery. A new package
needs a pass to be delivered. A skill already installed with a recorded pass
keeps reaching Agents when a newer rule refuses it, and the person is asked to
keep or stop it (`installedOutcome` in `skill-validation/delivery.ts`). A skill
found to send credentials away or hide instructions stops by itself. A legacy
package without a recorded pass must pass a current check, except when only the
newer rule on SVG images refuses it; then the person is asked too. An
administrator decides for a team skill, and each person for their own
(`mexerica/skill-alerts/`). Built-in
skills are not subject to this external-content check.

A refused GitHub preview row shows the skill's name only if it passes a
separate check; otherwise the row uses a numbered label. Refused rows omit
the source path, description and attachment names. Clients use known reason
codes rather than displaying text from the source. An inconclusive check
asks the member to confirm that the files are text.

### Built-in skills

`lib/agent/builtin-skills/skills/` ships the skills every team has: cloud and
infra CLIs (aws, gcloud, azure, kubectl, helm, argocd, fluxcd, eksctl, …),
devtools (github, gitlab, linear, jira, sentry, posthog, grafana, …), Mexerica's
own APIs (`nuphos-api`, `nuphos-boards`, `nuphos-dashboards`,
`nuphos-database`, `triggers`, `file-transfer`) and workflows such as
`monitoring-workflow` and `soc2-incident-report`. `_runtime/settings.json`
carries agent CLI settings applied in the runtime. Install scripts under
`skills/*/scripts/install.sh` have a separate job in the inherited workflow.

### Delivering skills to a runtime

Runtimes pull a **bundle** from `GET /internal/claude-code-runtime-skills/:teamId`
(`routes/claude-code-runtime-skills.ts`), authenticated with a runtime-skills
token whose `teamId` must match. Without `scope` it returns the team bundle
(built-in, global and team skills, `nativeSkillBundle`). With `?scope=personal`
it returns the personal skills of the member the credential names (automation
actors get an empty bundle). Responses carry the verified bundle revision as an `ETag`.
A matching `If-None-Match` returns `304` without sending the bundle. The native
runtime still checks the external bytes first, even when it can reuse a
previously assembled shared bundle with the same verified fingerprint.
A bundle is capped at 2,000 files (`MAX_RUNTIME_SKILL_FILES` in
`native-skills.ts`); a single GitHub-installed skill may use at most half of it.
On the runtime side, `nuphos-sync-skills` swaps the bundle in atomically (see
[Runtime image](../runtime/runtime-image.md)).

## Instructions

The prompt uses the person's app language for titles and questions. A valid
client time zone adds the local calendar date and zone; a missing or invalid
zone contributes no such context. A delegated Task is told to report a useful
result, readiness for review or a material blocker to its parent.

`lib/instructions/` stores **team** and **personal** standing instructions, and a
Bot's own instructions live on its conversation (written by the Bot through
`update_self`). `prompt.ts` renders the enabled ones for a member into a system
context block, failing soft so an outage never blocks a conversation:

- Team and personal instructions go inside `<nuphos_instructions>`.
- A Bot's identity is rendered **outside** that block, because the agent wrote
  it itself and it must not borrow the authority of instructions a person
  configured. Agent-written text cannot open or close a Mexerica block: its `<nuphos_`
  is written as `&lt;nuphos_`.
- Agents read the system prompt only when a session starts, and neither Claude
  Code nor Codex replaces it on `session/load`. So when instructions change, the
  next turn carries the current ones in the prompt until the runtime accepts that
  turn; only then is the change recorded as given.

## Projects and project memory

A team project groups GitHub repositories, one branch per repository, instructions
and visibility rules. A rename keeps the original working folder. The project
prompt supplies context to its tasks and Bots; it does not grant repository access.
For shared notes and decisions, open Projects in Desktop. The server
checks current visibility on read and edit rights on write. A conflicting edit
must be reconciled, not silently overwritten. Project notes are distinct from
personal memory and from the agent's general memory proposals.

### Personal project groups

On supported servers, Desktop's Projects page groups tasks and linked Capy
conversations by project. Each person controls their own groups and ordering.
The **Loose** section holds ungrouped work. Removing a group keeps the tasks.
Starting a task from a group files it there; if that group no longer exists,
the task remains in Loose. Each person can have up to 50 groups and 2,000
placements per project. Within a group, pending questions appear first.

Berga can suggest a group when at least two of the person's own loose
Mexerica tasks share a meaningful word in their titles. Desktop computes
the suggestion locally, excluding imported work, existing groups and common
words. Accepting creates the group and moves only the tasks shown. Dismissing
it stores the task combination on that computer, keeping the last 100
dismissals. No titles are sent for analysis.

Projects starts in list view and remembers the chosen view. Cards show status,
who is doing the work and one action. For a waiting native task, the action
names the next step when exactly one kind of request is pending.
On the board, dragging between group
columns changes only the grouping. Status columns put waiting work first
and do not support dragging.
See [Project task actions](../desktop/agent-chat-ui.md#project-task-actions)
for instructions, stopping work and following up on linked tasks.

The backend returns only work the person can still file in that project.
It checks the project of a linked Capy conversation. Losing project access
or leaving the team clears that person's layout.

### Private project notes

When supported, **Only me** keeps a note separate from shared project memory.
Desktop encrypts it locally with a key from the author's [Vault](data-model-and-persistence.md#the-mexerica-vault).
Only the signed-in author can fetch the encrypted note; the server cannot
search its text or send it to agents. A new computer must join the Vault and
verify an unfamiliar keyring by comparing its code with a trusted device.
Losing every enrolled device makes these notes unrecoverable.

Desktop can restore an overwritten or missing keyring from its retained copy.
Without a valid copy it refuses an incomplete keyring. Removing this device
from the Vault also removes its retained keys. Desktop flags older versions
of notes it has already superseded.

When a reader leaves, Desktop rotates the key and re-encrypts existing notes.
An interrupted rotation resumes on the next read and keeps the old key until
no notes depend on it. A write rejected for an outdated key is encrypted again
and retried once. If every copy is lost, **Start over** requires confirmation:
it creates a new key and deletes the person's old private notes for that team.
It does not recover their contents.

When another device starts over, Desktop asks the person to compare codes
instead of writing the old keyring back. After confirmation it keeps previous
keys locally only to open surviving old notes. Later rotations preserve the
checks for retired keys without retaining those obsolete keys.

Deleting unreadable notes by key cannot target the current key. The server
commits the deletion and its record together, keeping the last 20 records
with the time, key identifier and count, never the note text. A request that
deletes nothing creates no record.

### Berga and personal areas

Berga and Bots can use the person's own tasks, people and notes, and read and
save their own personal memories. The tools are listed only when the person's
area is on, and they are checked again on each call. Access is limited to the
signed-in owner's records; team data is not returned, and a search reads only
personal memory.

## Berga operational rules

In **Stalled tasks → Rules**, choose **Learn from my tasks** to look for
patterns in your recent private task messages.
The search respects memory pauses and exclusions and has a 30-second
cooldown. Review each quotation and open the source task before enabling
or dismissing the suggestion. Nothing activates automatically.

The server stores rules separately from agent memories and allows up to
12 active rules per person per team. It rechecks the sources on activation.
Deleting, sharing or excluding a source hides the affected suggestion;
active rules remain visible without the affected quotation. Dismissing or
revoking a rule prevents reuse of the same messages in later suggestions.
Revocation remains available while learning is paused. See
[stalled-task diagnosis](../architecture/system-overview.md#berga-stalled-tasks).

## Related

- How the prompt and MCP servers reach a session: [ACP bridge](acp-runtime-bridge.md).
- Bot identities and `update_self`: [Bots and channels](bots.md).
