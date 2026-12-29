<!-- Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE. -->

# Mexerica Desktop

Electron desktop app for Mexerica.

## Releases

There are no published Desktop installers for Mexerica yet (build from source
below). The release process is described in
[the release guide](../../docs/releases.md); the inherited GitHub Actions
release workflows require repository environment and signing setup before
publishing builds to `download.mexerica.app`.

## Develop

Run the complete local development environment from the repository root:

```bash
bun run dev
```

The launcher starts the local stack, backend, runtime, and Electron Desktop.
It configures the backend URL and gives each worktree an isolated Desktop
profile, sign-in, ports and single-instance lock, so multiple worktrees can run
side by side (see [Parallel instances](../../README.md#parallel-instances)).
Each profile has its own login state. Do not launch Desktop separately.

### Computer Use with local Codex

Local Codex automatically exposes `cua_repl` when the OpenAI App has installed
an enabled `unified-computer-use` MCP manifest in the owner's Codex plugin cache.
It uses the App's existing runtime, so that App and its Computer Use permissions
must remain available; the app does not download or install Computer Use itself.
New or resumed conversations discover the installed runtime automatically.

The agent keeps its isolated Codex home. Only the CUA server is imported, not
the owner's other MCP servers, config or plugins. Codex supplies native turn
metadata and routes App access prompts through the existing permission flow.
On macOS the native service socket uses the OS user's home rather than the
conversation's shell home. Users without a usable CUA installation can continue
using local Codex normally.

Other runtimes, including cloud ones, reach a Mac or a Windows computer through
the `local_cua` tool, with or without the App. A call with `tool` runs one tool
of the [Cua Driver](https://github.com/trycua/cua) (MIT) that the macOS and
Windows bundles ship (`cua-driver.exe` on Windows), pinned in
`local-runtime/prepare.mjs`. On macOS, Desktop starts it embedded, so macOS
answers it with the app's own Screen Recording and Accessibility grants and
shows no second app. Under the CLI it uses the grants of whatever macOS holds
responsible for the CLI, its terminal or, under launchd, its own runtime, like
the commands `local_exec` runs. Windows has no such grants, so there the driver
is never embedded and the app asks for none. A call with `code` runs the App's `cua_repl` on the Mac for the
conversation, started through the App's own `codex` because Computer Use only
answers a caller whose parent OpenAI signed. Desktop relays each call over the
device tunnel; approval prompts appear as the conversation's approval card, and
an app allowed once stays allowed for that conversation.

Reads and input use separate drivers. Input goes through `main/mexerica/cua-hands.ts`:
one driver per conversation, started in bounded mode with a manifest of the apps the
conversation reached and a rule for the destination (`mexerica/cua-lock.ts`). Every
action names `pid`, `window_id` and an `element_token` from the latest read, or a point
for pointer actions; anything else is refused before the driver runs. Password, vault
and payment fields, terminals and system settings take no input, and a browser window
takes only tab shortcuts and scrolling (`mexerica/cua-destination.ts`).

The driver (0.86.0) has no `hotkey`, `double_click` or `right_click`: a shortcut is a
`press_key` with `modifiers`, and the other two are a `click` with `count` or `button`.
The old names are still accepted from a model and translated before they are judged
(`mexerica/cua-lock.ts`).

The driver lends the front window for two seconds at most, so on a Mac a long batch or
text goes in parts, with the destination judged again before each. On Windows it stops
typing when a list of suggestions opens; the field is then set whole and checked, and when
that is not certain nothing is pressed in that app until its window is read again
(`mexerica/cua-delivery.ts`).

The workspace's own browser tabs need no Computer Use: the `local_browser`
tool lists them, opens and navigates pages, runs JavaScript in a page and takes
screenshots, through each tab's `webContents` (`local-runtime/browser-tabs.ts`).
It is gated like `local_exec` — the owner's own conversations, on a selected
device with local exec allowed — and opens no debugging port.

### Box desktops

On a Linux Box every conversation gets a `nuphos-desktop` MCP server
(`local-runtime/desktop-session.mjs`). They all share the Box's one desktop,
which the first tool call brings up if it is not running yet, not when a session
starts. Agents open apps from the XFCE panel's launchers; their desktop guidance
is in the backend runtime prompt, so a
Box's `AGENTS.md` needs none. A Box starts from instabox's `agent-browser`
template, and its install adds grok and the newest CLI, which fetches the
newest runtime bundle, so nothing is built or kept by hand.

## Local production build (unsigned)

```bash
pnpm electron:build
open release/mac-arm64/Mexerica.app
```

The unsigned `.app` works on the build machine, but macOS Gatekeeper will block
it on other users' machines. Use the signed release flow below for distribution.

## Release with auto-update (Stage 1: scaffolded; Stage 2: needs Apple Dev cert)

The app uses `electron-updater` (`autoUpdater.checkForUpdates()` runs on startup
and every 6 hours). Updates are downloaded silently and installed on next quit.

Update the publish target in `apps/desktop/package.json` (currently configured
with the generic provider at `https://download.mexerica.app/desktop/stable`) and
configure your signing credentials before publishing a Mexerica build.

### Mexerica update channels

The legacy channel keeps its signed `latest*.yml` files and installers. After a
bridge is published there, leave it available for clients that skipped older
releases. The bridge's built-in Desktop public key and package publish URL
select `/desktop/releases`; there is no fallback to the legacy signing key.

The bridge reads a separately served recovery policy before checking for a
release. The offline key can revoke the Desktop release key or select a new
one and a new announcement path. It cannot sign an update on that channel.
The app records the recovery policy before reading installers, so an earlier
policy cannot re-enable a revoked key once the app has seen the change. The
policy itself is not published by the release workflow. Keep
`desktop-feed-trust.json` unchanged after the bridge; replacements go in a
new policy, never by putting a revoked key back into service. The legacy
publisher checks the live policy and first announcement before it signs the
bridge. On the separate channel, restart or idle installation rechecks the
policy just before installing; closing the app alone does not install an update.

The separate channel uses one signed announcement containing the macOS,
Windows and Linux feeds for the same version. The staging job uploads
versioned installers and checks their bytes at the origin without signing.
Use the exact tools commit and receipt from the run summary to check full
downloads and byte ranges from outside Actions:

```bash
node apps/desktop/scripts/mexerica/desktop-feed-external.mjs before desktop-receipt.json RECEIPT_SHA256
```

Check the source, tools, version, run attempt, artifact and receipt. The
receipt lists the release-sensitive files changed since the previous
approval. The first publication needs an explicit, already reviewed tools
revision as its baseline. Review the complete public check before approving;
no comment is required. Actions signs, conditionally replaces the announcement
and verifies the origin; no unpublished signature leaves that job. Then run
the same command with `after` to verify the public announcement and its downloads.

If preparation fails or approval is refused, use **Re-run failed jobs** on the
same run. It reuses the original sealed artifact and receipt, checks any
files already present and still requires approval. Do not use **Re-run all
jobs** or re-run a successful job by itself; a new build cannot replace
previously staged bytes. If that happens after staging, the run cannot resume
and the release needs a higher version. Keep the original artifact and receipt
until the release decision is final.

If publication fails after replacing the announcement, the release may already
be live. Run the public `after` check first. **Re-run failed jobs** then checks
the same announcement and files again without publishing them twice.

The workflow saves a verified backup and its SHA-256 in the run summary. A
failed check does not automatically undo the release. To restore the backup,
dispatch the separate rollback workflow with the exact announcement and
backup digests and approve it. Clients that already saw a newer version still
refuse to downgrade. Publish a corrected version with a higher number. A key
rotation starts a separate record of the highest announced version, with the
minimum stated in the offline policy. It never enables downgrades of an
installed app.

After a rollback, do not approve the withdrawn run again: it would put that
version back. Restoring the first, empty announcement carries no signature, so
an app that already prepared the update does not warn that it was withdrawn. To
withdraw a version with that warning, restore a signed announcement, revoke the
key in the recovery policy or publish a higher version.

### One-time setup

1. **Apple Developer Program** ($99/yr) — enroll at
   [developer.apple.com](https://developer.apple.com/account).

2. **Developer ID Application certificate** — Certificates → `+` →
   `Developer ID Application` → upload CSR → download → double-click to install
   in Keychain.

3. **Notarize credential** — App Store Connect → Users and Access → Integrations
   → API Keys → Generate. Save the `.p8` file. Note the issuer ID and key ID.

4. **Edit `package.json` `build.mac`** to enable signing:

   ```json
   "mac": {
     "identity": null,           // → remove this line, or set to the cert name
     "hardenedRuntime": false,   // → change to true
     ...
   }
   ```

   And add:

   ```json
   "entitlements": "build/entitlements.mac.plist",
   "entitlementsInherit": "build/entitlements.mac.plist"
   ```

   `entitlements.mac.plist` already exists.

5. **Set env vars** before running release:

   ```bash
   export CSC_NAME="Developer ID Application: <your name> (TEAM_ID)"
   export APPLE_API_KEY=/path/to/AuthKey_XXXXX.p8
   export APPLE_API_KEY_ID=XXXXX
   export APPLE_API_ISSUER=00000000-0000-0000-0000-000000000000

   # S3 upload uses the BYOS connector creds (same bucket as cloudformation.yaml)
   export AWS_ACCESS_KEY_ID=...
   export AWS_SECRET_ACCESS_KEY=...
   ```

6. **Bump version** in `package.json` (`0.1.0` → `0.1.1` etc.). `electron-updater`
   compares `version` to decide whether to download.

7. **Release**:

   ```bash
   pnpm release
   ```

   This signs, notarizes, builds `.dmg` + `.zip`, generates `latest-mac.yml`,
   and publishes artifacts to your configured release target (see
   `build.publish` in `apps/desktop/package.json`).

8. **Distribute** the `.dmg` URL for first-time installs from your release host,
   for example:
   `https://download.mexerica.app/desktop/stable/Mexerica-<ver>-arm64.dmg`

### What end-users see

After the first install, the app silently checks for updates on startup and
every 6 hours. New versions download in the background. On next quit + relaunch,
the new version is automatically installed — no UI prompt, no manual download.

## macOS auto-sleep prevention

In **Settings → Local agent**, choose **Prevent Mac auto-sleep**:

- **Off** (default): follow your macOS sleep settings.
- **While local tasks are running**: keep the Mac awake during pending agent
  prompts, remote command/Computer Use streams, and open remote terminals.
  Approval waits count as part of an unfinished prompt; an idle conversation or
  a control/file connection does not. All tasks must finish before the assertion
  is released. Closing a stream or disconnecting clears its tracked activity.
- **While signed in to Mexerica**: stay awake to receive new work, even while idle.

**Only while connected to power** is enabled by default. Battery/power changes
apply immediately. Preferences are stored in this Mac's Desktop app data, rather
than your team or account settings. Signing out or quitting releases the sleep
assertion. Closing a window keeps the policy only if the app remains running.

The display may turn off and the screen may lock. This prevents **idle system
sleep**; it does not guarantee operation with the lid closed, after choosing Sleep,
or during low-battery shutdown. Keeping a computer awake increases energy use.

### Verification on macOS

Use `pmset -g assertions` to inspect the app's `PreventUserIdleSystemSleep`
assertion (Electron may label it `NoIdleSleepAssertion`). Confirm it appears in host mode while signed in, disappears in Off
mode/on sign-out/quit, and follows the power condition. In task mode, test two
concurrent prompts and a failed/cancelled prompt, approval waits, a remote terminal,
and a tunnel disconnect. Confirm an idle conversation alone adds no assertion.
Lock the screen or let the display turn off, then verify a task continues and new
work reaches the host in host mode. Repeat on a MacBook and a desktop Mac, noting
the macOS version; reconnect the power supply and restart the app to check the
saved preferences. Do not use forced system sleep to test idle-sleep prevention.
