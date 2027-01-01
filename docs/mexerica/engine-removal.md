# Retiring Mexerica Engine and OpenCode as a stand-in

What still depends on the embedded engine (`mexerica-engine`) and on OpenCode being picked by
itself, what takes each over on Pi, and the order to delete things. Nothing is deleted yet. What Pi
does and does not do is in [engine-parity.md](engine-parity.md).

Paths: `engine/` is `apps/desktop/electron/main/mexerica/engine/`, `server/` is
`apps/backend/src/mexerica/engine/`, `ui/` is `apps/desktop/src/mexerica/`.

## The switch

`MEXERICA_ENGINE_REMOVAL` (backend, off by default, listed in
`apps/backend/src/config/off-by-default.json`). Off, everything behaves as before it existed. On:

- the server announces `mexericaEngineRemoval: 1` on `GET /agent/mexerica-queue/capabilities`;
- an updated Desktop saves a new key only on this computer's Pi, stops offering to adopt a saved key
  or to turn Mexerica AI on inside the engine, and no longer prefers the engine for a new Agent;
- an Agent on the engine keeps working and its owner is offered the way to Pi, as with
  `MEXERICA_ENGINE_PI_MOVE`;
- an OpenCode the person never used gives way to any other agent on the same computer, and never
  sends the work to another one, on the server
  (`runtime-routing.ts`) and for a new chat on Desktop. Pinned conversations do not change engine.

Not covered by the switch:

- A Desktop one version behind ignores the announcement and behaves as before, including new engine
  connections. The server still serves it: `mexericaEngine: 1` stays.
- `MEXERICA_ENGINE_ENABLED` must stay on while anyone is on the engine or may go back to it.
- A computer whose app has no Pi cannot save a new key while the switch is on; the button stays off.
- Someone who removed Pi from a computer has to add it again from the computer's agents.

## What depends on the engine

Status: **Ready** (Pi does it), **Missing** (work to do first), **Decision** (the maintainer chooses).

| Where                                                                                                                       | What it does                                                                   | On Pi                                                      | Status                                                                                                                   |
| --------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ | ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `engine/` (host, chat turn, providers, tools)                                                                               | Runs the Agent's turn inside Desktop                                           | `apps/runtime/image/acp-shim.mjs` with Pi                  | Ready, with the gaps in the parity table                                                                                 |
| `engine/native-*`, `grok-responses*`, `gemini-native*`                                                                      | Provider-native tool calls after a charged proof                               | Pi's own provider adapters                                 | Ready; the real providers were not checked                                                                               |
| `engine/quick-decision.ts`                                                                                                  | Quick reply decision                                                           | A chat model of the person's keys: `e2e/run-pi-replies.ts` | Ready; whoever chose a model made only for it has to choose again once the connection goes                               |
| `server/public-search*.ts`, `routes-public-search.ts`, `chat-preview-public-search.ts`                                      | Public search approved by a card                                               | The research key of one's own, or the server's search      | Ready: the card does not go to Pi, and the move says so                                                                  |
| `engine/image-cards.ts` and image connections with Gemini                                                                   | Generates images with the saved key                                            | Pi lends its keys, Gemini included                         | Ready; a real image was not made: MEP-2896                                                                               |
| `engine/return-point.ts`                                                                                                    | Sealed state a conversation returns to for 24 hours                            | Pi's session file; a deleted one goes on from the history  | Ready; earlier tool results and images are not carried                                                                   |
| `engine/windows-store.ts`, system credential store                                                                          | Keeps the keys                                                                 | A file in the account's home                               | Ready: the file is the choice made, and the move says so                                                                 |
| `engine/managed.ts`, `engine-models.ts`                                                                                     | Mexerica AI and the models the owner hid                                       | Mexerica AI through Pi; images where the server allows     | Ready; images are off until the server names a model                                                                     |
| `engine/vps*`, `electron/mexerica/vps-engine.ts`, `apps/cli/src/mexerica/vps.rs`, `docs/mexerica/engine-vps.md`             | The engine on a private Linux server, key in Vault; off in this code           | The CLI's own Pi: `e2e/run-pi-own-server.ts`               | Ready on Mexerica AI, from the first CLI that carries Pi; a key of one's own there and a hosted cloud computer: MEP-2899 |
| `server/topic-*.ts`, `routes-bot-topics.ts`, `engine/topic-*`                                                               | Private topics beside an Agent                                                 | Ordinary topics                                            | Ready: `e2e/run-pi-topics.ts`                                                                                            |
| `server/chat.ts`, `chat-preview-*.ts`, `openab-acp-session.ts`, `mcp-token.ts`                                              | The engine's turn, tools and token                                             | The ACP turn every agent uses                              | Ready                                                                                                                    |
| `server/plan-*.ts`                                                                                                          | Mexerica Plugins plans for the engine                                          | Connectors over MCP with approval                          | Ready; a plan card not sent on Pi                                                                                        |
| `server/choice.ts`, `switch.ts`, `recovery.ts`, `placement.ts`, `routes.ts`                                                 | Places an Agent on the engine, changes its connection, recovers it to OpenCode | `server/pi-move.ts` for the way to Pi                      | Ready to stop offering new ones                                                                                          |
| `server/report.ts`, `local-runtime/protocol.ts`, `local-runtime-catalog.ts`, `runtime-catalog.ts`                           | Reads what the computer reports and lists engine runtimes                      | The `pi` runtime                                           | Keep until no app reports it                                                                                             |
| `ui/engine/`, `ui/connect-ai/`, `ui/ai-for-bots/`                                                                           | Connect your AI, Agent settings, the move to Pi                                | The Pi connections already in the same screens             | Ready for new connections                                                                                                |
| `electron/mexerica/engine-*.ts`                                                                                             | IPC, updates and recovery of the engine                                        | Pi ships with the app                                      | Ready after no Agent needs it                                                                                            |
| `apps/desktop/local-runtime/mexerica/engine/`, `engine-bench/`, `prepare.mjs --desktop-engine`, `brand/desktop-builder.mjs` | Builds, verifies and packages the engine                                       | `local-runtime/mexerica/pi-package.mjs`                    | Last                                                                                                                     |
| `apps/desktop/local-runtime/mexerica/engine/licenses/`                                                                      | Licence notices of the engine                                                  | Pi's notices, written by `pi-package.mjs`                  | Missing: `pi-package.mjs` reads Pi's own licence from this folder, so it has to move first                               |
| `apps/ios`, `apps/android` (`RuntimeEngine`), CLI feature `mexerica-engine`                                                 | Show an engine Agent                                                           | The same screens for Pi; no move there                     | Missing: MEP-2898                                                                                                        |
| `scripts/e2e/run-pi-move.ts`, `engine-host-build.ts`, engine tests                                                          | Prove both directions                                                          | Pi's own rehearsals                                        | Go with the code they test                                                                                               |
| Translations and guides (`builtin-skills`, `docs/mexerica/engine-*.md`)                                                     | Describe the engine                                                            | Text for Pi                                                | With each step                                                                                                           |

## Stored data

| Data                                        | Where                               | What happens to it                                             |
| ------------------------------------------- | ----------------------------------- | -------------------------------------------------------------- |
| Agents with `agentRuntime: mexerica-engine` | Server database                     | Move one at a time, by the owner. Nothing moves them by itself |
| `mexericaPiMove`                            | On a moved Agent                    | The way back: the engine runtime and its settings              |
| `mexericaPreviousEngine`                    | On an Agent that came from OpenCode | Return to that OpenCode                                        |
| Connections and their profiles              | `engine-profiles/` on the computer  | Stay until the way back is retired                             |
| API keys                                    | System credential store             | Copied to Pi on a move; the original stays                     |
| Return points                               | `*.sealed` files, 24 hours          | Expire by themselves                                           |
| Vault item `mexerica-engine`                | Vault, private servers              | Needs a Pi equivalent first                                    |

## OpenCode

OpenCode stays for whoever chooses it or already uses it. What picks it without being asked:
`defaultConversationRuntimeId` (`runtime-routing.ts`) and the default of a new chat on Desktop,
both covered by the switch. A team's fallback list is the team's own choice and does not change
(`runtime-fallback.ts`). Open decision: with the switch on, an OpenCode that is the only thing able
to run is still picked.

## Order of deletion

Each step waits for the one before it.

1. Turn `MEXERICA_ENGINE_REMOVAL` on. Waits for: one Agent moved to Pi and back with nothing lost,
   on an installed app.
2. Close the gaps marked Missing above, and offer the move on iPhone, Android and CLI. Waits for the
   decisions above.
3. Once the apps that ignore the switch are no longer supported: refuse new engine Agents on the
   server and delete what creates them (connection forms in `ui/`, `switch.ts` and `choice.ts`
   entry, new-Bot placement).
4. Wait until no Agent has `agentRuntime: mexerica-engine`, topics and private servers included.
5. Retire the way back. Until here, **the return of a moved Agent needs the engine and the old key**:
   deleting either strands `mexericaPiMove`. Only after this may the profiles and keys be removed,
   and only with the person's yes.
6. Delete together: `engine/`, its IPC and updates, `server/` except what reads old history, the
   build under `local-runtime/mexerica/engine/` and in `desktop-builder.mjs`, its licences (after
   moving the one `pi-package.mjs` reads), and `MEXERICA_ENGINE_*` variables.
7. Remove `mexerica-engine` from the apps and the CLI once no server they reach can list it. The
   server keeps accepting their requests until then.
