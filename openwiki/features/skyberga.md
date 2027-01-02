---
type: feature
title: Skyberga, the on-screen assistant
description: How the floating assistant reads the screen and acts on it - the session in Desktop's main process, its own conversation on the server, step lists, pauses, the questions before sending, deleting or paying, and Live voice.
tags: [skyberga, desktop, computer-use, permissions, voice]
generated: { by: "openwiki", at: "2027-01-02T04:00:00.000Z" }
sources:
  - id: openwiki-source-0bfe0d42df0c2f65d778f043
    resource: repo://apps/backend/src/config/mexerica-skyberga.ts
  - id: openwiki-source-f507f66be6b83d66e15713c0
    resource: repo://apps/backend/src/mexerica/skyberga/chat.ts
  - id: openwiki-source-eff0f5dfda20421e6a7218f8
    resource: repo://apps/backend/src/mexerica/skyberga/session-permission.ts
  - id: openwiki-source-1eba1237269917df2bcf5f02
    resource: repo://apps/backend/src/mexerica/skyberga/steps-request.ts
  - id: openwiki-source-ff4f69872ea806dc10cc2c66
    resource: repo://apps/backend/src/mexerica/skyberga/steps-tool.ts
  - id: openwiki-source-d6635445a9e1a5b7a7c23173
    resource: repo://apps/backend/src/mexerica/skyberga/voice-vault-store.ts
  - id: openwiki-source-b47c496a6e8dc0ea9e30bb69
    resource: repo://apps/backend/src/mexerica/skyberga/wiring.ts
  - id: openwiki-source-8996d9730afccd8944f31fb8
    resource: repo://apps/backend/src/mexerica/team-data/skyberga-data.ts
  - id: openwiki-source-6359ecd7341b4d75589bf48d
    resource: repo://apps/desktop/electron/main/mexerica/skyberga/confirm-policy.ts
  - id: openwiki-source-d8c6327ef6e591339cac714c
    resource: repo://apps/desktop/electron/main/mexerica/skyberga/entry.ts
  - id: openwiki-source-3a0a05bda9146b5aa53b44ff
    resource: repo://apps/desktop/electron/main/mexerica/skyberga/hold.ts
  - id: openwiki-source-bc4577d0788fac2915341314
    resource: repo://apps/desktop/electron/main/mexerica/skyberga/notes/store.ts
  - id: openwiki-source-7f83cffc30dd67f85092e9d6
    resource: repo://apps/desktop/electron/main/mexerica/skyberga/own-chat.ts
  - id: openwiki-source-4c32820d10f37c6984e52a8f
    resource: repo://apps/desktop/electron/main/mexerica/skyberga/saved/store.ts
  - id: openwiki-source-949fc65f9ea54a498d0541b8
    resource: repo://apps/desktop/electron/main/mexerica/skyberga/work.ts
verified:
  - by: openwiki/0.9.0
    at: 2027-01-02T03:47:46.318Z
---

# Skyberga, the on-screen assistant

Skyberga is a floating bar in Desktop. A person writes or says what they want, and it reads the
screen, clicks, types and opens apps on that same computer. This page is about how the code is
split and where each decision is made. What people see is described in the user guide at
`apps/backend/src/lib/agent/builtin-skills/skills/mexerica/references/skyberga.md`.

## Who does what

| Part                                            | Role                                                                                                                                                                     |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `packages/skyberga`                             | Types and pure checks shared by the backend, Electron main and the panel. No access to the screen                                                                        |
| `apps/desktop/electron/main/mexerica/skyberga/` | The session, its safety checks and every action. This is where things happen                                                                                             |
| `apps/desktop/electron/main/skyberga/live/`     | Live: real-time voice and, if allowed, the screen                                                                                                                        |
| `apps/desktop/src/mexerica/skyberga/`           | The bar, the cards and the settings. They show state and send commands                                                                                                   |
| `apps/backend/src/mexerica/skyberga/`           | The assistant's conversation and the tools the model calls                                                                                                               |
| `apps/desktop/local-runtime/`                   | Native helper programs: `skyberga-*.swift` for macOS, and `mexerica/skyberga-windows.cs` and `mexerica/skyberga-x11.py`. They watch the keyboard and do the native input |

Electron main owns the session. The panel never receives keys, and the server cannot act on the
screen by itself: it asks Desktop, and Desktop decides.

## The path of a request

1. **The conversation.** Skyberga has one of its own for each person, team and computer, found by
   `skybergaChat.deviceId` and kept single by a unique index (`chat.ts`). It starts with access to
   that computer and to no connected account. Desktop asks for it in `own-chat.ts`.
2. **The turn.** What the person writes is an ordinary message in that conversation, so it follows
   the [usual path of a turn](../backend/conversations-and-turns.md).
3. **The tool call.** The model calls `skyberga_steps` with up to 20 steps, such as `open_app`,
   `click` or `type`. A step names a control by its role and label, not by coordinates.
4. **Back to the computer.** `connect` in `wiring.ts` works out the person's own computer again on
   each turn, checks that they still belong to the team, and sends the request through the
   [device tunnel](../backend/devices-and-runtimes.md). Grants in tool arguments are never used.
5. **The work.** `step-work.ts` runs the list. Before each step it asks `work.ts` whether it may go
   on, looks at the screen, finds the control and acts through `step-hands.ts`.
6. **The report.** It says what was done, what was left and what could not be confirmed. A call that
   sends only `work` asks how earlier steps are doing and can start nothing.

Short commands, such as scrolling or changing tabs, can skip the model. `quick-host.ts` recognizes
them on the computer and sends them through the same checks.

## The rules every action goes through

- **One session, one generation.** `session-controller.ts` is the state machine. Pausing and
  continuing change the generation, and a grant from before is refused. Anything that waited has to
  ask again.
- **One pause.** `work.ts` is the only one. Quick commands, Live, the browser and step lists all ask
  it. When only the connection dropped, the work goes on by itself after looking at the screen
  again. When the person paused, it waits for **Continue**.
- **A question before what cannot be undone.** `hold.ts` shows it for sending, deleting and paying,
  and waits 60 seconds. No answer is a no.
- **A fixed lock.** `confirm-policy.ts` recognizes password fields, the Vault and payments from what
  the screen really shows, before any text is redacted. No setting turns it off.
- **No second way in.** While a session that acts is open, `session-permission.ts` lets Skyberga's
  own tools run without a card and turns down the other tools that control the same screen.
- **Doubt is reported.** When a step may have gone out but was not confirmed, it is marked as such
  and not repeated.

## Where its data lives

| Data                                | Where                                                                                                          |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| The conversation                    | MongoDB, `agent_conversations` and `agent_messages`, like any other                                            |
| Preferences                         | One file for each account in Desktop's data folder (`preferences.ts`)                                          |
| Saved requests and notes about apps | On the computer, encrypted with the system's key store (`saved/store.ts`). With no key store, nothing is saved |
| Record of decision calls            | MongoDB, `mexerica_skyberga_jev_usage`                                                                         |
| The lease of a voice connection     | Redis, with an expiry (`voice-vault-store.ts`)                                                                 |

## Turning it on

- **Server:** `MEXERICA_SKYBERGA_ENABLED` and `MEXERICA_SKYBERGA_LIVE` are on by default. The choice
  of planning AI and the voice connection over WebRTC are off
  (`apps/backend/src/config/mexerica-skyberga.ts`).
- **Desktop:** available on macOS. On Windows it needs `MEXERICA_SKYBERGA_ENABLED=1`, and on Linux an
  X11 session with `MEXERICA_SKYBERGA_X11=1` (`entry.ts`).
- **Person:** the switch in Settings, and a click to open it. Having it available starts nothing.

## Easy to break

- **The same step behaves differently on each system.** Names of controls come from macOS
  Accessibility. `windows-ax.ts` and `x11-driver.ts` translate the others into the same words, so a
  rule written for one applies to all. Check the three.
- **A new way to act must go through the same checks.** Use `work.checkpoint` before each step and act
  with the grant it returns. An earlier grant is refused on purpose.
- **Labels are the evidence.** What sends, deletes or pays is recognized by words in several
  languages (`button-labels.ts`, `pay-labels.ts`, `careful-labels.ts`). A change in one list can
  remove a question without failing anything you see. Run `bun run check:approvals`.
- **Desktop and the server update at different times.** The contract has versions
  (`packages/skyberga/src/v1.2.ts` to `v1.5.ts`), and its checks refuse unknown fields.

The host's own notes are in
[its README](../../apps/desktop/electron/main/mexerica/skyberga/README.md), and the contract in
[the package's](../../packages/skyberga/README.md).
