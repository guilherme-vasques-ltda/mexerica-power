# Skyberga main integration

## Linux / X11

The Linux entry stays off by default. For a local X11 session only, start the app with
`MEXERICA_SKYBERGA_X11=1`. The general off switch still wins. Type a request in the bar
in Act or Background. The bar must be a window the window manager can focus. On send,
the guard asks the window manager to return focus to the previous window only if the
bar still has it and the window still has the same identity.

The native path can address an existing X11 control by its
window, process and accessibility token. It does not fall back to typing in whatever
window has focus. It uses the same Cua process that returned the token, not a new one.
`x11-driver.ts` translates AT-SPI roles, removes password data and requires a value
readback before confirming text. A dispatched but unconfirmed click is not retried.

`skyberga-x11.py` needs a local X11 display, XInput 2, Python 3 with pidfds and the X11
and Xi shared libraries. It watches for two Escape presses, an input takeover or a lost
heartbeat. Only a direct child running the bundled driver may be armed. The surface
reader uses the X11 window ID and physical root coordinates, including monitor offsets.
Electron on X11 converts points, not rectangles: convert each corner separately.
One virtual display was tested at 100% and 150%, not several with mixed scales.

No general key input, menu, drag, app launch, screen drawing, voice or Live are advertised
on Linux. A browser without a trusted page origin cannot be targeted. Native Wayland
does not let an ordinary client inspect other windows' geometry, track global input
or reliably direct an action to one of those windows. The presence of XWayland does
not change that: no compositor extension is installed and the helper refuses Wayland.

## Windows

The Windows panel is off by default. Launch with `MEXERICA_SKYBERGA_ENABLED=1` to opt in.
A session still starts only on request.

- `local-runtime/mexerica/skyberga-windows.cs` is the guard, the window in front and the executor in one
  program, with the messages of `skyberga-guard.swift` and `skyberga-executor.swift`. `prepare.mjs` builds it
  with the C# compiler that Windows carries, so it stays within C# 5.
- `windows-ax.ts` gives the controls the names the rules already read (`Edit` is `AXTextField`). A field that
  Windows marks as a password is `AXSecureTextField`, and the helper refuses it again by itself.
- Shortcuts travel in the words of the Mac: `cmd` is Ctrl and `opt` is Alt. The panel shows
  Ctrl+Shift+Space, not Mac symbols. Esc twice pauses from any app. In Background a field must
  be empty: setting its value would replace existing text.
- `windows-apps.ts` opens the apps of the Start menu. Settings, Windows Security and the password and
  permission prompts are protected, and the guard pauses when Windows shows its own secure screen.
- The driver and the helper use physical pixels. `windows-places.ts` converts rectangles and
  points at the Electron boundary. The bar follows the display work area and remembers one
  position per monitor. A single scale factor does not describe a mixed-DPI virtual desktop.
- An executor waits ready (`spareExecutor`), because Windows takes long to start a program.
- The Windows audio path for Live reuses the isolated microphone window, not the bar.
  It starts muted, takes 16 kHz mono PCM and plays 24 kHz replies. Start with
  `MEXERICA_SKYBERGA_WINDOWS_LIVE=1` to try Live in Settings and the bar. Only cloud
  credentials are offered. The session still needs a provider available on the server,
  a matching choice of media, permission and a click in the bar. The guard checks the
  focused control on another thread and treats a stalled check as protected input.
- For an authorized picture, `--capture` asks only the front window to paint itself. It checks
  the process, focus, visible frame and overlapping windows again before returning the crop.
  It never falls back to reading pixels from the desktop.
- `MEXERICA_SKYBERGA_POINT=1` enables a preview of the Point button, not the Mac shortcut.
  One click or drag selects part of the focused window. Esc cancels; the button waits up
  to 30 seconds. The person checks the crop before sending it. The guard reports physical
  pixels and the window identity; a different window or generation cannot take its place.
- Not in the Windows panel: drawing on the screen, reading text in pictures, local voice,
  personal keys, saved Voice connections, volume and choosing a protected app.

## Desktop host integration for contract 1.2

The active session reads Jev settings on start and publishes a new revision on source or consent changes.
A session opt-out remains in force until the session explicitly opts in or ends. Native typing requires a
freshly observed editable control. The HUD receives only a description of the edit.

The Mac app and backend default to enabled. Set `MEXERICA_SKYBERGA_ENABLED=false` or `0` to disable
the feature operationally. The per-account `enabled` switch starts off on a new profile and survives
app restarts once the person sets it; a profile saved before that choice was recorded starts off. A new session
still requires an explicit user action. It starts in Act when the account allows the modes
that act (on by default on a new profile) and in Show me otherwise. An action runs without
asking, except at the fixed lock in `confirm-policy.ts`: a password field, the Vault and a
payment (the closed list in `payment-surfaces.ts`). Main judges it on the raw local observation,
before redaction, with the bundle id from the native surface sample (`ax-resolver.ts`, and the
page URL from the supervised browser binding); only the class (`lock`) travels on, to the
controller and the card. There, the action waits for a single-use approval. No setting turns the
lock off, and the panel, Live and Quick all pass through it. A secure text field is never a target.
Live has no default provider, media or consent.
This release offers Jev through a dedicated per-account TypeSafe key, validated in a
separate connection test before storage. Cloud decisions are not offered.

- After explicit confirmation, the main process sends the image directly from memory to the conversation's
  standard attachment store. Only a ready transfer ID and size go to the active chat. The host checks the
  session generation and acknowledges both readiness and dispatch. The HUD sends any question separately
  after the attachment is accepted. No temporary image file is created by Skyberga.
- The person's own browser is admitted only with the address of its page. `skyberga-guard --surface
--pages` reads it from the browser through Accessibility and returns origins only; `browser-page.ts`
  refuses the app's own pages, banks, every non-web page and any window without an answer. A title is
  never proof.
- Fields inside a web page take real keys from the executor, because Safari and Chrome accept an
  Accessibility insertion without changing the field. A line break is Shift+Return.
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

## One pause (`work.ts`)

`core.work` is the only pause for quick commands, Live and work in several steps. Call
`checkpoint(grant, signal)` before each step and act with the grant it returns: pausing and
continuing change the generation, so the earlier grant is refused. With `lookAgain`, read the
screen again before acting. A step cut by a pause may have gone out (`uncertainExecution`); do
not send that step again. Work that outlives a pause uses `work.signal(sessionId)`, which
ends only with the session. Live follows the same pause through `live-session.ts`.

If the original call loses a `steps` or `steps-wait` reply, a Desktop advertising `stepResult: 1`
can receive one `steps-result` notice for that work. The server binds the signed-in owner's
message at dispatch and again on loss. The notice can only show the local record in the source
window. It cannot run a step, read the screen, or send the result to the Bot or transcript.
The server's no-store status check with `resultFor` confirms access to the request, not its
outcome. Each update needs this check and the same active grant, generation and work. Another
conversation in the same window hides the result and suspends server checks. Returning to the
original request or recovering from a short outage requires a fresh check before showing anything.
Stop, pause, replacement or revocation ends delivery. The renderer also expires stale updates.
Older peers keep the original work-ID response and no notice. The turn policy after a screen read
still applies, including to lookups by ID. Never restart work to find out what happened.

A delayed stop for a previous turn cannot cancel a newer request.
The same request cannot repeat an attempted send, permanent deletion or save by submitting a new
list. The check also applies to an item later in that list, before its text can be entered twice.
Typing in a different window does not change which draft or saved file the check concerns. A save
in the same window is remembered even if the next list only sends the key. A cancelled action stays
cancelled for the request. Only a new request can ask for it again.

`open_url` waits for the browser to report the requested web origin; a new foreground window
alone is not enough. A form needs one known ordinary origin. A refusal before a field was written
can be retried after Safari refreshes its system menu, not when page text, origin or window changes.
If that refresh arrives while waiting for the first field after a refusal without a write, the
form and its surroundings must still match and two new readings of the whole window must agree.
This does not apply after a pause, on a send, or if the site changes a field or its submit button.
A long page shown to the Bot was never read to its end, so no such form of it is kept. Until the
first text typed on it, only the name of a button of Safari itself, outside the page, may differ;
the window is then read whole, with its three readings made once more if such a name changes
meanwhile. A button that appears or goes still stops it.
If the Bot names a field that isn't on the unchanged form it just saw, a fresh complete reading can
return `not_found` without a loading wait. It never substitutes a different field.
Each dispatch still matches the whole fresh reading. A missing view after a completed step is read
again, without running the step again.

Continue in Act mode may bring a messaging app back to the front for a pending send. It must still
be running, with the same process, window, content and named conversation. It switches through
the existing app action, not another executor. Before counting again or sending an earlier draft,
the executor compares the original window title, field and exact text against local fingerprints.
This read-only check returns only a match, never text. It cannot send. The countdown still takes
three full seconds, and the executor repeats the check at the click or Return. Return also requires
focus in that field. These draft checks apply to native apps, not web pages. A missing or changed
draft stops the send. None of the fingerprints go to the Bot.

`sentItem` is a local observation, not a delivery receipt. The same window and named conversation
must show one more copy of the exact text outside the editor, marked as sent. The app may label the
item explicitly or mark the text, its group or its own status icon as sent or delivered (English
or Portuguese). On a native send the window reader can also compare the expected text against
display-only labels in a complete reading. It requires a single text inside its own outgoing group,
by depth and bounds, outside editable controls. It does not use the value field, add targets or put
those labels in the Bot's screen. This evidence can confirm Return even when no control changed.
An old item gaining a status, an incoming echo, a cleared field or a status elsewhere is not enough.
Without that evidence do not claim success or retry the send.

An executor outside the session, such as a batch in Chrome, registers with
`core.work.onHalt({ stop, go, end })`. Only Continue, or `work.comeBack()`, calls `go`; pointing during a pause keeps it
stopped. Stop, 30 minutes unused and closing the app call `end`, paused or not: end the work of this
session and never take it up again. What already went out is not undone, so never say it was.
`BarUpdate.halt` carries `work.halt()` to the page, which says "Paused" only for `stopped`.
`stop` gets a `report(stopped)` for what changes later in the same pause: Chrome's hold is renewed
every 20 s, and a renewal that finds work there, or 3 lost in a row, takes "Paused" back.

Say what is happening with `work.step(text, { hold })` and what the person has to do with
`work.needs(text)`; `null` clears either. Both arrive translated, with no password and nothing the
person typed. `hold` marks an action that goes on until told to stop. `work.pause(by)` says where the
pause came from: `voice`, `button` or `keyboard`. The session's end clears all of it.

`BarUpdate.job` comes from the record of the work in several steps (`jobOf`), never from the Bot. It
has only kinds and outcomes: no destination, app or text. The next action clears a job that ended.

## The bar (`bar-place.ts`, `bar-host.ts`)

The panel is a bar at the top centre of the screen Skyberga works on, or where the person dragged
it on that screen. The page only reports the gesture; main moves the window and keeps the places in
`skyberga-bar.json`. A place on a monitor that is gone is not used. The camera housing is worked out
from the shape of the built-in screen, with no native call. While the bar is visible it shows what
Live sends, so the menu bar item stays away.

For a send or permanent deletion, `hold.ts` owns the time. `BarUpdate.ending` is separate from
continuous scrolling (`hold`). The same notice id cancels the pending action from the moment it is
shown; each display check is single use. The HUD must see the controls through a full frame with
Cancel in the same place and the window the same size. The input guard must find that window on top
at Cancel. The three seconds start at the first such reply. A gap in
replies, a missing reply to a new check after the deadline, or a hidden or reloading bar cancels the
action as `notice_unavailable`. Both the Bot and Live distinguish that from the person cancelling.
Neither retries the step. Pause interrupts the wait. Continue
rechecks the window and starts a new wait. The fixed approval lock still applies independently.

## Resume readiness (IPC v2)

Call `disconnect()` on transport loss and `reconnect()` after the authenticated transport
returns. Keep `connected()` current. A reconnect cannot authorize a terminated grant.
Then call `work.comeBack()`: a session that only the lost connection paused goes on as with Continue,
in a new generation. Any other pause, before or during the loss, still waits for the person. Server
requests that arrive meanwhile wait in `desktopRequest` and fail if it takes too long, so the
server asks again; they are never refused for it.
Only main publishes `paused_human.canResume`. Health changes and local cleanup completion
refresh it immediately. While paused, main also checks shared cleanup and retries guard
recovery once a second. Recovery never sends a command or starts another generation.

## Wave C ports

- Pass the action runner's `resolve`, `observe` and `prepareDispatch` to the runtime, with the overlay host's `show` as its display port and `preclick` as the runner's highlight port. Both ports require a completed native render for the currently observed intent. Route AX through `createDriverWindowObserver` and the direct driver's structured window state. Main checks the frontmost window and guard before each read. Supply a stable, private surface identity bound to the frontmost window lifetime. A capable prepare adapter translates the already typed call to one write and checks a specific postcondition. Unknown effects remain uncertain. For text entry and URL paths, the adapter must supply a safe description of the material effect before approval can be issued.
- Start the direct browser executor with `CUA_DRIVER_BROWSER_PROFILE_ROOT` set to the unique path passed to the supervisor. The same executor owns `browser_prepare` and the later browser calls. Pass `interruptBrowser` to the runtime. After the executor is reaped, the supervisor cleans only the child processes and profiles bearing that private path. Provide the exact native window/tab binding and current profile consent. Existing user profiles are outside this isolated launch path.
- Register `SKYBERGA_CROP_PROTOCOL` before Electron ready and handle it only in the HUD's session. Allow that scheme as an image source in the HUD's CSP. Expose `createSkybergaPreloadApi` from the main frame. Use `skybergaProviderKeychain(keychainFor)` and the bundled overlay binary's native key prompt. Saving and testing are separate operations.
- Spawn the arm64 overlay helper from its packaged absolute path and subscribe it to validated snapshots with their private geometry deadlines. Add its reported window IDs to the capture exclusion list. The helper watches the focused window to remove ink when it moves or loses focus. For a literal note only, it may sample the colors of that same admitted window locally to improve contrast. It discards the sample on cancellation, time-out or protected input; it does not store or send the image.

## Point & Ask 1.1 ports

- `registerSkybergaIpc` registers both Point & Ask channels. `createSkybergaPreloadApi` exposes the additive `point` bridge. Drive HUD transparency with `setClickThrough`; focus for composer and approval uses regular input.
- A crop in sight belongs to the window it was taken from. For the browsers listed in the guard, the same tab with a new title still counts, because the guard numbers the tab; `crop-tab.ts` compares it for the preview and for sending, and nothing else does. Taking the picture, clicks, keys, pasting and pins compare the whole window. The process that numbers tabs stays only while a crop waits.
- Pass configured mandatory and user-protected bundle IDs to the runtime alongside the built-in policy. Set `pointPinCapture.locate` to `createDriverPointPinLocator` and supply the privacy-filtered window crop adapter as `pointPinCapture.crop`. The adapter reads the admitted window only and rechecks the supplied authorization at the pixel boundary. Feed live drag geometry from the trusted gesture adapter to `controller.setPointDragRegion`. `pointing.ts` draws each move over the window last seen and looks again beside it, never per move; the looks around the crop go through the surface probe, so none of them holds the main process. Final region bounds go through `point.pins`. Keep the existing single-crop path for confirmation and sending.
- Subscribe `overlay.render` directly to the controller to pass private geometry deadlines. Native pin badges and drag outlines expire with their geometry; pinned crop capabilities have their own 60-second lifetime.
- Bind the conversation response and its original private destination with `controller.setPointReply` in the matching generation. Supply `pointReplyActions.preparePaste` with a dedicated executor that returns a synchronous window-bound write after preparation. Keep preparation free of clipboard and input effects. The main reauthorizes immediately before invoking that write. Route `pointReplyActions.openConversation` to the app window with the supplied conversation and reply context.

## Skyberga Quick preferences and Practice harness (Phase 0)

- `preferences.ts` persists optional `quick` feature flags. The Quick switch defaults to on, but this phase does not enable any child capability or open a microphone. Older profiles without `quick` use these defaults.
- Both `preferences.ts` and `effectiveQuickSettings` enforce the switch hierarchy: when the master Skyberga switch (`enabled`) is off, no Quick flag can be enabled or take effect; when `quick.enabled` is off, child Quick flags cannot be enabled or take effect.
- `apps/desktop/local-runtime/skyberga-fixture.swift` adds the `Skyberga Practice` window (`--practice`, `--locale en|pt-BR`, and `practice:*` stdin commands) for local latency and verification tests alongside the existing fixture window, exercised by `skyberga-smoke.mjs` and `apps/desktop/scripts/mexerica/skyberga-bench.mjs`.

## Screen annotations (`ink`, contract 1.5 — Phase 1)

- `packages/skyberga/src/v1.5.ts` and `ink.ts` add contract version `1.5` additively without altering `1.1–1.4`, defining `INK_LIMITS`, `validateInkRequest`, `parseInkLines`, `checkInkBudget`, `LIVE_TOOLS_V15` (`draw`), and `supportsContractVersion`.
- Bot drawings use `skyberga_ink` on a user-started Show me or Act session, never in Background. A `frame: true` request grants only short-lived window coordinates, not a screenshot or accessibility content. The drawing must send the exact returned frame, window and dimensions in the same turn.
- The Bot path is available by default. It uses coordinates only: named targets and persistent `keep` annotations are not offered here. Main rechecks window ownership and bounds, and the native overlay clips to the same foreground window. Clearing, changing the window or stopping revokes the coordinates. Live advertises `draw` to the voice model, with points from 0 to 1000 over the window picture it last saw.
- `skyberga-overlay.swift` renders ink ops on a dedicated `inkLayer` keeping `ignoresMouseEvents = true`, `sharingType = .none`, `reduce motion` support, and TTL/`keep` limits.

## Instant local commands (Phase 2)

- `instant.ts` and `instant-tables.ts` implement the closed whole-sentence pt-BR/en grammar (scroll, tabs, zoom, find, back/forward/reload/undo, open app, validated http/https URL, click label, clear, pause/stop/cancel) while rejecting questions, conditionals, negations, HTML, and multi-verb phrases.
- `where.ts` and `point-text.ts` answer "onde está X?", "mostra X", "circula X" and their English forms: `skyberga-ocr` reads the admitted window on this Mac (a quick reading, then a finer one when nothing matched), and the bot ink draws a box or a circle and an arrow for 6 s. Up to 4 matches are pointed at. It needs instant commands and drawings on, works in Show me and Act, never clicks, and what it cannot find goes to the conversation.
- `volume.ts` changes the Mac's sound through a fixed `osascript` script, in Act mode and with no window needed. `again.ts` repeats the last scroll, tab, zoom, history or volume command of the same session. After any other quick command, or one that failed, broke, is still going or was followed by a pause, "again" is refused in the panel and never reaches the Bot, which would repeat its own last task. `voice/fillers.ts` drops a hesitation or a polite "pode…"/"can you…" only when what is left is a command; a label click is never unwrapped that way.
- `label-match.ts` validates helper payloads (<= 200 labels, NFKC normalization, bounded rects) and performs collision-aware exact matching with a single-observation cache invalidated on every interaction.
- The Desktop host enables clear drawings through the Phase 1 controller, pause, stop, cancel opening validated web addresses and opening installed apps in Act mode. Opening an app or a site needs no window in front (`runtime.checkOpen`, the same check Live uses), so it works from an empty desk and over Mexerica itself; another protected window in front still refuses it. The web address path rechecks the original grant, window and preferences immediately before opening.
- `quick-app.ts` (macOS only) finds an app in the Applications folders by its `.app` name or the name macOS shows in the person's language (`NSFileManager` through a fixed `osascript` script, cached while the folders stay the same), then by the reviewed nicknames of `open-names.ts`. Case, accents, spaces and hyphens do not matter. If no app has the name, a site of the same file opens at its fixed address. No match, or two different apps, returns `handled: false` and the whole request follows to the model, typed or spoken. It reads its bundle id with `plutil` and launches it with `open -b`, both through `execFile` without a shell. Password managers, banks, system settings, the person's protected apps and Mexerica itself are refused, as are a protected front window, secure input and human input.
- Tabs, zoom, back/forward/reload/undo, find and scroll run in Act mode through `quick-input.ts`. Main sends one closed shortcut (`QUICK_SHORTCUTS`, mirrored by `Shortcut.allowed` in `skyberga-executor.swift`; no quit, close, delete or confirm keys) or a 1–10 line window scroll to the admitted front window. `runtime.quickInput` arms the watchdog for the executor's event tag, as the protected paste does, and disarms it after the reply. An uncertain outcome interrupts the executor instead. The executor checks the process, the frontmost app, its focused window and Secure Input again before posting. Apart from undo, Quick never types or pastes: find with a query only presses ⌘F and tells the person that the term was not written, because the find field may not have focus yet. Show me refuses these commands even when light navigation is enabled.
- `undo-text.ts` and `undo-last.ts` (macOS, Act only) makes "undo" put back the text Skyberga last replaced in a field. It wraps `driver.prepare` and `prepareQuickInput` in `desktop-session.ts` and reads the field beside each write through `field-reader.ts` and the executor’s `--field`, one of which waits open while a session is on. The executor refuses anything but an ordinary text field, and sends its text only after main accepts the field's names (`confirmReason`). A reading that fails leaves the write as it was, with nothing to undo. Texts stay in this process for 10 minutes at most, are dropped when the session stops, and never reach a log, the server or the AI. The field must still have exactly what was written, in the same window and tab. The way back (`put_back`) carries what was selected (`chosen`), and the executor writes only if that stretch is still selected, in the same text, where the cursor is. A button, a menu or Return forgets that window, since the text may have been sent. With nothing done by Skyberga lately, "undo" is still the app's ⌘Z.
- `notes/` (macOS) keeps what the person wrote for each app: `host.ts` answers Settings alone, in the same locked file format as `saved/store.ts` and with its secret check, and no tool, page or file reaches it. `told.ts` gives a note to the AI once per request, or once per Live connection, before the first step in that app: a list of steps stops there with `read_note` and `personNote` in the report, and Live gets the same from its tool. Opening the app comes first, a saved request needs no note, and nothing that asks, refuses or stops reads one. The server adds the rule that it is only a preference (`step-report.ts`).
- Live also has steps with no located control, run in main by `live-actions.ts` without asking: `keys`, `window_scroll`, `open_app`, `switch_app` and `open_url`. Keys use the broad Live list (`live-keys.ts`, mirrored by `LiveKeys` in `skyberga-executor.swift` and sent as `live_keys`): letters, digits and named keys such as Enter, Tab, Delete, the arrows, Esc and F1–F12, with ⌘/⌥/⌃/⇧, including ⌘A, ⌘C, ⌘V, ⌘W and ⌘Q. Lock screen, log out and force quit (⌃⌘Q, ⇧⌘Q, ⌥⇧⌘Q, ⌥⌘Esc) stay out. Keys and window scrolling go through `runtime.quickInput`, in Act only, to the admitted front window. Mexerica itself, protected apps and secure input are refused. Apps open by name or bundle id through `quick-app.ts`. A bundle id is looked up with macOS first, and the app it finds is held to the same names. When the name fits two apps, the bundle id cannot be read, or neither macOS nor the app says its name on the screen (apps from Apple excepted), nothing opens: Live answers `app_unsure` and Quick leaves the request to the conversation. Also, web addresses go through `validateInstantUrl` (http and https only). A payment app, site or window, or a Vault place, is refused with `locked` and left to the person. Keys also follow the rules for typed text (`SafetyGate.key`): in a terminal app only the closed Quick shortcuts pass, and elsewhere each key joins the line `TypedLineTracker` keeps for that window. In a window that may hold a shell, Return is left to the person after a paste, a history entry or another edit the tracker cannot read.
- Label clicks go to the model unchanged, without requesting OCR or pixels locally. The exact-label click has isolated tests but is not connected to the production HUD; the OCR helper is used only to point at words.
- Instant commands are on by default once the owner turns Skyberga on, and Quick settings can turn them off. When `quick.enabled` or `quick.instant` is off, HUD text passes through untouched. Quick telemetry never logs user text, queries or addresses.

## Live veto and local voice groundwork (Phase 3)

For voice-enabled Live, Electron checks microphone authorization and waits for
the native host to confirm a valid local PCM sample before opening the provider
connection. The macOS host negotiates a common mono client format for both
sides of voice processing; its capture sink has no loopback path to playback.
The probe is discarded while muted. Permission, unavailable input, and other
local audio errors have separate pauses and never masquerade as provider
disconnects. The controller closes the previous stream and rechecks its
current grant and consent before a retry. Screen-only Live does not open audio.

- The Quick setting `voiceLocalOnly` is displayed as **Block Live mode**. Enabling it stops Skyberga Live and prevents new Live sessions; turning it off does not restart a session. It does not change other dictation features.
- `BarUpdate.voice` is the one state every screen shows (`voiceStateOf` in `packages/skyberga/src/voice-state.ts`, facts gathered in `voice/now.ts`). `mic` tells whether the microphone is really open, and a microphone sign follows only that. `listening` and `sleeping` never come with it closed. After an answer the state is `listening` with `until`, for 8 s (`FOLLOW_MS`): what is said then needs no name, and silence, “pare” or “obrigado” end it. The volume (`level`) is told only while it is the person's turn.
- `core.speech` (`voice/speech.ts`, helper `skyberga-voice`) is the one voice of the session. It says an answer sentence by sentence and tells `start`, `end` or `cancelled` for each part, so a drawing can follow it; a new `say` cuts the one before, and `more` goes on with it with no gap. `warm` opens the voice while the person still talks. `say` returns null when the person turned it off or the system has no voice for it. Only what was asked out loud is answered out loud (`aloud` in `panel-chat.ts`), each sentence as soon as it is written (`voice/answer-aloud.ts`), and it is quiet when a step begins. `voice/own-voice.ts` throws away what the microphone writes while it talks, except a stop word it is not saying, and then tells the recognizer to forget it. With the microphone already open for the name (`hears`), `skyberga-voice` also listens while it talks: it knows the exact sound it plays, learns how the room gives it back, takes it out, and when something else is left for 0.14 s it stops and tells `over`, and the 8 s without the name do not begin, since it may have been a video. When that microphone closes in the middle of an answer, because the person turned the name off or Live began, `turned` closes this one too and the voice goes on. It keeps the room from one reply to the next and only finds again when the sound comes back. What was said over it, already without its voice, goes to the recognizer (`takeOver`), so a request that began over it is whole. That sound stays in memory for two seconds at most, and the microphone closes in a password field, as in the recognizer.
- The on-device ASR helper, voice controller, buffering, wake-word and correction logic have isolated tests. `panel-voice.ts` connects them to the panel's microphone. With the wake word on, the helper teaches the Brazilian Portuguese recognizer how "Skyberga" and "Berga" are said (`SFCustomLanguageModelData`, prepared on the Mac; only the name and a few request words are stored, never audio or what was said). Without it the name is written as everyday words, which must not be accepted as the name. "Ei Berga", "Hey Berga" and "Berga" count too. Close spellings count only after the greeting, so "Berga" alone is missed more often. What is said while one request closes waits in memory for the next one. After 2 s with no words and no sound the recognizer rests, and the next sound opens it again with the 0.6 s before it; when there was a sound and still no word, it is first asked to finish, because a short word alone, such as a “no”, may take longer than that to be written; the quiet is learned from the room, and in a loud one (above -45 dBFS) it never rests, because a voice may not stand out. A request closes 1.5 s after the last sound, or 1.5 s after the last new word when the room is never quiet or the voice does not stand out from it by 15 dB; 0.35 s and 0.6 s when what was heard is already a whole command (`isClosedCommand`; never a name or an address, which may still be going on), or 15 s after its first one (a sound that begins after the last word is never cut in the middle), so someone who keeps talking does not send it all: a request closed by the limit arrives marked as `cut` and only fills the box, with a notice. With the button, letting go sends what was said. It only fills the box, with a notice, when the recognizer ended before the person let go, never finished its last words, or wrote more than the longest text. The recognizer sometimes never writes a short word such as “não”, so `skyberga-asr` tells in `alone` where a short sound was followed by a pause, when the macOS sound classifier takes it for a voice (a cough or a knock is not one). A request that began like that only fills the box (`voice/doubt.ts`), unless its first word is a “no” or it stops something. After the name alone, a request has 6 s to begin, not to end; if none begins, the panel says so. While a step is in course, a pause word alone needs no name (`hearsStop`): only with the microphone already open for the name, in Portuguese or English, and never while Live has it.

## Verification groundwork (Phase 4)

- The verifier, bounded plan rules and HUD notice have isolated tests for confirmed, missing and conflicting evidence. A notice claims completion only when it receives a confirmed result.
- This phase does not connect an evidence collector, verifier, journal, Jev adapter or retry executor to production. The settings do not offer verification or retry.
