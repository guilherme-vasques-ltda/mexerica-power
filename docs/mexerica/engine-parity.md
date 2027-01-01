# Engine parity: embedded engine and Pi

What the embedded engine (`mexerica-engine`) does, what the other engines do, and where Pi
(`@earendil-works/pi-coding-agent` 1.12.0 through `apps/runtime/image/acp-shim.mjs`) stands.

- **Bench** is a local run of the real Pi, and of the verified embedded module where named, against a
  simulated provider and connector. It is not part of the automated suite.
- **Code** means the source was read and the path was not run.
- **Not checked** means exactly that. It is not a claim that the feature works or fails.

Paths: `engine/` is `apps/desktop/electron/main/mexerica/engine/`, `image/` is `apps/runtime/image/`,
`runtime-test/` is `apps/runtime/test/`, `preview/` is `apps/backend/src/lib/claude-code-preview/` and
`server/` is `apps/backend/src/mexerica/`.

## Work on the computer

| Function                 | Embedded                           | Pi                                                       | Proof                                                                            | Missing in Pi                                              |
| ------------------------ | ---------------------------------- | -------------------------------------------------------- | -------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| Terminal                 | No                                 | Yes (`bash`)                                             | `engine/chat-tools.ts:14`; bench                                                 | Windows needs a Bash such as Git Bash. Windows not checked |
| Files: read, write, edit | No                                 | Yes                                                      | `engine/chat-tools.ts:14`; bench ran read and refused write                      | An approved write or edit was not checked                  |
| Work in a chosen folder  | No, refused                        | Yes, the session folder                                  | `server/engine/placement.ts` (`isEngineBot`); bench                              | Choosing it in the app not checked                         |
| Approvals before acting  | Nothing to approve on the computer | Asks before commands, changes, connectors, outside reads | `runtime-test/mexerica-pi.test.mjs:25`, `:34`, `:57`; bench yes, no and cancel   | The card in the app not checked                            |
| Full access              | Does not apply                     | Decided by the server, as for other engines              | Code: `preview/openab-permission-bridge.ts:269`                                  | Not checked with Pi                                        |
| Stop                     | Yes                                | Yes, ends a command and a waiting card                   | `engine/chat-tools.test.ts:60`; bench: command stopped in 0.5 s, no process left | Stop from the app not checked                              |

## Mexerica tools and context

| Function                         | Embedded                                                       | Pi                                     | Proof                                                                                                               | Missing in Pi                                                  |
| -------------------------------- | -------------------------------------------------------------- | -------------------------------------- | ------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| Mexerica tools                   | Four: read chat, post, ask the owner, propose own instructions | The server's tool set over MCP         | `engine/chat-tools.ts:14`, `server/engine/chat.ts:37`; bench called a simulated tool                                | The real server tool set not checked                           |
| Connectors                       | No direct call; Mexerica Plugins plans only                    | Yes over MCP, with approval            | `engine/plan-turn.test.ts`; bench refused one connector call                                                        | A real connector not checked. A Plugins plan on Pi not checked |
| Public search approved by card   | Yes, direct connections only                                   | Not by this route                      | `server/engine/public-search.mongo.test.ts`; code: `apps/backend/src/routes/agent/chat-preview-public-search.ts:33` | This approval route. Search through other tools not checked    |
| Memory tools                     | No                                                             | Yes, read without asking               | `engine/chat-tools.ts:14`; bench called a simulated `memory_get`                                                    | Real saved memory not checked                                  |
| Personal memory added to a turn  | Not checked                                                    | Not checked                            | Not checked                                                                                                         | Not checked                                                    |
| Agent instructions               | Yes                                                            | Yes                                    | Code: `preview/preview-prompt.ts:272`; bench sent simulated instructions                                            | The full server prompt on Pi not checked                       |
| Skills                           | No                                                             | Reads the workspace's `.agents/skills` | Code: `image/pi-session.mjs:100`                                                                                    | Not checked in a turn                                          |
| Delegation to other Agents       | No tool for it                                                 | Through the server's tools             | `engine/chat-tools.ts:14`                                                                                           | Not checked                                                    |
| Private topics of an Agent       | Yes, beside an Agent on the same connection                    | Yes, as an ordinary topic              | `server/engine/pi-move.mongo.test.ts`                                                                               | A turn in a topic on Pi not checked                            |
| Questions between topic and chat | Yes                                                            | No, the server refuses                 | `engine/topic-relay.test.ts`; code: `apps/backend/src/routes/agent/chat-preview-prepare.ts:348`                     | The whole relay                                                |
| One answer without tools         | Yes, direct connections only                                   | Not checked                            | Code: `engine/chat-turn.ts` (`toollessTurn`)                                                                        | Not checked                                                    |
| Quick reply decision             | Yes, direct connections only                                   | No equivalent found                    | `engine/quick-decision.test.ts`                                                                                     | The decision, or a replacement for it                          |

## Attachments and media

| Function                           | Embedded                                         | Pi                                         | Proof                                                                                                      | Missing in Pi                                                            |
| ---------------------------------- | ------------------------------------------------ | ------------------------------------------ | ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Ordinary attached file             | No, text only                                    | Receives the file's address                | `engine/chat-turn.ts:111`; bench sent a link                                                               | Opening it from the app not checked                                      |
| Image in the message               | On the official OpenAI route                     | **Not with Mexerica AI: Pi leaves it out** | `engine/responses-image-rejection.test.ts`; bench: "image omitted: model does not support images"          | Declaring which Mexerica AI models take images. Other models not checked |
| Image connection choices           | Yes, direct connections                          | Not checked                                | `engine/image-cards.test.ts:46`                                                                            | Not checked                                                              |
| Selected PDF, sent after consent   | Yes, on eligible connections                     | No                                         | `engine/responses-attachments.test.ts:20`, `engine/original-pdf-host.test.ts:44`                           | The consent, the original file and page evidence                         |
| Selected audio, sent after consent | Yes, on an eligible OpenAI connection            | No: `pi-acp` answers "not supported"       | `engine/responses-attachments.test.ts:20`; bench                                                           | The whole path                                                           |
| Selected video, sent after consent | Yes, original or frames, direct connections only | No                                         | `engine/selected-video.test.ts:15`; code: `apps/backend/src/routes/agent/chat-responses-attachments.ts:37` | The whole path                                                           |

## Conversation, use and cost

| Function                       | Embedded                                          | Pi                                      | Proof                                                                   | Missing in Pi                                   |
| ------------------------------ | ------------------------------------------------- | --------------------------------------- | ----------------------------------------------------------------------- | ----------------------------------------------- |
| Use per turn                   | Tokens, and per call on the official OpenAI route | **Only how full the context is**        | `engine/chat-session.ts:211`; bench: the turn result carried no usage   | Input, output and cache tokens per turn         |
| Cost                           | Not checked                                       | Not checked                             | Not checked                                                             | No token report to calculate it from in the app |
| Summary of a long conversation | On the official OpenAI route                      | Pi has its own automatic summary        | `engine/background-summary-settings.test.ts:14`; code: `pi-acp`         | Not checked                                     |
| Resume after a crash           | Sealed return point, 24 hours                     | Pi's session file                       | `engine/return-point.test.ts:91`; bench: killed, reopened, history kept | Resuming from the app not checked               |
| Stored history when moving     | Recent text                                       | Recent text                             | `preview/preview-history-preamble.ts:26`; bench, both directions        | See what a move loses, below                    |
| Provider error shown           | A generic message                                 | The provider's own reason, without keys | `runtime-test/pi.test.mjs:904`, `:943`                                  | Not checked in the app                          |
| Fallback to another engine     | Never automatic                                   | Follows the team's fallback list        | Code: `preview/runtime-fallback.ts:94`                                  | Not checked. Note the change of behavior        |
| Scheduled turns                | Not checked                                       | Not checked                             | Not checked                                                             | Not checked                                     |

## Connections and installation

| Function                         | Embedded                           | Pi                                                    | Proof                                                                      | Missing in Pi                               |
| -------------------------------- | ---------------------------------- | ----------------------------------------------------- | -------------------------------------------------------------------------- | ------------------------------------------- |
| Mexerica AI                      | Yes                                | Yes                                                   | `engine/managed.test.ts:43`, `runtime-test/mexerica-pi.test.mjs:97`; bench | The official service not checked            |
| The person's own key             | Yes                                | Pi's own sign-in, one entry per provider              | `runtime-test/pi.test.mjs:152`                                             | Keys saved in Settings are not handed to Pi |
| Several profiles of one provider | Yes                                | No: `auth.json` holds one key per provider            | `engine/catalog.test.ts:120`; code: `image/pi-login.mjs` (`saveKey`)       | A separate name per connection              |
| Where a key is kept              | System credential store            | A file in the account's home, copied per conversation | Code: `engine/host.ts`, `image/pi-session.mjs:81`                          | The system credential store                 |
| List of models                   | Yes, with the ones the owner hides | Mexerica AI routes and Pi's own                       | `engine/catalog.test.ts:60`; bench listed two routes                       | Hidden models are not carried over          |
| Effort and fast mode             | No choices offered                 | What the computer reports for Pi                      | Code: `server/engine/report.ts` (`engineStatus`)                           | Not checked with Pi                         |
| Private Linux server             | Yes                                | Not checked                                           | `engine/vps.test.ts:50`                                                    | Not checked                                 |
| Hosted cloud computer            | No                                 | The image has the adapter                             | Code: `apps/backend/src/lib/claude-code-preview/local-runtime-catalog.ts`  | Not checked                                 |
| Part of the app, updated with it | Yes, verified by digest            | Not checked                                           | `engine/catalog.test.ts:21`                                                | Not checked                                 |

## Moving an Agent

`MEXERICA_ENGINE_PI_MOVE=true` lets the owner of an idle Agent move it from the embedded engine to Pi
on the same computer, through the existing `POST /agent/bots/:sessionId/engine`. It is off by default
and nothing moves by itself. The way back works even with the variable off, while
`MEXERICA_ENGINE_ENABLED` is on. Turning that one off as well leaves no embedded engine to return to.
The Desktop offers it in the Agent's details, under **Where it runs**; iPhone, Android and the CLI do
not. `GET /agent/bots/:sessionId/engine` says which way is open, to the Agent's owner only.

- An Agent on a key of the person's own needs that connection in Pi first. The Desktop copies it on
  the same computer, from the system credential store to Pi's own connection: same key, address and
  name, and the models its owner did not hide, plus the hidden ones this Agent and its topics use.
  Copied again it is still one connection. The first one and its key stay, for the way back.
- The key never goes to a window, a log or the server. In each report the computer compares both
  sides and names Pi's connection beside the built-in one (`piConnection`) only while the key and the
  address are the same. Without that pair the server answers `engine_key_not_in_pi`: another key
  could charge another account.
- The model has to exist on the destination, otherwise nothing changes.
- The Agent's private topics on the same connection move with it, to Pi before the Agent and back after
  it, so that one interrupted halfway still answers.
- A conversation or topic that is busy refuses the move. A computer that is off does too.

Tests: `server/engine/pi-move.test.ts`, `server/engine/pi-move.mongo.test.ts`,
`server/engine/pi-move-own-key.mongo.test.ts` and `engine/catalog-pi.test.ts`.
`scripts/e2e/run-pi-move.ts` runs both engines through the real server. The bench ran the
embedded module and the real Pi in turns over two round trips.

### What a move loses, in either direction

- **Older messages in the agent's context.** About 32,000 characters of recent text go along, plus the
  saved summary. The transcript in the app stays whole. Pi can be told to read the rest with
  `read_conversation`; the embedded engine has no such tool.
- **Results of earlier tool calls.** The name and the input go along; the output does not.
- **Images and other media of earlier messages.** Only text is carried.
- **The agent's reasoning and its native session.** The destination always opens a new session, also
  when returning. The embedded engine's return point and Pi's session file are not reused.
- **Anything left running.** Background commands and watchers are not carried over.

### What is lost going to Pi

- Questions between a private topic and the chat, and the token count of each turn.
- The owner's choice of hidden models.
- The guarantee that the Agent never falls back to another engine: the team's fallback list applies.

These do not affect an Agent that can move today, because the embedded engine offers them only on a
key of the person's own. They would be lost if such an Agent moved: selected PDF, audio and video,
images on the official OpenAI route, the public search card and the quick reply decision.

### What is lost coming back

- Terminal, files, connectors, memory tools and skills: the embedded engine has none of them. Files
  already made stay on the computer, but the Agent cannot open them there.
- A model that only Pi has: the Agent returns to the model it had before. Going to Pi again starts on
  the Mexerica AI model in use, not on that one.
- Effort, fast mode and the working folder have no effect on the embedded engine. They are kept and
  return with the next move to Pi.
- A model the owner hid after the Agent chose it returns with the Agent (`hiddenModels` in the
  report), as long as the provider still offers it.
- The return needs the original connection on the same computer, and nothing from Pi: a key removed
  from Pi does not hold the Agent there. If it was removed, signed out, or no
  longer offers any model the Agent used, the return is refused and the Agent stays on Pi.
- An Agent moved on to another computer or engine has to return to Pi on the original computer first.
- A topic whose connection was changed while on Pi stays on the one chosen.
