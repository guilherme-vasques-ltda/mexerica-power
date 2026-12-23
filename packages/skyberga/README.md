# Skyberga v2

Shared TypeScript contracts for backend, Electron main and HUD. The module has no environment
reads, driver access or Node imports. Validate untrusted JSON with the matching `is…` guard.
Records reject extra fields. Breaking changes require a new IPC version.

## Contract 1.4

The private package `@mexerica/skyberga` is at 2.4.0. Its root, `./v1.4` and
`src/v1.4.ts` export `SKYBERGA_CONTRACT_VERSION = '1.4'`. The legacy index exposes
`v14`. IPC stays at version 2. The package defines the Live protocol and pure checks.
Main owns the transport, permissions, physical interruption and execution.

### Live lifecycle and HUD

The Live stream runs alongside the existing session. Keep the 1.3 session and decision
payloads unchanged. Use `SkybergaLiveBridge` and `SKYBERGA_LIVE_IPC` on both peers.

| Channel                        | Signature                                             |
| ------------------------------ | ----------------------------------------------------- |
| `skyberga:v2:live:getSnapshot` | `() => Promise<LiveSnapshot \| null>`                 |
| `skyberga:v2:live:command`     | `(command: LiveCommand) => Promise<LiveCommandReply>` |
| `skyberga:v2:live:snapshot`    | `(snapshot: LiveSnapshot) => void`                    |

Subscribe with `onSnapshot` before reading. Null means no session. Every `LiveSnapshot`
binds `sessionId`, `generation`, `revision`, `updatedAt` (Unix milliseconds), `config` and
`broadcast`. Only main publishes. Reject stale generations and non-increasing revisions.
Use the actual transmission indicators from `LiveBroadcastState` for the HUD.

| State             | Behaviour                                                                                                                                                            |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `live_off`        | No config or provider. All four indicators are false.                                                                                                                |
| `live_connecting` | The provider is selected. All indicators remain false.                                                                                                               |
| `live_listening`  | Active with mic, screen or both live. No playback.                                                                                                                   |
| `live_speaking`   | Active with playback. Mic and screen reflect actual input.                                                                                                           |
| `live_paused`     | A closed `LivePauseReason` is required. All four indicators are false. `comesBack` says what continuing the session puts back on the air: `mic`, `screen` or `both`. |

Only a pause carries a non-null `pausedReason`. On protected apps, Secure Input,
consent revocation or loss of the target, synchronously stop capture, playback and actions.
Discard buffered media, revoke pending work and invalidate the stream generation before
publishing. Recovery alone never resumes the session. A new stream must have a fresh
generation, even when reusing the same provider. Keep Stop and double Escape available.

### Provider and media admission

Every command carries the existing session ID and generation. `startLive` requires
`config`. Only `bargeIn` takes `cause`. The remaining commands are `stopLive`, `muteMic`
and `unmuteMic`. Main checks the authenticated frame, current grant and explicit Live
consent for the chosen provider, credential source and media. Unmute cannot clear a
privacy pause. Consent for Decisions never authorizes Live.

- Select exactly one of `gemini_live` and `openai_realtime`, plus `cloud` (Mexerica
  gateway) or `byok` (dedicated Keychain account for that provider). Never use subscription
  OAuth, try a different credential or change providers automatically. Validate the start
  response with `isLiveStartReplyFor(command, reply)`. Use `isLiveErrorFor(config, error)`
  for later errors. Provider key errors apply only to BYOK.
- `resolveLiveConfig` requires explicit `voiceEnabled`, `videoEnabled` and `maxFps`.
  Enable at least one stream. With video enabled, require a positive rate at most 1 fps.
  Only `bargeInBudgetMs` has a default (50 ms). Stop playback in less than that budget.
  Report the actual `lastBargeInMs`, including missed deadlines, and cumulative `framesSent`.
- Check `canCapture` before sampling. Exclude own windows and apply the private capture
  mask. Run FrameGate on a local 256 × 160 comparison image. Main checks
  `canSendLiveAudio(snapshot, facts)` or `canSendLiveFrame(snapshot, facts)` again
  immediately before sending. Supply fresh private capture facts and current consent bound
  to the session, generation, provider and credential source. Frames also require a change
  and a full interval between monotonic timestamps. Null `lastSentMs` means first frame.
  Serialize sends and update the timestamp on dispatch. Never put media or credentials in IPC.

### Model tools

Only main constructs a `LiveToolRequest` from the stream binding and a recognized tool.
Keep arguments private under an opaque single-use `inputRef` bound to the request.
`routeLiveTool(snapshot, request, facts)` compares the original and current grants, scope,
provider, credential source, consent and capture admission. Null blocks submission.
Pass a valid route only to `LiveToolBridge.submitToSessionController`.

- `show`, `find` and `check` are read-only. Never translate them to a write.
- `background` and `act` require `allowAct === true`, the exact mode grant and fresh
  approval. Revalidate the referenced action and target through the session controller,
  safety gate and action runner, including post-approval observation. No tool can set
  mode, approve itself, dispatch directly or skip verification.

Use `v14Fixtures` or `createV14Fixtures(now)` from `./fixtures`. The 32 ms example
is a synthetic HUD scenario. Validate real interruption latency in the native host.

## Contract 1.3

The `./v1.3` entry and `src/v1.3.ts` retain `SKYBERGA_CONTRACT_VERSION = '1.3'`. IPC remains at version 2.
The apps have separate dependency trees. Opt in together in main, preload, HUD and backend.
Until then, keep consumers on their existing relative imports. The guards in `./v1.2`
and `./v1.1` reject both new sources. The legacy index also exports a `v13` namespace.

### Provider selection

`JevSource` (alias `DecisionSource`) and `JEV_SOURCES` define five explicit choices.
`JEV_MODELS` pins the model even when the optional `model` field is absent. Reject a
conflicting model with `isJevModelFor(source, model)`. `DECISION_PRIMITIVES` defines
the two new adapters' operations.

| Source          | Model               | Decision operations for E.3.1                                       |
| --------------- | ------------------- | ------------------------------------------------------------------- |
| `cloud`, `byok` | `jev-1.14.0`        | Existing Jev adapter                                                |
| `openrouter`    | `typesafe/jev-1.14` | Existing OpenRouter adapter                                         |
| `gemini`        | `gemini-decision-2` | `noul`, `choice` at `POST …/v1beta/decisions`                       |
| `openai`        | `gpt-6-luna`        | `predicate`, `choice` at `POST https://api.openai.com/v1/decisions` |

Main owns transport and credential discovery. No adapter runs in this package. Validate
`DecisionConfig` and `DecisionResult` before using `decisionRisk`. Bind every request to
the selected source, consent revision, session, generation and request ID. Discard stale
results after revocation or source changes. Never try another provider on failure.

### Credentials and consent

- `OpenKeyPrompt<Settings>` takes an optional `JevKeySource`. Omit the argument for
  TypeSafe BYOK. `keyPromptSource(args)` rejects unknown sources, cloud and extra arguments.
  Use a separate Keychain account for each explicit destination.
- Main projects only booleans into `JevKeyStatus`. Keep `keySaved` for TypeSafe and the optional
  `openrouterKeySaved`, `geminiKeySaved` and `openaiKeySaved` for dedicated keys.
  Only main discovers `geminiMexericaKeyAvailable`, `openaiMexericaKeyAvailable`,
  `geminiOAuthOnly` (Antigravity) and `openaiOAuthOnly` (Codex). Missing flags grant nothing.
  OAuth alone cannot satisfy an API key request. Never send keys, paths or tokens over IPC.
- `hasJevKey(status, source)` checks the dedicated key only. For explicit reuse, pass
  `MexericaKeyReuse` as the third argument, with the selected `source` (`gemini` or `openai`),
  `consent: true` and `reuseMexericaKey: true`. Main must reconstruct this from trusted
  preferences and live consent before each use. Never accept discovery facts from the renderer.
  `jevKeyOrigin` returns `'keychain'`, `'mexerica'` or `null`. If reuse is selected and
  authorization or availability is lost, stop. Omitting that choice would select a different
  credential. Key presence alone never authorizes sending a request.

### Failure handling

A `DecisionResult` with `status: 'error'` carries its source and a `DecisionError`.
The two new sources accept `missing_key`, `invalid_key` and `failed` in addition to the
shared failures. Only cloud may report `budget_exhausted`. For the action and HUD, use
`decisionErrorFor(source, reason)` and check `isErrorForSource(source, error)` before
publishing a snapshot with the current grant generation. `DECISION_ERRORS` maps each new
source to its own `_missing_key`, `_invalid_key`, `_unavailable` and `_failed` codes.
Offline and timeout map to unavailable, invalid responses to failed, and mismatched provider
errors to `comm_error`. A consent failure remains `consent_required`.

Use `v13Fixtures` or `createV13Fixtures(now)` from `./fixtures` for `keys`, `reuse`,
`snapshots` and `results`. Pair `keys.gemini_mexerica` with `reuse.gemini` or
`keys.openai_mexerica` with `reuse.openai`. The two OAuth-only fixtures have no usable key.

## Contract 1.2

The `./v1.2` entry and `src/v1.2.ts` retain `SKYBERGA_CONTRACT_VERSION = '1.2'`.
Existing `src/index.ts` imports and `./v1.1` retain the narrower 1.1 guards. Migrate
the controller, backend, preload and HUD together before sending 1.2 fields. In particular,
a 1.1 provider client must reject OpenRouter before choosing a Keychain account.

- Start in `show`. Require explicit `setMode` and `allowsSessionMode(mode, allowAct)`.
  Before every write, call `hasExecutionGrant(current, requested, allowAct)` with a trusted
  current grant. `background` and `act` require `allowAct === true` and distinct grants.
  Apply the same app protections, Secure Input checks and approval policy to both.
  `allowsActionVia(mode, via)` restricts `background` to AX first and then `pid-events`.
  Keep the physical cursor in place.
- `ActionResult` and `SessionSnapshot` accept optional `verified`, `via` and `observedSummary`.
  Use only `ACTION_VIAS` and the localizable codes in `OBSERVED_SUMMARIES`. Never send text
  from the observed window. Check `isActionResultFor(intent, result)` before publishing.
  Existing `verification` and `uncertainExecution` remain authoritative.
- `JEV_MODELS` selects `jev-1.14.0` for `cloud` and `byok`, and `typesafe/jev-1.14` for
  `openrouter`. Optional `model` on `DecisionConfig` and `DecisionResult` must match the source.
  Obtain consent for the selected source. Never switch providers on a missing key or error.
- `JevKeyStatus` keeps `keySaved: boolean` for TypeSafe and adds `openrouterKeySaved?: boolean`.
  Pass only this projection to `isJevKeyStatus` and `hasJevKey(status, source)`. Missing means
  unavailable. Use `OpenKeyPrompt<Settings>` for `openKeyPrompt(source?: JevKeySource)`.
  `keyPromptSource(args)` defaults an empty argument list to `byok`, accepts one explicit
  `byok` or `openrouter` and returns null for invalid IPC. Main owns the native prompt and
  separate Keychain accounts. Return only `{ saved, settings }` to the renderer.
- Use `v12Fixtures` or `createV12Fixtures(now)` from `./fixtures` for examples of snapshots,
  results and key status. Existing fixture catalogues keep their keys.

## Point & Ask contract 1.1

`SKYBERGA_VERSION` stays 2. Single-target selection, `SessionCommand` and `SkybergaBridge`
keep their existing shapes. Use `SkybergaPointBridge` and `SkybergaPointIpc` for the extension.
Only emit the new fields when both peers support 1.1. Older guards reject unknown fields.

`SessionSnapshot` optionally carries `pins?: readonly PointPin[]`, `dragRegion?: Bounds | null`
and `pointReply?: PointReply | null`. Use null until a drag in `pointing` meets the minimum
size. Clear pins, preview handles and replies on stop. Publish each change with a higher
revision. See `pointFixtures` and `createPointFixtures(now)` in `./fixtures` for `dragging`,
`preview`, `answered` and `blocked`.

Both `SKYBERGA_POINT_IPC` channels require `sessionId` and `generation`. Main validates the
sender and current session. These are contract definitions only.

- `skyberga:v2:point:pins` takes `PointPinCommand` and returns `PointPinResult`. The `type`
  is `addAxPin` (current AX hit), `addRegionPin` (with `bounds`), `removePin` (with `pinId`)
  or `clearPins`. Main assigns unique IDs and distinct slots 1 through `SKYBERGA_MAX_PINS`
  (5). Removal may leave gaps. The result extends `CommandReply` with `pin_limit` and
  `pin_not_found` errors. Validate region intent against the current window and B3 before
  capture. Bounds use global logical points. Both region dimensions must be at least 16.
  Redact `appName` and `elementLabel`. Optional `cropRef` is a local handle subject to
  the same 60 s lifetime and confirmation rules as a single preview.
- `skyberga:v2:point:reply` takes `PointReplyCommand` with `replyId` and `action` set to
  `copy`, `paste_to_target` or `open_conversation`. `PointReplyResult` echoes the request
  with `ok` and a typed `reason` on failure. Main resolves the current reply text and
  destination locally. The renderer never supplies either.
- `canPasteToTarget` controls button availability. Before writing, main must apply B2 and
  call `checkPointPaste(current, command, facts)` with the target bound to this reply and
  a fresh observation. Keep `PointPasteFacts` private. Require a matching process, window
  and surface, a known unprotected target and no sensitive input. Missing evidence blocks
  the operation. Only `allowed === true` permits paste.

## HUD and preload

Only `paused_human` carries the required boolean `canResume`. The pause reason records what
interrupted the session. Main publishes a higher revision in the same generation when readiness
changes. Recovery never resumes work. Enable Resume only for `canResume === true`. Main checks
the live guard, connection and cleanup again on an explicit `resume` command. The new schema
requires v2 channels for both preload and main. Reject v1 snapshots of a pause.

- `skyberga:v2:getSnapshot` invokes `() => Promise<SessionSnapshot | null>`. Null means no session.
- `skyberga:v2:command` invokes `(command: SessionCommand) => Promise<CommandReply>`. Check
  `ok` for a new snapshot or a stable error code. Main authenticates the sending frame and
  resolves the user, device and conversation. Only `start` omits session ID and generation.
- `skyberga:v2:snapshot` pushes a complete snapshot. `SkybergaBridge.onSnapshot` returns the
  unsubscribe function. Subscribe before reading. Ignore old generations and non-increasing
  revisions within a session and generation. Main owns session changes.
- Start in `show`. Both execution modes require explicit `setMode`. Enter approves only with the card
  focused. The renderer never receives the TypeSafe key, AX tokens or raw action arguments.
- `src/fixtures.ts` exports independent scenarios in `skybergaFixtures`. Freeze the UI clock
  at `FIXTURE_NOW` or call `createSkybergaFixtures(Date.now())` once per demo. Times are Unix
  milliseconds. Map `crop-demo` to a local test preview. No fixture grants execution.

## HUD data for Wave B

Update all producers together before first use of v2. The closed schemas now require the
following fields. There is no mixed-version rollout.

- During `acting`, `activity` is the phase and `action` is the verb. Use `overlay.appName`,
  `overlay.redactedWindowTitle` (nullable) and `overlay.semantic` for context. These fields are
  bound by the ticket's target hash. Derive overlay styling locally from phase and state.
- During approval, show `approval.action` and the nonempty `redactedSummary` from main.
  Generate the summary from the exact intent. If material details cannot be shown safely,
  decline the action. Never forward raw arguments or infer consent from focus.
- Classify known physical input as `mouse` or `keyboard`, unknown input as `takeover`.
  Use `pointing` on interruption, `pointingEnded` on release, `disconnected` on tunnel loss,
  and `approvalDeclined` or `approvalExpired` when the ticket ends without approval.
- A competing session returns `busy_session` on start (409, fixture `busySessionReply`).
  Never attach the other session's identity. `busy_human` remains a separate gate outcome.
- During crop confirmation, show `recipientName` and `redactionCount`. Bind `selectionId` to
  the actual recipient in main. Invalidate on recipient change and erase the in-memory crop
  on dismissal or after 60 seconds from `createdAt`, even without a reply.
- Only `stopped` carries `summary`. Count uncertain outcomes separately from verified completions
  and pre-dispatch cancellations. Approval counts decisions independently of execution.

## Controller obligations

1. **B1.** On any `GuardEvent`, stop or entry into pointing, revoke the generation, queue and
   approval slot before changing state. Interrupt the actual executor and release held inputs.
   Ending pointing never resumes acting. For an interrupted action, use `not_dispatched` only
   when proven. Otherwise report `uncertainExecution: true` and never retry automatically.
2. **B2.** Check the current dedicated grant and gate on every route, including legacy CUA,
   browser, full exec and Full Access. Only `kind === 'allowed'` passes. Human contention
   maps to 409 and policy denial to 403. Fail closed on communication errors. Validate logical
   actions before translating to the Spike-approved driver. Check destination changes separately.
3. **B3.** Call `canCapture` with trusted system and user restrictions before geometry, AX or
   pixels. Use global top-left logical points, window-relative logical bounds and pixels per
   point for scale. Keep preview handles local and temporary. Check `confirmsCurrentCrop`
   against the live snapshot and clear the selection synchronously. Redact labels, titles,
   descriptions and summaries before constructing records. Schema checks cannot detect PII.
   Require consent and availability before sending to the chosen provider. Cloud additionally
   requires an active session, a 32 KiB request cap and atomic budget reservation. Never switch
   providers on failure. Apply `decisionRisk` to the local floor when a decision is required.
4. **B4.** Only main imports `src/approval.ts`. Create one slot per controller. `issue` replaces
   any prior ticket. The slot binds canonical JSON with HMAC-SHA-256 and a private random key.
   Only `respond(...) === 'reobserve'` starts a fresh observation. Recheck focus, surface,
   unredacted identity locally, browser authorization and grant. Obtain a fresh AX token from
   the driver. Supply that observation to `consume` immediately before dispatch. Only
   `'approved'` passes. The 20 s deadline is exclusive. A new snapshot ID is required and all
   other target fields must match exactly. Clean up authenticated attachments on interruption.

These contracts do not register handlers or enable execution. The Spike must validate native
interruption, input classification, AX resolution, panel behavior, browser bindings and Jev
calibration before integration.

Run all contract tests from the repository root with `bun test ./packages/skyberga`.
