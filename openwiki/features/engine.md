---
type: feature
title: Engine
description: The embedded engine (`mexerica-engine`) that runs an Agent on a computer without an outside CLI, how a turn picks between it and the external agent CLIs, the Desktop local runtime host that runs it, the activation rules, the removal switch, and where the engine stands next to Pi.
tags: [engine, runtime, desktop, cli, agents, pi]
generated: { by: "unspecified", at: "2027-01-02T00:00:00.000Z" }
sources:
  - id: openwiki-source-9cbadc6dcb63392414974201
    resource: repo://apps/backend/src/config.ts
  - id: openwiki-source-2df253f922a2295ea0185cd3
    resource: repo://apps/backend/src/config/off-by-default.json
  - id: openwiki-source-86532929405859c57d97507a
    resource: repo://apps/backend/src/mexerica/engine/choice.ts
  - id: openwiki-source-eea50d04dd18b81565f63a03
    resource: repo://apps/backend/src/mexerica/engine/report.ts
  - id: openwiki-source-dd68480dad0f4b5449c7cce0
    resource: repo://apps/backend/src/routes/agent/chat-preview-turn.ts
  - id: openwiki-source-26b252ba7274a55180612aea
    resource: repo://apps/cli/src/mexerica/engine.rs
  - id: openwiki-source-bd1d81836c4e48bcd70b4c6b
    resource: repo://apps/desktop/electron/main/mexerica/engine/activation.ts
  - id: openwiki-source-3809eac3609db9b8847ba9fb
    resource: repo://apps/desktop/electron/main/mexerica/engine/native-conversation.ts
  - id: openwiki-source-0cdaee3ada8a435255f1938a
    resource: repo://apps/desktop/electron/main/mexerica/engine/native-provider-selection.ts
  - id: openwiki-source-a16f5de37059f355e88bf391
    resource: repo://apps/desktop/electron/main/mexerica/engine/worker-process.ts
  - id: openwiki-source-67805057d6901175c74f9b78
    resource: repo://docs/mexerica/engine-desktop.md
  - id: openwiki-source-9b2d8aff3337cbd071d56a18
    resource: repo://docs/mexerica/engine-removal.md
  - id: openwiki-source-c1f096ce20d76084096af459
    resource: repo://docs/mexerica/engine-vps.md
verified:
  - by: openwiki/0.9.0
    at: 2027-01-02T05:16:21.879Z
---

# Engine

The embedded engine is a runtime the Mexerica server calls `mexerica-engine`. It
lets an Agent run its turns on a computer through Mexerica's own code, with no
separate agent CLI to install. The other runtimes are external: an agent CLI
that the computer already has, such as a manually installed OpenCode.

The engine has four parts:

- `apps/backend/src/mexerica/engine/` holds the server side. It decides whether
  a conversation may use the engine, checks the turn, handles public search and
  topic relay, and moves a conversation between runtimes.
- `apps/desktop/electron/main/mexerica/engine/` is the Desktop local runtime
  host. It runs the engine in a worker process on the person's computer, keeps
  the model catalog, and manages the provider credentials for the computer.
- `apps/cli/src/mexerica/engine.rs` lets the CLI show an embedded installation.
  It is built only with the `mexerica-engine` Cargo feature, which is off by
  default.
- `docs/mexerica/engine-*.md` are the design notes: `engine-desktop.md` for the
  Desktop behaviour, `engine-vps.md` for a private Linux computer,
  `engine-parity.md` for what Pi does that the engine does not,
  `engine-removal.md` for the plan to retire it, and `engine-upgrades.md` for
  upgrades.

The identifier that ties the pieces together is the constant `ENGINE` in
`apps/backend/src/mexerica/engine/report.ts`. Its value is `mexerica-engine`.

## Switches

| Variable                           | Default               | Effect                                                                    |
| ---------------------------------- | --------------------- | ------------------------------------------------------------------------- |
| `MEXERICA_ENGINE_ENABLED`          | `false` on the server | offers the engine to this installation                                    |
| `MEXERICA_ENGINE_REMOVAL`          | `false`               | the retirement switch; see below                                          |
| `MEXERICA_ENGINE_CHAT_MODEL_GUARD` | on                    | set to `0` in the Desktop or host environment to turn the model guard off |

The server defaults are in `apps/backend/src/config.ts`. `mexericaEngineEnabled`
is read from `MEXERICA_ENGINE_ENABLED` and defaults to false, and
`mexericaEngineRemoval` defaults to false. The listing in
`apps/backend/src/config/off-by-default.json` names the removal switch, with a
reason and a date.

`engine-desktop.md` says the Desktop build has the engine on by default. A
Desktop build does not read the server variable, and changing an environment
variable on an installed Desktop does not change the build. The Desktop build
and the server advertisement must both allow the engine before a computer can
register a profile.

## Activation on Desktop

`engine-desktop.md` sets out the rules in a table. In short:

- A Desktop build without engine support keeps the runtime the person picked.
- An enabled build with no server advertisement, or with an unavailable one,
  tells the person the server is not offering the engine. Separately configured
  programs stay selectable.
- An enabled build with a supported advertisement prefers a ready embedded
  profile for a new Bot on that computer, unless the person picked another
  runtime.

The Desktop never installs OpenCode as a fallback. Existing Bots and their
storage are not moved by default.

`engineActive` in `apps/desktop/electron/main/mexerica/engine/activation.ts`
checks the server switch and the abort signal of the current session before it
lets any engine call run.

## How a turn picks its runtime

A conversation stores the runtime it uses. The server reads that runtime from
the conversation and routes the turn by its provider name.

1. The provider of the conversation's endpoint decides the branch. When it is
   `mexerica-engine`, the engine branch runs.
2. `requireEmbedded` in `apps/backend/src/mexerica/engine/choice.ts` checks that
   the target is an embedded engine instance with a model and a kind, and it
   throws `engine_unavailable` otherwise. `requireEngineEnabled` throws the same
   error when `mexericaEngineEnabled` is false.
3. In `apps/backend/src/routes/agent/chat-preview-turn.ts`, the engine topic
   relay is used only when the provider is the engine. Public search is refused
   unless the conversation is an engine conversation that is not archived.
4. Every other provider uses the external path, which runs the turn through the
   agent CLI the computer already has.

Switching a conversation from one runtime to another goes through `switchEngine`
in `apps/backend/src/mexerica/engine/switch.ts`. That function closes the moved
session first and uses the busy checks in `idle.ts`.

## The Desktop host

The host runs the engine in a separate process. `startWorker` in
`apps/desktop/electron/main/mexerica/engine/worker-process.ts` starts the worker
with the Electron binary in Node mode (`ELECTRON_RUN_AS_NODE`), in a home folder
of its own, with a minimal environment. `watchWorker` from the resource monitor
watches it. The provider bridge for compatible endpoints is in
`compatible-provider-bridge.ts`.

The host also keeps the model catalog (`catalog.ts`, `catalog-pi.ts`).

Most connections run their turn in the worker. The native adapters for Grok and
Gemini are the exception: `nativeProvider` in `native-provider-selection.ts`
picks them, and `native-trial.ts` runs the test call that proves one before it
is used. `engine-desktop.md` describes that proof: it lasts 30 minutes and is
bound to the account, device, team, conversation epoch, model and credential. An
ordinary connection does not need it.

## Private Linux computer

`engine-vps.md` describes a private computer that runs the engine without the
desktop app. The computer needs glibc 2.36 or later, Node.js 22 or later, and
outbound HTTPS to the Mexerica server and the chosen provider. The credential
store must be the Secret Service over the user's session bus. A file-backed
store is not allowed. The engine profile is a Vault item that is shared only
with that computer.

## Retirement

`engine-removal.md` describes the plan to retire the engine in favour of Pi.
With `MEXERICA_ENGINE_REMOVAL` on, the server announces `mexericaEngineRemoval`
on the queue capabilities. An updated Desktop stops offering to adopt a saved
key into the engine and stops preferring the engine for new Agents. An Agent
already on the engine keeps working, and its owner is offered the way to Pi. An
OpenCode the person never used gives way to another agent on the same computer.
Nothing is deleted yet.

## What is easy to break

- The server and the Desktop must agree. A Desktop one version behind ignores
  the removal announcement, and the server keeps serving it.
- `MEXERICA_ENGINE_ENABLED` must stay on while anyone is on the engine or may go
  back to it. Turning it off refuses existing embedded sessions rather than
  moving them silently.
- A turn must never fall back to another provider without a choice from the
  person. The code refuses instead.
- The engine's own tool set differs from Pi's. `engine-parity.md` lists what is
  missing before a move is safe.

## Related pages

- [Devices and runtimes](../backend/devices-and-runtimes.md) for how computers
  and their runtimes are registered.
- [ACP runtime bridge](../backend/acp-runtime-bridge.md) for the bridge used by
  external runtimes.
- [Conversations and turns](../backend/conversations-and-turns.md) for the turn
  lifecycle.
- [Local runtime](../desktop/local-runtime.md) for the Desktop side of runtimes.
- [Mexerica CLI](../clients/cli.md) for the CLI and its `agent` command.
- [Features index](index.md) lists the other feature pages.
