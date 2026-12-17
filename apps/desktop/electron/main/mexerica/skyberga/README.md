# Skyberga main integration

## Desktop host integration for contract 1.2

The active session reads Jev settings on start and publishes a new revision on source or consent changes.
A session opt-out remains in force until the session explicitly opts in or ends. Native typing requires a
freshly observed editable control and a single-use approval. The HUD receives only a description of the edit.

The Mac app and backend default to enabled. Set `MEXERICA_SKYBERGA_ENABLED=false` or `0` to disable
the feature operationally. The per-account `enabled` preference survives app restarts. A new session
still requires an explicit user action and starts in Show me. Execution modes
are available by default on a new profile but require an explicit mode change and
the action's own approval. Live has no default provider, media or consent.
This release offers Jev through a dedicated per-account TypeSafe key, validated in a
separate connection test before storage. Cloud decisions are not offered.

- After explicit confirmation, the main process sends the image directly from memory to the conversation's
  standard attachment store. Only a ready transfer ID and size go to the active chat. The host checks the
  session generation and acknowledges both readiness and dispatch. The HUD sends any question separately
  after the attachment is accepted. No temporary image file is created by Skyberga.
- The authenticated device operation `prepareBrowser` accepts a grant and an exact origin. The isolated
  driver must attest the foreground Chrome process, native window and one active tab at that origin.
  The action path checks the binding again at dispatch. A blank page, a different origin, an ambiguous
  tab or an existing personal profile cannot authorize a command. The backend tool currently consumes
  existing bindings only. Provisioning an approved initial page is a separate prerequisite.

Use one `createSkybergaRuntime` per desktop, after its authenticated backend advertises the flag. Keep the existing paths in service when the flag is off and the request has no Skyberga scope.

- Register `registerSkybergaIpc` against the known app and HUD `WebContents`, their exact document URLs and the current authenticated conversation. Connect the isolated `createSkybergaBridge` from the main-frame preload. Bind `approvalFocused` to the HUD's focused ticket.
- Funnel all scoped legacy CUA, exec, browser and Full Access routes through the backend `createSkybergaPolicy` and desktop `dispatchLegacy` before their own dispatch. Give the boundary the actual authenticated turn and exact command or logical intent. The legacy adapter must send the admitted request and honor its signal. Any mutation that needs a virtual pointer or keyboard goes through the controller's action slot or an attested executor.
- Keep one `createSessionGrants` per authenticated device controller. Bind the backend-confirmed grant to `grantAllowed` and revoke the previous generation on controller changes. Stop and disconnect end the grant. Pause and replacement revoke the generation without releasing the session lock. An expired session must end before a new one can start. Pointing gets a dedicated show grant for capture and confirmation, and acting requires another explicit mode change. Call `finishTurn` from the trusted turn lifecycle. Feed existing screen and browser reads into `hadSurfaceRead` so they count alongside reads tracked by Skyberga.
- Build and sign `skyberga-guard.swift` in the desktop staging path and pass its absolute path and the bundled `cua-permission` path to `startSkybergaInputGuard`. Use the real direct `ChildProcess` for `prepareDispatch` and pass the Onda A `releaseInputOnInterrupt` hook from the bundled driver config to main. Main can terminate the child and confirm cleanup independently if the watchdog dies. It must defer writing the RPC until the returned closure runs. An authenticated browser attachment also needs its own proven interruption cleanup.
- Create the HUD with the dedicated preload, pass `onInputScope` to the native guard and wire focus selection to the composer or current approval ticket. The HUD uses content protection. ScreenCaptureKit callers must also exclude `captureExclusion()` from their capture filters. Provide a stable, unredacted surface identity from trusted metadata before AX or pixel capture. The crop adapter must target the exact surface supplied by the controller. Before returning any observation or crop, the trusted adapter checks the surface, redacts displayed fields and keeps AX tokens, raw identity and crop bytes in main.

## Resume readiness (IPC v2)

Call `disconnect()` on transport loss and `reconnect()` after the authenticated transport
returns. Keep `connected()` current. A reconnect cannot authorize a terminated grant.
Only main publishes `paused_human.canResume`. Health changes and local cleanup completion
refresh it immediately. While paused, main also checks shared cleanup and retries guard
recovery once a second. Recovery never sends a command or starts another generation.

## Wave C ports

- Pass the action runner's `resolve`, `observe` and `prepareDispatch` to the runtime, with the overlay host's `show` as its display port and `preclick` as the runner's highlight port. Both ports require a completed native render for the currently observed intent. Route AX through `createDriverWindowObserver` and the direct driver's structured window state. Main checks the frontmost window and guard before each read. Supply a stable, private surface identity bound to the frontmost window lifetime. A capable prepare adapter translates the already typed call to one write and checks a specific postcondition. Unknown effects remain uncertain. For text entry and URL paths, the adapter must supply a safe description of the material effect before approval can be issued.
- Start the direct browser executor with `CUA_DRIVER_BROWSER_PROFILE_ROOT` set to the unique path passed to the supervisor. The same executor owns `browser_prepare` and the later browser calls. Pass `interruptBrowser` to the runtime. After the executor is reaped, the supervisor cleans only the child processes and profiles bearing that private path. Provide the exact native window/tab binding and current profile consent. Existing user profiles are outside this isolated launch path.
- Register `SKYBERGA_CROP_PROTOCOL` before Electron ready and handle it only in the HUD's session. Allow that scheme as an image source in the HUD's CSP. Expose `createSkybergaPreloadApi` from the main frame. Use `skybergaProviderKeychain(keychainFor)` and the bundled overlay binary's native key prompt. Saving and testing are separate operations.
- Spawn the arm64 overlay helper from its packaged absolute path and subscribe it to validated snapshots with their private geometry deadlines. The AX driver read starts the one-second window; helper startup and decision settings preserve that deadline. Add its reported window IDs to the capture exclusion list. The overlay helper uses AppKit and Core Animation with no Accessibility reads.

## Point & Ask 1.1 ports

- `registerSkybergaIpc` registers both Point & Ask channels. `createSkybergaPreloadApi` exposes the additive `point` bridge. Drive HUD transparency with `setClickThrough`; focus for composer and approval uses regular input.
- Pass configured mandatory and user-protected bundle IDs to the runtime alongside the built-in policy. Set `pointPinCapture.locate` to `createDriverPointPinLocator` and supply the privacy-filtered window crop adapter as `pointPinCapture.crop`. The adapter reads the admitted window only and rechecks the supplied authorization at the pixel boundary. Feed live drag geometry from the trusted gesture adapter to `controller.setPointDragRegion`. Final region bounds go through `point.pins`. Keep the existing single-crop path for confirmation and sending.
- Subscribe `overlay.render` directly to the controller to pass private geometry deadlines. Native pin badges and drag outlines expire with their geometry; pinned crop capabilities have their own 60-second lifetime.
- Bind the conversation response and its original private destination with `controller.setPointReply` in the matching generation. Supply `pointReplyActions.preparePaste` with a dedicated executor that returns a synchronous window-bound write after preparation. Keep preparation free of clipboard and input effects. The main reauthorizes immediately before invoking that write. Route `pointReplyActions.openConversation` to the app window with the supplied conversation and reply context.

## Skyberga Quick preferences and Practice harness (Phase 0)

- `preferences.ts` persists optional `quick` feature flags. The Quick switch defaults to on, but this phase does not enable any child capability or open a microphone. Older profiles without `quick` use these defaults.
- Both `preferences.ts` and `effectiveQuickSettings` enforce the switch hierarchy: when the master Skyberga switch (`enabled`) is off, no Quick flag can be enabled or take effect; when `quick.enabled` is off, child Quick flags cannot be enabled or take effect.
- `apps/desktop/local-runtime/skyberga-fixture.swift` adds the `Skyberga Practice` window (`--practice`, `--locale en|pt-BR`, and `practice:*` stdin commands) for local latency and verification tests alongside the existing fixture window, exercised by `skyberga-smoke.mjs` and `apps/desktop/scripts/mexerica/skyberga-bench.mjs`.

## Screen annotations (`ink`, contract 1.5 — Phase 1)

- `packages/skyberga/src/v1.5.ts` and `ink.ts` add contract version `1.5` additively without altering `1.1–1.4`, defining `INK_LIMITS`, `validateInkRequest`, `parseInkLines`, `checkInkBudget`, `LIVE_TOOLS_V15` (`draw`), and `supportsContractVersion`.
- Bot drawings use `skyberga_ink` on a user-started Show me session. A `frame: true` request grants only short-lived window coordinates, not a screenshot or accessibility content. The drawing must send the exact returned frame, window and dimensions in the same turn.
- The Bot path is available by default. It uses coordinates only: named targets and persistent `keep` annotations are not offered here. Main rechecks window ownership and bounds, and the native overlay clips to the same foreground window. Clearing, changing the window or stopping revokes the coordinates. Live does not advertise `draw` yet.
- `skyberga-overlay.swift` renders ink ops on a dedicated `inkLayer` keeping `ignoresMouseEvents = true`, `sharingType = .none`, `reduce motion` support, and TTL/`keep` limits.

## Instant local commands and exact-label clicks (Phase 2)

- `instant.ts` and `instant-tables.ts` implement the closed whole-sentence pt-BR/en grammar (scroll, tabs, zoom, find, back/forward/reload/undo, open app, validated http/https URL, click label, clear, pause/stop/cancel) while rejecting questions, conditionals, negations, HTML, and multi-verb phrases.
- `label-match.ts` validates helper payloads (<= 200 labels, NFKC normalization, bounded rects) and performs collision-aware exact matching with a single-observation cache invalidated on every interaction.
- `quick-runner.ts` enforces flags, session mode (`instantInShow` allows light navigation in Show me while keeping undo, open app/URL, and label clicks in Act mode; clear/pause/stop/cancel always work), protected apps, own HUD, locked screen, `SafetyGate`, single-use approval for label clicks, and post-approval pixel revalidation via `frameChanged` (`quick_stale_target`). Telemetry never logs user text, queries, or URLs.
- `apps/desktop/local-runtime/skyberga-ocr.swift` (built by `prepare.mjs`, smoke-checked by `skyberga-smoke.mjs`) and `ocr-adapter.ts` run on-device Apple Vision OCR over the admitted target window only, returning `quick_unsupported` on non-macOS platforms.
- `quick-host.ts` connects `createQuickRunner` and `overlay.clearInk` to `registerPanelHost` (`host-ipc.ts`) in `bootstrap.ts`; when `quick.enabled` or `quick.instant` is off (default), HUD text passes through untouched.

## Local voice, early transcription and correction (Phase 3)

- `packages/skyberga/src/quick.ts` and `v1.5.ts` add the 3 closed voice error codes (`voice_unavailable`, `voice_local_unavailable`, `voice_wake_required`) and `VOICE_LIMITS` without changing contracts `1.1–1.4`.
- `voice/utterance.ts` implements energy-based VAD, pause-triggered early transcription with discard on speech resume, 15s in-memory buffer trimming (zero disk writes), in-memory PCM16 WAV helpers, and overlapping transcript deduplication.
- `voice/control.ts`, `voice/veto.ts`, and `voice/wake.ts` enforce whole-sentence local controls (`pausa`/`para`/`cancela`/`limpa`), negation/conditional/punctuation veto, correction reconciliation (invalidating pending actions while honestly reporting already-dispatched ones), and configurable wake-word gating.
- `voice/asr.ts` and `apps/desktop/local-runtime/skyberga-asr.swift` (built in `prepare.mjs`, smoke-checked in `skyberga-smoke.mjs`) expose a common `AsrEngine` interface (`apple-speech` on-device for macOS, `sherpa` stub for Windows/Linux, and deterministic in-memory WAV `fake`).
- `quick-voice.ts` orchestrates mute, barge-in pause, single microphone ownership with Live, and privacy-safe telemetry (phase + text length only). `desktop-live.ts` and `bootstrap.ts` immediately revoke/block Live whenever `quick.voiceLocalOnly` is enabled.

## Step and goal verification (Phase 4)

- `packages/skyberga/src/quick.ts` and `v1.5.ts` add the 4 closed verification/plan error codes (`verify_unconfirmed`, `verify_failed`, `plan_aborted`, `plan_step_failed`), `VERIFY_LIMITS`, `StepExpectation` (`tree_text` | `region_change` | `none`), `VerificationVerdict`, and the closed privacy-safe `VerificationJournalEntry` validator without changing contracts `1.1–1.4`.
- `verify-rules.ts`, `verify.ts`, `verify-goal.ts`, `verify-plan.ts`, and `verify-jev.ts` implement deterministic read-only step verification (reusing `FRAME_GRID`/`frameChanged` at ~1.5% and `consistentEvidence`), immediate plan abort on unexpected modal dialogs or target window resizes, conservative "Save" receipt rules (never accepting a bare Save button or prompt-injection screen text), max-1 contradiction recheck, optional consented Jev fallback via `decision-client.ts` (1.5 s timeout, closed functional labels only, zero new endpoints), and opt-in single retry (`quick.verifyRetryOnce`, default off) limited to simple single clicks with empty evidence.
- `live-tool-bridge.ts` accepts an optional read-only `verifyCheck` port so Live `check` reuses `verify.ts` rules without duplicating verification logic or generating input.
- `QuickSettings.tsx`, `VerifyNotice.tsx`, `SkybergaHud.tsx`, and `copy.quick.ts` expose the `verifyRetryOnce` toggle, accessible verification notices ("Done" only with confirmed evidence), and all Phase 4 strings across all 10 locales.
