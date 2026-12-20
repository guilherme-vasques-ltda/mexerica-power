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
catalogue than the embedded worker: the worker executes OpenAI Chat
Completions and Anthropic Messages, not every transport or OAuth flow in the
package. Cards without a compatible, verifiable route are listed separately,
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
