# Engine parity: embedded engine and Pi

What the embedded engine (`mexerica-engine`) does, what the other engines do, and where Pi
(`@earendil-works/pi-coding-agent` 1.12.0 through `apps/runtime/image/acp-shim.mjs`) stands.

- **`e2e/`** is a run through the real server with the packaged computer runtime and the real Pi, on
  Linux, with only the model (and a connector) simulated. It runs by hand, not in the automated suite:
  `node --experimental-strip-types scripts/e2e/run-pi.ts`, and `run-pi-<subject>.ts` beside it.
- **`e2e/pi-installed.ts`** is a run in the installed app, on a Mac and on Windows, with the same simulated
  model: `pi-installed-ci.mjs` beside it prepares a disposable machine, installs the app and runs it.
- **Bench** is a local run of the real Pi, and of the verified embedded module where named, against a
  simulated provider and connector. It is not part of the automated suite.
- **Code** means the source was read and the path was not run.
- **Not checked** means exactly that. It is not a claim that the feature works or fails.

Paths: `engine/` is `apps/desktop/electron/main/mexerica/engine/`, `image/` is `apps/runtime/image/`,
`runtime-test/` is `apps/runtime/test/`, `e2e/` is `scripts/e2e/`, `preview/` is `apps/backend/src/lib/claude-code-preview/` and
`server/` is `apps/backend/src/mexerica/`.

## Work on the computer

| Function                 | Embedded                           | Pi                                                       | Proof                                                                                                                                                                                               | Missing in Pi                                                                     |
| ------------------------ | ---------------------------------- | -------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| Terminal                 | No                                 | Yes (`bash`)                                             | `engine/chat-tools.ts:14`; `e2e/run-pi.ts`; `runtime-test/mexerica-windows-bash.test.mjs`                                                                                                           | Nothing found. On Windows without a Bash, Pi downloads one: `e2e/pi-installed.ts` |
| Files: read, write, edit | No                                 | Yes                                                      | `engine/chat-tools.ts:14`; `e2e/run-pi.ts`, `e2e/run-pi-keys.ts`: read, and edit after a yes                                                                                                        | Nothing found                                                                     |
| Work in a chosen folder  | No, refused                        | Yes, the session folder                                  | `server/engine/placement.ts` (`isEngineBot`); bench                                                                                                                                                 | Choosing it in the app not checked                                                |
| Approvals before acting  | Nothing to approve on the computer | Asks before commands, changes, connectors, outside reads | `runtime-test/mexerica-pi.test.mjs`; `e2e/run-pi.ts` yes and no; bench cancel                                                                                                                       | Nothing found. The card: `e2e/pi-installed.ts`, yes and no                        |
| Full access              | Does not apply                     | Decided by the server, as for other engines              | `e2e/run-pi.ts`: a command runs on its own                                                                                                                                                          | Nothing found                                                                     |
| Stop                     | Yes                                | Yes, ends a command and a waiting card                   | `engine/chat-tools.test.ts:60`; `e2e/run-pi.ts`; bench: command stopped in 0.5 s, no process left; `runtime-test/mexerica-windows-bash.test.mjs`, run on Windows: also ends what Git’s Bash started | Nothing found. The button: `e2e/pi-installed.ts`, no process left                 |

## Mexerica tools and context

| Function                         | Embedded                                                       | Pi                                                                                                                                                                     | Proof                                                                                                                                                     | Missing in Pi                                                                                             |
| -------------------------------- | -------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Mexerica tools                   | Four: read chat, post, ask the owner, propose own instructions | The server's tool set over MCP                                                                                                                                         | `engine/chat-tools.ts:14`, `server/engine/chat.ts:37`; `e2e/run-pi-tools.ts`: memory, conversation, Task, question                                        | The other server tools were not each called                                                               |
| Connectors                       | No direct call; Mexerica Plugins plans only                    | Yes over MCP, with approval                                                                                                                                            | `engine/plan-turn.test.ts`; `e2e/run-pi-tools.ts`: a team connector, refused never leaves, approved runs once                                             | The connector was simulated. A Plugins plan is made and waits for a yes, but is not sent without the card |
| Public search approved by card   | Yes, direct connections only                                   | No card: the server's own `web_search`, or the person's research key                                                                                                   | `server/engine/public-search.mongo.test.ts`; Pi called `web_search` through the real server, with no network to answer it                                 | A search with a result not checked                                                                        |
| Memory tools                     | No                                                             | Yes, read without asking                                                                                                                                               | `engine/chat-tools.ts:14`; `e2e/run-pi-tools.ts`: saved by one Agent, found by another                                                                    | Nothing found                                                                                             |
| Personal memory added to a turn  | Not checked                                                    | Yes, a memory the person marked, only in a private Task                                                                                                                | `e2e/run-pi-context.ts`: sent once                                                                                                                        | Nothing found. In an Agent’s own conversation no engine gets it                                           |
| Agent instructions               | Yes                                                            | Yes                                                                                                                                                                    | `e2e/run-pi-context.ts`: the Agent's, the team's and the folder's, once each, also after a summary and a restart                                          | Nothing found                                                                                             |
| Skills                           | No                                                             | Lists the workspace's, the team's and the person's, and reads them without asking                                                                                      | `runtime-test/mexerica-pi-context.test.mjs`; `e2e/run-pi-context.ts`: a team and a personal one                                                           | Nothing found                                                                                             |
| Vault items                      | No                                                             | Yes. Asks the owner each time, also in an automatic turn, which is refused outside the owner's own chat. With Full access it opens without asking, as on other engines | `server/dispatched-tool/unasked.test.ts`; `e2e/run-pi-own-server.ts`: refused, then opened, and the value never reaches the model                         | Nothing found                                                                                             |
| Delegation to other Agents       | No tool for it                                                 | Through the server's tools                                                                                                                                             | `engine/chat-tools.ts:14`; `e2e/run-pi-tools.ts`: a Task on Pi, and its result back; `e2e/run-pi-topics.ts`: work handed to another Agent, and its answer | Nothing found                                                                                             |
| Private topics of an Agent       | Yes, beside an Agent on the same connection                    | Yes, as an ordinary topic                                                                                                                                              | `server/engine/pi-move.mongo.test.ts`; `e2e/run-pi-topics.ts`: its own rules and memory, apart from the Agent’s conversation                              | Nothing found                                                                                             |
| Questions between topic and chat | Yes                                                            | The Agent answers a topic's question in a session without tools                                                                                                        | `engine/topic-relay.test.ts`; `server/bot-topics/restricted-answer.test.ts`; run once through the real server                                             | Nothing found                                                                                             |
| One answer without tools         | Yes, direct connections only                                   | Yes: no tool, no connector and a home of its own. Through Mexerica AI when Pi has no key                                                                               | `runtime-test/mexerica-pi-turn-profile.test.mjs`, `server/own-ai-answer.test.ts`; a quick question through the real server                                | The text of a real chat summary not checked                                                               |
| Quick reply decision             | Yes, direct connections only                                   | Yes, by the model that answered or another one of the person's keys. Not by the models made only for this                                                              | `engine/quick-decision.test.ts`; `e2e/run-pi-replies.ts`: before and after the move; once with a real Gemini model, about 3.5 s of the 4.5 s it has       | The models made only for this                                                                             |

## Attachments and media

| Function                           | Embedded                                         | Pi                                                                                                                                                                                                | Proof                                                                                                                                                                                | Missing in Pi                                                      |
| ---------------------------------- | ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------ |
| Ordinary attached file             | No, text only                                    | Opens it on the computer, without a card                                                                                                                                                          | `engine/chat-turn.ts:111`; `e2e/run-pi-context.ts`                                                                                                                                   | Nothing found                                                      |
| Image in the message               | On the official OpenAI route                     | On a connection by key whose model takes images, and with Mexerica AI on the models the server names in `MEXERICA_AI_GATEWAY_IMAGE_ROUTES`: Pi opens the file. A server that names none gets none | `engine/responses-image-rejection.test.ts`; `e2e/run-pi-keys.ts`; `e2e/run-pi-context.ts`; `server/ai-gateway.test.ts`                                                               | Nothing found. The official server names none until its owner does |
| Image connection choices           | Yes, direct connections                          | Yes, the keys connected on Pi. Gemini asks for the declaration to Google, as before                                                                                                               | `apps/desktop/electron/main/mexerica/pi-image-connections.test.ts`, `chat-images/gemini-image-pi.test.ts`                                                                            | No real image was generated                                        |
| Selected PDF, sent after consent   | Yes, on eligible connections                     | Yes, whole where the provider takes it, else its text. Google asks for the same declaration                                                                                                       | `engine/responses-attachments.test.ts:20`; `e2e/run-pi-files.ts`; `runtime-test/mexerica-pi-files.test.mjs`; `e2e/run-pi-chat-files.ts`: posted in the Agent’s chat, as the app does | Run with Google only; the others by test                           |
| Selected audio, sent after consent | Yes, on an eligible OpenAI connection            | Yes, where the provider takes it, else a notice                                                                                                                                                   | `engine/responses-attachments.test.ts:20`; `runtime-test/mexerica-pi-files.test.mjs`                                                                                                 | Not run through the real server                                    |
| Selected video, sent after consent | Yes, original or frames, direct connections only | Yes, whole or up to twelve images. The Desktop reads it itself                                                                                                                                    | `engine/selected-video.test.ts:15`; `e2e/run-pi-files.ts`; `runtime-test/mexerica-pi-files.test.mjs`                                                                                 | On a server with the CLI it needs `ffmpeg`                         |

## Conversation, use and cost

| Function                       | Embedded                                          | Pi                                                                                                      | Proof                                                                                                                   | Missing in Pi                                                          |
| ------------------------------ | ------------------------------------------------- | ------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| Use per turn                   | Tokens, and per call on the official OpenAI route | Input, cached input and output tokens, with the model, once per turn                                    | `engine/chat-session.ts:211`; `runtime-test/mexerica-pi-usage.test.mjs`; `e2e/run-pi-usage.ts` and `e2e/run-pi-keys.ts` | Nothing found. On Mexerica AI the sum equals the gateway’s own records |
| Cost                           | Not checked                                       | Shown in the app, at list prices                                                                        | `e2e/pi-installed-cost.ts`: a known usage, on a Mac and on Windows                                                      | Nothing found                                                          |
| Summary of a long conversation | On the official OpenAI route                      | Pi has its own automatic summary                                                                        | `engine/background-summary-settings.test.ts:14`; `e2e/run-pi-context.ts`: rules and summary sent once after it          | Nothing found                                                          |
| Resume after a crash           | Sealed return point, 24 hours                     | Pi's session file                                                                                       | `engine/return-point.test.ts:91`; `e2e/run-pi.ts`, `e2e/run-pi-faults.ts`: see Faults below                             | See Faults below                                                       |
| Stored history when moving     | Recent text                                       | Recent text                                                                                             | `preview/preview-history-preamble.ts:26`; bench, both directions                                                        | See what a move loses, below                                           |
| Provider error shown           | A generic message                                 | The provider's own reason, without keys                                                                 | `runtime-test/pi.test.mjs:904`, `:943`                                                                                  | Not checked in the app                                                 |
| Fallback to another engine     | Never automatic                                   | Follows the team's list, except an Agent moved from the embedded engine, which never changes on its own | `e2e/run-pi-faults.ts`; `preview/runtime-fallback.test.ts`                                                              | Nothing found                                                          |
| Scheduled turns                | Not checked                                       | Yes                                                                                                     | `e2e/run-pi-faults.ts`: on the real minute                                                                              | The embedded engine not checked                                        |

### Faults

Each was run with the real Pi, on Mexerica AI, by `e2e/run-pi-faults.ts`, `e2e/run-pi-usage.ts` or
`e2e/run-pi-people.ts`.

| What happens                                                   | Result on Pi                                                                                                                                                                                                                                                                                                             |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| The computer's connection is lost in a turn                    | The command runs once. The turn ends with a notice and is not sent again; the next message goes on in the same conversation                                                                                                                                                                                              |
| The computer or Pi goes away while it answers                  | With no tool begun, the request is answered again by itself, once. Pi keeps the proof on disk until its first tool, and whoever removes it has the claim. Without proof the person is told. Run by `e2e/run-pi-crash.ts`                                                                                                 |
| The computer or Pi goes away while a call waits for the person | The card stays open. A yes lets that same call run once, when the Agent makes it again; another call, or any doubt, asks again. Run by `e2e/run-pi-crash.ts`                                                                                                                                                             |
| The server restarts in a turn                                  | The turn goes on: one command, one answer                                                                                                                                                                                                                                                                                |
| A usage limit cuts a turn that already ran a tool              | The tool is not run again. A continuation waits for the limit and goes on in the same session                                                                                                                                                                                                                            |
| The same, and the computer lost its record of the session      | Nothing runs again. A notice says how much was done and asks the person                                                                                                                                                                                                                                                  |
| Only Pi's own session file is gone                             | The adapter hands the message back before Pi reads it, and the server sends it again with the recent history, once. A continuation after a limit does not run again: the notice asks the person. With the server or the computer one version behind, a new Pi session starts without the earlier conversation, as before |
| Two people on one shared computer                              | Neither sees the other's messages or memories. **The working folder is the computer's, so both see the files in it**                                                                                                                                                                                                     |
| A conversation is idle                                         | Its Pi processes end by themselves, and the next message starts Pi with the history. Run with the wait cut from 30 minutes to 20 seconds                                                                                                                                                                                 |

## Connections and installation

| Function                         | Embedded                           | Pi                                                                                                          | Proof                                                                                                                                                                                                    | Missing in Pi                                                                                                      |
| -------------------------------- | ---------------------------------- | ----------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Mexerica AI                      | Yes                                | Yes                                                                                                         | `engine/managed.test.ts:43`, `runtime-test/mexerica-pi.test.mjs:97`; bench; once with a real Gemini model through a gateway: talk, tools with approval, a refusal, an image, a PDF as text and the limit | Other models behind it, and the official service, not checked                                                      |
| The person's own key             | Yes                                | Several connections, each with its own key: OpenAI, Anthropic and Gemini formats, and a server of one's own | `runtime-test/mexerica-pi-connections.test.mjs`; `e2e/run-pi-keys.ts`; once with a real Gemini model, the same steps                                                                                     | The real OpenAI and Anthropic services, and a PDF sent whole to the real Google, not checked                       |
| Several profiles of one provider | Yes                                | Yes, a name of its own per connection                                                                       | `engine/catalog.test.ts:120`; `e2e/run-pi-keys.ts`: four side by side, two of one service                                                                                                                | Nothing found                                                                                                      |
| Where a key is kept              | System credential store            | A file in the account's home, copied per conversation                                                       | Code: `engine/host.ts`, `image/pi-session.mjs:81`                                                                                                                                                        | Nothing: a file is the choice made, and the dialog of the move says it                                             |
| List of models                   | Yes, with the ones the owner hides | Mexerica AI routes, without the ones the owner hid, and Pi's own                                            | `engine/catalog.test.ts:60`, `engine/catalog-pi.test.ts`; `server/pi-mexerica-ai.test.ts`                                                                                                                | Nothing found                                                                                                      |
| Effort and fast mode             | No choices offered                 | What the computer reports for Pi                                                                            | Code: `server/engine/report.ts` (`engineStatus`)                                                                                                                                                         | Not checked with Pi                                                                                                |
| Private Linux server             | Off in this code                   | Yes, from the first CLI that carries Pi; the published 0.40.0 and 0.41.0 do not                             | `engine/vps.test.ts:50`; `e2e/run-pi-own-server.ts`: installed, joined, updated to this code, killed in a turn, stopped, updated again, on Mexerica AI and on a key of one’s own                         | A real reboot, tried only as a stop and a start                                                                    |
| Hosted cloud computer            | No                                 | The image has the adapter                                                                                   | Code: `apps/backend/src/lib/claude-code-preview/local-runtime-catalog.ts`                                                                                                                                | Not checked                                                                                                        |
| Part of the app, updated with it | Yes, verified by digest            | Yes, at a fixed version                                                                                     | `engine/catalog.test.ts:21`; `apps/desktop/electron/main/mexerica/bundled-pi.test.ts`; every `e2e/` run uses it                                                                                          | On a Mac, an update of the installed app not checked with a signed build. On Windows: `e2e/pi-installed-update.ts` |

## What is still open

Every row above that names something missing in Pi falls in one of these, each with its ticket. What a
move leaves behind by design is in the next section. What has to be built comes before anything of
the embedded engine is deleted (the order is in MEP-2826).

| Kind               | What                                                                                                                                                | What closes it                                                                                                 | Ticket   |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- | -------- |
| To check           | A real image made with a Gemini key on Pi                                                                                                           | A run with a key on a paid Google plan                                                                         | MEP-2896 |
| Left out           | The models made only for the quick reply decision                                                                                                   | Nothing: on Pi a chat model decides. A choice made on the built-in AI goes on until that connection is removed | MEP-2897 |
| To build           | The move to Pi on iPhone, Android and the CLI                                                                                                       | The same offer the Desktop makes                                                                               | MEP-2898 |
| To build           | A hosted cloud computer, and a real reboot of a private Linux server                                                                                | Pi run on each                                                                                                 | MEP-2899 |
| Maintainer decides | Two people on one shared computer                                                                                                                   | One working folder for both, as now, or one each                                                               | MEP-2900 |
| To check           | The real OpenAI and Anthropic services, and a whole PDF to the real Google                                                                          | A run with a key of each                                                                                       | MEP-2901 |
| To check           | Effort and fast mode, the text of a chat summary                                                                                                    | A run that looks at each                                                                                       | MEP-2901 |
| To check           | Choosing a folder and a provider's error in the app                                                                                                 | A run that looks at each                                                                                       | MEP-2901 |
| To check           | Audio, a real connector, a Plugins plan up to the sending, a search with a result, the server tools not called yet, other models behind Mexerica AI | A run of each through the real server                                                                          | MEP-2901 |
| To check           | An update of the installed app on a Mac, with a signed build                                                                                        | A run from one version to the next                                                                             | MEP-2901 |

## Moving an Agent

`MEXERICA_PI` says who has the Pi the app carries: `off` (nobody, the default), `teams` (the ids in
`MEXERICA_PI_TEAMS`) or `everyone`. The server tells each computer with the pings of its tunnel, so a
change needs a server restart and no new app; a server that says nothing counts as `off`, and a
dropped connection keeps the last answer. Off, the app runs only a Pi the person installed, takes no
key for Pi and no Agent starts on it unasked. On, the owner of an idle Agent can move it from the
embedded engine to Pi on the same computer, through the existing `POST /agent/bots/:sessionId/engine`.
The way back needs `MEXERICA_ENGINE_ENABLED`: turning that one off as well leaves no embedded engine
to return to.

Back to `off`, the Pi the app carries finishes the answer under way and starts no other:

- A conversation whose model the embedded engine has on the same connection and account returns to it
  by itself once idle (`pi-return.ts`), also one that started on Pi. Where that is not certain, it waits.
- One that waits keeps its messages and routines in its queue (`heldOnPi` in `pi-switch.ts`, asked by
  the same gate as a paused turn). Everyone in it sees why; only its owner may choose another model,
  and then the queue goes on. No default, fallback or earlier model is chosen for them.
- Each conversation decides for itself: an Agent may return while a topic of it waits. While the Agent
  itself waits, so do its topics, unless their owner gives them another connection.
- A message its sender chose to hold for the computer (`computer-wait`) does not go after the choice,
  as after any move: it ends as failed, with its text kept.
- A post from a chat channel (Slack, Lark, Discord, WhatsApp) is refused instead: nothing keeps it.
- A Task opened on Pi cannot go to the embedded engine: its owner chooses another agent.
- A Pi the person installed is theirs: nothing is held and nothing leaves it unasked, but an Agent the
  owner had moved there. The computer's report says which one runs (`cli.bundled`); one that says
  nothing counts as the person's own, as no published app or CLI carried Pi before saying so.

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
  it, so that one interrupted halfway still answers. The same request again moves the ones left. After an
  interrupted return the Agent's screen offers to finish it, whatever the switches say.
- A topic opened, or given another model, during a move waits for it and uses the engine the Agent is on
  by then. A move refuses to start while that is going on.
- A conversation or topic that is busy refuses the move. A computer that is off does too.

Tests: `server/engine/pi-move.test.ts`, `server/engine/pi-move.mongo.test.ts`,
`server/engine/pi-move-topics.mongo.test.ts`, `server/engine/pi-move-own-key.mongo.test.ts` and `engine/catalog-pi.test.ts`.
`scripts/e2e/run-pi-move.ts` runs both engines through the real server. `scripts/e2e/run-pi-round-trip.ts`
takes an Agent with 45 messages of the person's to Pi, back and to Pi again, and after each move
counts what the person sees, what the model is sent, the file, the connector's calls and an open
question, which holds the move until it is answered. `scripts/e2e/pi-installed-move.ts` does the same in the installed app, on a Mac and on Windows, and `pi-installed-finish.ts` finishes an interrupted return there. `scripts/e2e/run-pi-pilot.ts` names one team, moves, forgets the team and
returns, three times over. The bench ran the embedded module and the real
Pi in turns over two round trips.

### What a move loses, in either direction

- **Older messages in the agent's context.** About 32,000 characters of recent text go along, plus the
  saved summary. The transcript in the app stays whole. Each engine is sent
  every message of an open session, so another 32,000 characters hold the older ones: the short ones
  whole, the beginning of the long ones (`server/engine/earlier-turns.ts`). If these would overflow,
  the first and last two verified direct owner requests in the older history take priority. When
  a direct request needs shortening, excerpts keep its beginning, middle and end within the same
  budget. Other messages may still drop out. Later corrections take precedence.
  The excerpts are history, never approval. Chat notices, card replies and unattributed messages
  get no such priority. Berga has its own continuity. Past that, Pi is told to
  read the rest with `read_conversation`, a tool the embedded engine does not have.
- **Results of earlier tool calls.** The name and the input go along; the output does not.
  The embedded engine stores no call, so what it answered in a chat is read from the chat itself
  (`server/engine/chat-answers.ts`).
- **Images and other media of earlier messages.** Only text is carried.
- **The agent's reasoning and its native session.** The destination always opens a new session, also
  when returning. The embedded engine's return point and Pi's session file are not reused.
- **Anything left running.** Background commands and watchers are not carried over.

### What is lost going to Pi

The embedded engine offers these only on a key of the person's own:

- The card that approves one public search. It does not go to Pi, which searches with the person's own
  key from **Settings > Web research**, or with the server's search when its administrator turns it on.
  The dialog of the move says so to an Agent's owner who had the card.
- The quick reply decision by a model made only for it. One chosen before the move goes on, as long as
  that connection stays on the computer.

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
- A topic opened while the Agent was on Pi stays on Pi, and goes on answering there while the team has
  Pi.
