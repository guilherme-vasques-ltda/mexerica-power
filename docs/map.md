# Repository map

How Mexerica Power fits together, for someone about to change it. Every statement here was read in
the code of January 2027; when the two disagree, the code is right. For more depth, see the
[code wiki](../openwiki/quickstart.md). For the rules, see [AGENTS.md](../AGENTS.md).

## In one paragraph

People talk to Agents in Conversations, from several apps. One backend owns the Conversations and
decides what runs. The Agent itself (Claude Code, Codex, OpenCode, Pi and others) does not run in
the backend: it runs in a separate runtime, usually on a person's computer, and the two speak the
Agent Client Protocol (ACP). The backend stores the answer and streams it to whoever is watching.

## Main parts

| Part              | Where                                       | What it does                                                                                                              |
| ----------------- | ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Backend           | `apps/backend` (Bun, Hono)                  | The API. Starts in `src/index.ts`; routes are mounted in `src/index-app.ts`                                               |
| Desktop           | `apps/desktop` (Electron, React)            | Main app. `electron/` holds the account and the network, `src/` the screens, `shared/` the types both use                 |
| Agent host        | `apps/desktop/electron/main/local-runtime/` | Runs Agents on a computer. Desktop uses it, and so does `mexerica agent` through `cli-host.ts`                            |
| Runtime           | `apps/runtime`                              | `openab/` is the Rust gateway that speaks ACP; `image/` has the adapters, shared by the container and the agent host      |
| CLI               | `apps/cli` (Rust)                           | Terminal client, and the service that hosts Agents on a computer without Desktop                                          |
| Mobile            | `apps/ios` (Swift), `apps/android` (Kotlin) | Clients of the same API                                                                                                   |
| Chrome extension  | `apps/extension`                            | Side panel, page notes and browser control                                                                                |
| Web client        | `apps/desktop/web`, `src/web-server.ts`     | Desktop's screens in a browser, behind a small server of its own. Off unless `MEXERICA_WEB=true` ([guide](web-client.md)) |
| WhatsApp bridge   | `apps/whatsapp-bridge`                      | A separate GPL program. The backend never imports it, and the two talk over a socket                                      |
| Shared packages   | `packages/`                                 | Contracts and rules used by more than one app, such as `skyberga`, `redaction`, `model-policy` and `sandbox`              |
| Install and serve | `deploy/`                                   | Compose, Helm and Railway recipes. `deploy/mexerica/` adds this product's settings on top of Compose                      |

The project is a fork. Code from the origin keeps its names (`nuphos`, `atlas`,
`claude-code-preview`), and new code goes in folders called `mexerica/`. A name can therefore
mislead: `apps/backend/src/lib/claude-code-preview/` is the bridge to **every** Agent, not only
Claude Code, and not a preview.

## The path of a message

```mermaid
sequenceDiagram
  participant App as App
  participant API as Backend
  participant Store as MongoDB and Redis
  participant Host as Computer or container
  participant Agent as Agent
  App->>API: POST /agent/chat
  API->>Store: claim the Conversation, or queue the message
  API->>Store: save the message
  API->>Host: ACP prompt
  Host->>Agent: run
  Agent->>API: tool calls over MCP
  Agent-->>API: text, tools, requests for approval
  API-->>App: event stream
  API->>Store: save the answer
```

Paths below are inside `apps/backend/src/`, unless they start with `apps/`.

### Going out

1. **The app sends.** In Desktop the screen asks the Electron main process
   (`apps/desktop/electron/main/channels-agent.ts`), which posts to `/agent/chat`
   (`apps/desktop/electron/agent/chat.ts`, `chat-attempt.ts`). Screens never hold the connection. A
   message that could not leave waits, encrypted, in an outbox
   (`apps/desktop/electron/mexerica/offline-outbox-store.ts`).
2. **The route checks it.** `routes/agent/routes-chat-post.ts` works out the team, the
   Conversation, the model and the accounts this turn may use.
3. **It runs or waits.** `chat-post-admission.ts` and `session-queue-turn.ts` claim the
   Conversation for one turn. If a turn is already running, or the computer is away, the message
   joins a queue and the app is told `queued`. `lib/agent/queued-turn.ts` starts it later.
4. **The turn starts.** `chat-post-run.ts` saves the message, and `chat-preview-prepare.ts`
   gathers what the Agent needs: instructions, memory, attachments and credentials.
5. **It reaches the Agent.** `lib/claude-code-preview/agent-chat-runtime.ts` opens or resumes the
   ACP session. A container with an address of its own is dialled there. A person's computer is not: it keeps a connection
   open to the backend (`/agent/devices/:deviceId/runtime-tunnel`), and frames travel through it
   (`lib/agent/devices/local-runtime/`).

### Coming back

1. **Updates arrive** as ACP events. `routes/agent/chat-preview-turn.ts` turns each one into a
   frame, and `run-frames.ts` keeps it in memory and copies it to Redis.
2. **The app reads a stream** (`run-stream.ts`). Closing the app only stops the reading; the turn
   goes on. Another app, or another copy of the backend, can pick up from any frame through Redis.
3. **The Agent uses tools.** It calls the backend at `/mcp` and `/agent-sessions` with a token that
   is valid for that Conversation (`lib/claude-code-preview/mcp-token.ts`).
4. **The Agent asks.** When an action needs a person, `openab-permission-bridge.ts` creates a card
   and the turn waits. The stream ends there, and a new one opens with the answer.
5. **The turn ends.** `chat-preview-finish.ts` saves the answer, closes the stream and lets the
   next queued message start.

Automations, reminders, chat platforms and other Agents do not use this route, but they meet the
same claim, queue and turn code. Start at `lib/agent/trigger-executor.ts` and
`lib/agent/turn-runner.ts`.

## Where data lives

| Data                                     | Where                                                                                                                   | Code                                                  |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| Conversations and messages               | MongoDB: `agent_conversations`, `agent_messages`                                                                        | `lib/agent/db/`                                       |
| People, teams, sign-ins                  | MongoDB: `users`, `teams`, `user_sessions`                                                                              | `lib/identity/`                                       |
| Automations                              | MongoDB: `agent_triggers`. Their schedule runs on BullMQ, in Redis                                                      | `lib/agent/trigger-*.ts`                              |
| Memory                                   | MongoDB: `agent_memories`                                                                                               | `lib/agent/memory-native/`, `lib/agent/memory-slots/` |
| Search                                   | MongoDB: `mexerica_message_search_index`, written along with the messages                                               | `mexerica/search/`                                    |
| Product features (Projects, Drive, more) | MongoDB: `mexerica_*`, all listed in one registry                                                                       | `mexerica/team-data/registry.ts`                      |
| Tokens of connected accounts             | MongoDB, encrypted with keys from the server's environment                                                              | `lib/byos/secrets.ts`, `lib/personal-credentials/`    |
| Vault items                              | MongoDB: `vault_items`, encrypted on the person's devices. The server holds no key that opens them                      | `lib/vault.ts`                                        |
| Files                                    | S3-compatible storage                                                                                                   | `lib/storage/`                                        |
| Running turns, queues, who is online     | Redis (Valkey in the Compose recipe)                                                                                    | `lib/agent/run-store/`, `lib/agent/pending-queue.ts`  |
| Record of Agents' actions                | MongoDB: `agent_journal`, sealed to an S3 bucket when one is configured                                                 | `lib/journal/`                                        |
| The Agent's own session and sign-in      | On the computer or container that runs it, in the folder of that Agent's program (for Claude Code, `CLAUDE_CONFIG_DIR`) | `apps/runtime/image/session-home.mjs`                 |
| Sign-ins of the tools an Agent calls     | Same place, in a separate home for each Conversation                                                                    | `apps/runtime/image/session-home.mjs`                 |
| Desktop preferences and unsent messages  | On that computer                                                                                                        | `apps/desktop/electron/mexerica/`                     |

Two details worth knowing:

- Without Redis the backend works as a single copy, with queues and presence in memory. Several
  copies need it.
- The Agent's history and the stored Conversation are two different things. If the Agent's session
  is lost, the backend starts a new one and gives it the history it has.

## The three riskiest areas

Risky here means easy to break and hard to notice, not broken.

### 1. The life of a turn

**Where:** `routes/agent/chat-*.ts`, `lib/agent/run-store/`, `mexerica/queue-delivery/`,
`lib/claude-code-preview/session-*.ts` and `runtime-handoff*.ts`.

**Why it is delicate:** the same turn is held in four places at once: memory, Redis, MongoDB and
the Agent's computer. Any of them can stop while the others go on. The code has to tell "the Agent
never got the message" (send again) from "the Agent got it and we lost the answer" (never send
again, since its actions would run twice). A wrong guess loses a message or repeats work, and it
usually shows only when a computer sleeps or the server restarts.

**Before you change it:** read `chat-preview-turn.ts` to the end, including the error paths. Run the
tests beside the file, then `bun run e2e:replica-handoff` and `bun run e2e:answer-restart`. Both
sides must also work with the other one version behind: the frames between backend and computer are
in `lib/agent/devices/local-runtime/protocol.ts`.

### 2. What an Agent may do, and with whose account

**Where:** `lib/claude-code-preview/openab-permission-bridge.ts`, `routes/agent/credential-*.ts`,
`routes/mcp/`, `routes/agent-sessions/`, `lib/personal-credentials/`, `lib/vault.ts` and
`mexerica/computer-access/`.

**Why it is delicate:** one answer depends on many things: who wrote the message, who owns the
Conversation, which Agent runs, what the person already allowed, and whether anyone is there to
answer. Different Agents describe the same action in different ways. A small change can hide a
card, ask twice, or use the wrong person's account, and the normal path still looks fine.

**Before you change it:** run `bun run check:approvals`, which replays the cases that went wrong
before (`mexerica/approval-cases/`). Declare every new route in `routes/route-access.json`. Add the
new case to the list instead of testing it by hand only.

### 3. The shape of stored data, and its deletion

**Where:** `lib/agent/db/transcript*.ts`, `models/indexes.ts`, `mexerica/unique-indexes.ts`,
`mexerica/team-data/`, `mexerica/bot-deletion/` and the steps `index.ts` runs before it listens.

**Why it is delicate:** MongoDB does not enforce a schema, so old documents stay in their old shape
and the code must still read them. Some rules, such as "no repeats", exist only as a unique index
created at startup. One transcript function replaces the stored messages with the list it receives
and deletes the rest (`syncConversationTranscriptUnlocked`); another only adds
(`appendTranscriptMessages`). Deleting a team, an account or an Agent walks many collections, and
one left out keeps data that should be gone. Reverting the code does not bring data back.

**Before you change it:** use the append function for turns. Register a new `mexerica_*` collection
in `mexerica/team-data/registry.ts`, and add it to `mexerica/bot-deletion/rows.ts` if it stores a
Conversation. Run the `*.mongo.test.ts` files of the area, and check that the previous version can
still read what the new one writes.

## Where to start

| You want to change                    | Open first                                                                              |
| ------------------------------------- | --------------------------------------------------------------------------------------- |
| How a message becomes a turn          | `apps/backend/src/routes/agent/routes-chat-post.ts`                                     |
| How an Agent is reached               | `apps/backend/src/lib/claude-code-preview/agent-chat-runtime.ts`                        |
| How Agents run on a computer          | `apps/desktop/electron/main/local-runtime/controller.ts`                                |
| The chat screen                       | `apps/desktop/src/components/agent/panel/`, with the rules in [DESIGN.md](../DESIGN.md) |
| Skyberga, the assistant on the screen | `packages/skyberga/README.md`, then `apps/desktop/electron/main/mexerica/skyberga/`     |
| Projects                              | `apps/backend/src/mexerica/projects/`                                                   |
| A setting read from the environment   | `apps/backend/src/config/`                                                              |
| Running everything on your computer   | `bun run dev`, explained in [CONTRIBUTING.md](../CONTRIBUTING.md)                       |
