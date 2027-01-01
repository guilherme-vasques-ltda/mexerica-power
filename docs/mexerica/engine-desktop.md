# Mexerica Engine on Desktop

## Activation is separate from installation

The embedded engine is on by default in Desktop builds. It still requires a signed-in
session and a compatible server advertisement before it can register or run a profile.
The backend and deployment recipe keep their opt-in default: set
`MEXERICA_ENGINE_ENABLED=true` in the backend environment to offer it on that installation.
Setting an environment variable on an installed Desktop does not change the build.

| Desktop build          | Server advertisement                | New Bot on this computer                                                                                               |
| ---------------------- | ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Without Engine support | Any                                 | Keeps the selected existing runtime.                                                                                   |
| Enabled (default)      | Missing, unsupported or unavailable | Connect your AI explains that the server is not offering the engine. Programs configured separately remain selectable. |
| Enabled (default)      | Supported                           | Prefers a ready embedded profile on this computer for new Bots, unless a different runtime was explicitly selected.    |

Connect your AI creates only embedded profiles and never installs or starts
OpenCode as a fallback. Manually installed runtimes, including OpenCode,
remain separate choices. Existing Bots and storage are not migrated by default.
Disabling the server refuses existing embedded sessions rather than moving them
silently to another provider. New mobile catalog support and the
CLI `mexerica-engine` build feature also stay off by default.

The chat model guard filters published incompatibilities for the connection's
own provider and channel, using the same rule before executing a turn. The
connection's model preferences and existing conversation settings remain
unchanged. To turn the guard off without editing preferences, set
`MEXERICA_ENGINE_CHAT_MODEL_GUARD=0` in the Desktop or embedded Linux host
process environment and restart that host; unset it to restore the guard.

Desktop can select the native Grok Responses and Gemini GenerateContent
adapters for a locally created direct card in an attached conversation. The
main process asks before sending one synthetic prompt that may be charged. It
checks the returned text and exact sample call without executing it. The proof
expires after 30 minutes and is bound to the current account, device, team,
conversation epoch, model, credential and adapter revision. Discovery and the
compatible tool test are not substitutes. Private Gemini requests also require
the current project declaration.

In normal use, the original conversation tool authorization still applies and
each native dispatch has a separate decision. The Desktop retains bounded,
validated text history in memory for consecutive turns under the same scope;
it does not carry old tool calls or outputs to a new turn. No provider POST or
tool call is retried or sent through the compatible worker after a native turn
starts. The proof and local transcript are not persisted across app restarts.

Each direct provider can have several numbered connections. Existing direct
profiles appear as connection 1 without changing their stored credentials or
runtime IDs. Renaming changes only the profile label. Rotating a key keeps the
same profile and selected model; adding and deleting address separate profiles.
Mexerica AI remains a single managed connection. New Bots can select a specific
profile. A server advertising `mexericaEngineProfileSwitch: 1` also lets the
owner explicitly switch an idle Bot between direct profiles on that computer
without moving its conversation history. Older Desktop versions ignore the
extra capability; newer builds show no profile switch on older servers.

Older API connections backed by OpenCode are not offered as OpenCode choices
for a new Bot. In Connect your AI, the owner can approve reusing a saved key
with the embedded Engine on the current server. That creates a real Engine
profile and keeps a reference to the original credential rather than copying it.
Existing Bots are not moved automatically, and removing the Engine connection
does not remove the original credential from an older Bot. An OpenCode program
installed separately continues to be a separate runtime.

Servers advertising `mexericaEngineModelList: 1` let this computer publish the
models enabled for each connection. The preferences themselves are kept in
that profile's local directory, not in the credential store. A refresh marks
new models visible unless the owner disabled that behavior. An unchecked model
is no longer a choice in the model picker; an existing Bot keeps its configured
model as long as the provider still offers it. A new Bot selects a visible
model; creation stops if the entire list is unchecked. Older servers retain the
single-model behavior and do not expose these preferences.

Connect your AI separates API keys, the managed Mexerica connection and
subscription accounts. The pinned Pi AI package has a larger provider
catalogue than the embedded worker: the worker executes official OpenAI Responses,
compatible OpenAI Chat Completions and Anthropic Messages, not every transport
or OAuth flow in the package. Cards without a compatible, verifiable route are listed separately,
not offered as ready connections. Verboo Code API and Experiential Labs
discover callable models with the person's own key; no fixed model list is
assumed. The grouping and search do not change credential storage, multiple
connections, or each connection's model preferences.

Impossibl connects through its OpenAI Chat Completions route with the person's own
key. Its public model list is filtered to chat models; when the list cannot be read,
the card offers a short fixed list instead. Because that list answers without a key,
the key is proved on the account route. The card is on by default. Set
`MEXERICA_ENGINE_IMPOSSIBL=false` in the backend environment to take it out: the
server then advertises `mexericaEngineCardsOff`, Desktop hides the card for new
connections, refuses to add one and marks saved Impossibl connections as not ready.
A saved connection stays listed so its owner can remove it. Older Desktop versions
ignore the capability; they also do not offer Impossibl.

Concentrate AI connects the same way, on `https://api.concentrate.ai/v1`. Its list asks
only for chat models and can reach about 1.5 MB, so this card reads up to 4 MB. Its
public routes answer any key, so the key is proved on a response lookup that names
nothing: the key is accepted when that lookup answers 404 and the same lookup without
a key is refused. `MEXERICA_ENGINE_CONCENTRATE=false` takes the card out in the same way.

Run `bash scripts/mexerica/receita-flags.sh` at the repository root to check the
recipe. The compatibility tests use local fixtures and do not require a deployment.

## Selected PDF and audio

The host can prepare selected attachments and inject them into the first request
of an official OpenAI key turn when the server supports the feature.
Keep `openai-chat` on disk and use
`openai-responses` internally. The initial model allowlist contains only
`gpt-6.3-astra`; do not activate this path for compatible addresses, managed
connections or ChatGPT login.

- Desktop asks the server for `mexericaResponsesAttachments: 1` and verifies
  the active connection and model locally. Its capability IPC returns
  `{version: 1, limits: {count, bytes, audioMs}}`; null or a missing advertisement
  preserves the old behavior. A native file selection in the current window
  and account is required to inspect a local file. After the person confirms
  sending it to the provider, preparation takes `{instanceId, teamId,
conversationId, turnId, model, selections}` with `{id, version, range}` for
  each selection and returns a one-use receipt with a five-minute expiry.
  Sending may incur usage charges.
- The first immediate chat request carries only `{version: 1, receipt, turnId}`
  in the `x-mexerica-responses-attachments` header. There is no queued or fresh
  replay for an attachment turn. The server forwards this header value once as
  ACP prompt `_meta["mexerica/responsesAttachments"]` for the selected runtime
  and does not persist it. The local receipt is bound to the account, team,
  conversation, connection revision, model, turn and inspected file version.
- The local resolver reads bounded bytes from a regular file with unchanged
  identity at inspection and read time, and rechecks access before dispatch.
  It sends complete PDFs only, and slices canonical WAV samples locally for
  the confirmed time window. It rejects PDF subsets and unsupported recording
  formats; it never substitutes the whole source for an unsupported range.
- Limits are four attachments, 25 MB total before encoding and 20 minutes
  per WAV clip. WAV must be mono 16-bit PCM (8–48 kHz); the host checks the
  actual clip duration. Provide original PDF page coordinates (inclusive,
  one-based) or recording millisecond coordinates (end exclusive).
- The existing Responses bridge injects media and attaches instructions only to
  the current authorized `store:false` request, after checking its original prompt
  and rechecking source access. The bytes never enter the worker or its local
  history, snapshots or logs. Token counts and tool continuations use text.
  The bridge removes compaction requests on attachment turns, ignores new
  checkpoints they return and never replays raw media on retries. No remote conversation or
  `previous_response_id` is used. Inline `input_file` and `input_audio` avoid
  remote Files API resources and temporary disk copies. Deletion stops reuse;
  it cannot undo a sent request or remove a separate chat answer. `store: false`
  is not a guarantee of zero provider retention. The media request selects
  explicit-only caching without adding a breakpoint.
- For completed turns, extract the model's final text citations (e.g.,
  `“excerpt” [1, p. 2]` for PDF or `“excerpt” [1, 100-400 ms]` for audio). The
  attachment ordinal starts at 1; page/time values are relative to the uploaded excerpt.
  Only in-bounds references are rebased to the original and returned as
  `evidence` with the actual `submitted` range. The list is empty when the model
  does not supply usable citations in its final text.
  The ACP result carries `{version: 1, coverage}` in the same `_meta` namespace,
  not in snapshots. The server validates the shape and relays it as a
  `data-responses-attachment-coverage` stream frame. Render any excerpts as
  unverified citations in plain text.
  `partial` means part of the source was not sent;
  `unknown` means the service did not verify reading the entire source, even
  when it was sent whole. Do not show missing evidence as a successful read.

### The same files in Pi

`apps/runtime/image/mexerica/pi-files.mjs` is a Pi extension, the same on Desktop, server and cloud.
The file is the copy the attachment job placed for the turn, so unlike the path above it passed
through the conversation's file storage. Pi knows only text and images: the extension asks through
the approval card (`send_attachments`, which Full Access never answers), then adds the file to the
request in `before_provider_request`. Pi's session keeps only the path. The file goes with every
request of the turn, as the model asks again after each tool, and with none of the next one.

|                             | Embedded                                                | Pi                                                                                        |
| --------------------------- | ------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| OpenAI key, `gpt-6.3-astra` | PDF, WAV clip, video frames                             | PDF, whole WAV, video frames                                                              |
| Anthropic key               | PDF after a paid test with a sample                     | PDF; a refusal turns the next message to its text                                         |
| Google key                  | PDF, short video, with the declared billing and country | the same, with the same declaration (Desktop only); without it, PDF text and video frames |
| Any other model             | nothing sent                                            | PDF text; video frames if it reads images; a notice                                       |
| Citations                   | checked and shown apart                                 | in the answer's text                                                                      |
| Video frames                | decoded by the app                                      | decoded by the app; elsewhere, `ffmpeg` on the computer                                   |

The declaration for a Google connection in Pi is the embedded one (`google-access.ts`), kept beside
the connection in Pi's `models.json`, one per team and bound to the key; `google-files.mjs` applies
the rule before every request, so taking it back counts at once. Limits are the embedded ones. A MOV
or a video over 14 MB goes to Google as frames.

On Desktop, Pi sends the video to the app over loopback, with a key that only its process holds
(`electron/main/mexerica/pi-video.ts`), and the same Chromium decoder answers with the length and the
frames. `ffmpeg` is used only when that decoder cannot read the codec. The cloud image installs
`ffmpeg` on first use (`image/tools/manifest.json`); a server running the CLI uses its own,
or the copy `image/mexerica/ffmpeg.mjs` downloads once the person agrees.

To prove it with the real server: `scripts/e2e/run-pi-files.ts`.

Official references: [PDF input](https://developers.openai.com/api/docs/guides/file-inputs),
[audio understanding](https://developers.openai.com/api/docs/guides/audio-understanding),
and [data retention](https://developers.openai.com/api/docs/guides/your-data).

**Selected video:** With the opt-in server and local protected storage, Desktop accepts one selected MP4, MOV or WebM up to 16 MB and 60 seconds. Decoding uses Chromium locally. With an eligible, verified Google connection, the first provider request can carry the original MP4 or WebM inline (14 MB original and 20 MB serialized request caps). Other authorized visual paths use up to 12 time-stamped stills without audio. Otherwise only text goes to the selected model. The single-use attachment approval applies to the exact turn; the original never enters the server transcript. The Desktop resolves its local encrypted copy by message ID, in the signed-in account, team and conversation. Exporting a copy needs local confirmation; attaching it again needs a new send approval. The integration does not use a hosted video tool or live camera capture.

In an owned one-to-one Bot chat, Desktop retains the protected copy before posting the text. If the post fails, Desktop removes only the copy created by that attempt. The selected file and unsent draft remain available, and retrying requires new approval. This rollback does not change the direct provider routes.

## Package

Desktop runs a verified JavaScript module with the Electron executable shipped in the app.
The engine files live in `resources/mexerica-engine` (`Contents/Resources/mexerica-engine`
on macOS). The module and third-party notices have separate SHA-256 values in
`apps/desktop/electron/main/mexerica/engine/inventory.ts`. All targets use the same bytes.
The app verifies the module before use. A missing or changed module makes the engine unavailable.
The module ships with its third-party notices, including the Pi license, and
updates with the application. It does not require an installed `pi` command.

## System requirements

- The packaging targets are macOS, Linux and Windows on x64 and ARM64.
  For x64 the supported CPU floor is AVX2. There is no separate native engine binary.
- The minimum supported Linux runtime is glibc 2.36. Linux distributions based on musl
  are unsupported. If Electron can start, Connect your AI explains this limitation.
  A system without the dynamic loader required by Electron can fail before the UI opens.
- The desktop session needs a working system credential store. On Linux, provide a Secret
  Service implementation for the account running the app.
- A server supporting the first Mac pilot can still serve Mac clients. For Windows and
  Linux, the server must advertise the corresponding platform in `mexericaEnginePlatforms`
  alongside `mexericaEngine: 1`. Existing external connections keep their own profiles.

## Package verification

From `apps/desktop`, use Node 22.18 or newer with TypeScript stripping enabled, the locked
Desktop dependencies and the Rust toolchain required by the local runtime. Prepare each
target with `node local-runtime/prepare.mjs --targets <target> --desktop-engine --require`.
Use `linux-x64`, `linux-arm64`, `win32-x64`, `win32-arm64`, `darwin-x64` or `darwin-arm64`
on a matching builder. The first preparation needs network access to fetch the pinned
sources and notices. The packaging hooks verify the cache and the actual copied resources.
For an invalid cache, remove only `build/local-runtime/.cache/mexerica-engine` and
`build/local-runtime/.cache/mexerica-engine.stamp`, then repeat preparation.

For example, build the Linux x64 package locally with `pnpm exec vite build` and
`pnpm exec electron-builder --linux AppImage deb --x64 --publish never`.
Repeat with `--arm64` on an ARM64 builder. Check both formats as an ordinary user.
After installing or extracting each artifact, use an empty disposable home and run
the local provider fixtures with the packaged executable. For example, on Linux:

```sh
ELECTRON_RUN_AS_NODE=1 "$APP/mexerica" local-runtime/mexerica/engine/session.test.mjs "$APP" x64
```

Set `APP` to the absolute application directory containing the executable and `resources`.
On Windows use `Mexerica.exe`. For macOS pass the app bundle directory and run
`Contents/MacOS/Mexerica`. Pass the actual target architecture as the last argument.
The test checks the process path, CPU, module and notices, and exercises streaming,
tools, cancellation and resumption with local providers. Repeat the installation and
upgrade checks on each native operating system, including an active session and a path
with spaces and accented characters. Keep system protections enabled.

The local OpenAI Responses fixture delays a background summary, edits the transcript
at the engine boundary, and returns a temporary service failure. It checks that
resuming uses the same conversation and the corrected instructions, with the previous
tool result intact and a repeated call ID blocked.

## Windows installer checks

Use a fresh build directory per version to avoid replacing read-only cache files.
For a test-only NSIS package on a Windows x64 builder, use PowerShell in `apps/desktop`.
Use `win32-arm64` and `nsis:arm64` on an ARM64 builder.

```powershell
node local-runtime/prepare.mjs --targets win32-x64 --desktop-engine --require
pnpm exec vite build
$env:CSC_IDENTITY_AUTO_DISCOVERY = 'false'
pnpm exec electron-builder --win nsis:x64 --publish never
Get-FileHash -Algorithm SHA256 release/*.exe
```

Install on a disposable standard account with system protections enabled. Check a path
with spaces and accents. From the same checkout, set `$app` to the installed directory.
Run the following checks with an empty test profile. The executable must come from the
installation under test. Exit Node mode before opening the normal app.

```powershell
$env:ELECTRON_RUN_AS_NODE = '1'
try {
  & (Join-Path $app 'Mexerica.exe') local-runtime/mexerica/engine/session.test.mjs $app x64 | Out-Host
  if ($LASTEXITCODE -ne 0) { throw 'Installed engine check failed' }
} finally {
  Remove-Item Env:ELECTRON_RUN_AS_NODE
}
```

Use `arm64` as the final argument on ARM64. Test a long model list, restart, sign out
and remove the test connection. During an active reply, apply the next test installer.
Confirm the active session finishes before replacement and the next session uses the
expected package. Keep installer signing and release publication out of this check.
