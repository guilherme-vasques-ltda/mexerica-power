---
type: client
title: iOS app
description: The Mexerica SwiftUI iOS client — app structure, services (chat streaming, auth, keychain, push, Live Activities, remote desktop), self-hosted endpoint selection with per-token origin pinning, extensions (notifications, share, widgets), test suites and TestFlight release.
tags: [ios, swiftui, mobile, client]
verified:
  - by: openwiki/0.9.0
    at: 2026-12-17T22:15:55.331Z
sources:
  - id: openwiki-source-fbe1892c082dc24e373f7a11
    resource: repo://.github/workflows/ios-ui.yml
  - id: openwiki-source-4d3e58cde7e1e8db60b3cc3e
    resource: repo://apps/android/app/src/main/java/ai/nuphos/android/mexerica/vaultentries/EntrySchema.kt
  - id: openwiki-source-a3bf6397ebf82117e7d4f82d
    resource: repo://apps/desktop/electron/mexerica/vault-entries/vectors.json
  - id: openwiki-source-af57edfde5ffcf1fb188015a
    resource: repo://apps/ios/README.md
  - id: openwiki-source-95e7c37543691f7c73ecac17
    resource: repo://apps/ios/UITests/BergaRowUITests.swift
  - id: openwiki-source-3951182ce84c95a5b3f4f8b9
    resource: repo://apps/ios/UITests/MobileOnboardingReleaseUITests.swift
  - id: openwiki-source-39b423f24079baab8de5f501
    resource: repo://apps/ios/nuphos-ios/Mexerica/Berga/MexericaBergaViews.swift
  - id: openwiki-source-99935eee399715137349f749
    resource: repo://apps/ios/nuphos-ios/Mexerica/MexericaChatConnect.swift
  - id: openwiki-source-659f077b0a0a447325067eb2
    resource: repo://apps/ios/nuphos-ios/Mexerica/MexericaChatConnectCard.swift
  - id: openwiki-source-7738677d2179426bbb6a3d01
    resource: repo://apps/ios/nuphos-ios/Mexerica/TwoFactor/MexericaTwoFactorAvailability.swift
  - id: openwiki-source-4077077a1a62b0a0e0fdc99e
    resource: repo://apps/ios/nuphos-ios/Mexerica/VaultApproval/VaultApproval.swift
  - id: openwiki-source-58093c6e880ba79d16780652
    resource: repo://apps/ios/nuphos-ios/Mexerica/VaultEntries/EntryAPI.swift
  - id: openwiki-source-d1becf5113ba718aaab6e110
    resource: repo://apps/ios/nuphos-ios/Mexerica/VaultEntries/EntrySchema.swift
  - id: openwiki-source-ab84ae67c7b231f227423c3e
    resource: repo://apps/ios/nuphos-ios/Mexerica/VaultEntries/VaultEntriesSection.swift
  - id: openwiki-source-9c45bdd384662d8d5cd5f91f
    resource: repo://apps/ios/nuphos-ios/Mexerica/VaultRestart/VaultRestartFlow.swift
  - id: openwiki-source-d0f5eeb6f56ae9ce27758915
    resource: repo://apps/ios/nuphos-ios/Mexerica/Voice/LiveCallModel.swift
  - id: openwiki-source-a6c4355c7ca2ad519a36be51
    resource: repo://apps/ios/nuphos-ios/Mexerica/Voice/VoiceMark.swift
  - id: openwiki-source-9b702e1cc6f99ad8f0e49435
    resource: repo://apps/ios/nuphos-ios/Models/TeamRoleCapabilities.swift
  - id: openwiki-source-78f6d62c50ccc007d8366fc2
    resource: repo://apps/ios/nuphos-ios/Services/Analytics.swift
  - id: openwiki-source-4e06675929b53b1e2196c037
    resource: repo://apps/ios/nuphos-ios/Services/Chat/ArtifactPage.swift
  - id: openwiki-source-9c8ee526195be26e2b171b72
    resource: repo://apps/ios/nuphos-ios/Services/Chat/Visualize.swift
  - id: openwiki-source-abfa57569e58188c6eb9d985
    resource: repo://apps/ios/nuphos-ios/Services/Desktop/DesktopSession.swift
  - id: openwiki-source-3a9f010e4e420cc06a6216f0
    resource: repo://apps/ios/nuphos-ios/Services/Desktop/RFBClient.swift
  - id: openwiki-source-d1ee0b48aac7571302ab6a88
    resource: repo://apps/ios/nuphos-ios/Services/Keychain.swift
  - id: openwiki-source-80c9ae5095d9bc2add18467f
    resource: repo://apps/ios/nuphos-ios/Services/NuphosAPIBase.swift
  - id: openwiki-source-00af8ff663695ac3b47dab63
    resource: repo://apps/ios/nuphos-ios/Services/SavedAccounts.swift
  - id: openwiki-source-491e51382be6c6d6589ddc27
    resource: repo://apps/ios/nuphos-ios/Views/Chat/ToolCard.swift
  - id: openwiki-source-dde109f2397b3412c9d87a8d
    resource: repo://apps/ios/nuphos-ios/Views/Chat/VisualizeBlock.swift
  - id: openwiki-source-e4813fd58263f6e94c21021a
    resource: repo://apps/ios/nuphos-ios/Views/Home/BoxSoftwareSheet.swift
  - id: openwiki-source-70f253595aeada201ea7f3fa
    resource: repo://apps/ios/nuphos-ios/Views/Home/HomeView.swift
  - id: openwiki-source-3a6765cd804a1480d15f4133
    resource: repo://apps/ios/nuphos-ios/Views/Home/ProfileSheet.swift
  - id: openwiki-source-7466087b7adf95b4c87f3abd
    resource: repo://apps/ios/nuphos-ios/Views/TwoFactorView.swift
  - id: openwiki-source-e0d1be43bda3b7e37ebdf639
    resource: repo://apps/ios/nuphos-iosTests/BoxUpdateTests.swift
  - id: openwiki-source-616da28058810e6afda8ffb3
    resource: repo://apps/ios/nuphos-iosTests/DesktopTests.swift
  - id: openwiki-source-48955eb8de03bd31714fe77e
    resource: repo://apps/ios/nuphos-iosTests/VaultApprovalTests.swift
  - id: openwiki-source-23428d2cdd0224980dacb4fb
    resource: repo://apps/ios/nuphos-iosTests/VaultCardTrustTests.swift
  - id: openwiki-source-7ad53bb2ef26a6c208257e4e
    resource: repo://apps/ios/nuphos-iosTests/VaultEntriesTests.swift
  - id: openwiki-source-0a4a70071bd875b1b58a290e
    resource: repo://apps/ios/nuphos-iosTests/VaultRestartTests.swift
  - id: openwiki-source-36597486147fc55737e4e59a
    resource: repo://apps/ios/nuphos-iosTests/VaultTrustTests.swift
  - id: openwiki-source-0a85fa798e38e69d666985d8
    resource: repo://apps/ios/tests/ArtifactPageTests.swift
  - id: openwiki-source-3fff2a02beb10148a2a814e5
    resource: repo://apps/ios/tests/LiveCallModelTests.swift
  - id: openwiki-source-2d950ae9dde3d0e9225a3704
    resource: repo://apps/ios/tests/MexericaBergaTests.swift
  - id: openwiki-source-35f617ba1a543535833438af
    resource: repo://apps/ios/tests/MexericaChatConnectTests.swift
  - id: openwiki-source-70f33ebf16d2e30172b411a8
    resource: repo://apps/ios/tests/SavedAccountsTests.swift
  - id: openwiki-source-fef3ce4ae1b17c4c48fa0ad7
    resource: repo://apps/ios/tests/VoiceMarkRowsTests.swift
  - id: openwiki-source-e5f39e2fc02cb94167c4ade8
    resource: repo://apps/ios/tests/VoiceMarkTests.swift
generated: { by: "unspecified", at: "2026-12-01T18:49:58.420Z" }
---

# iOS app

`apps/ios` is a SwiftUI client for the Mexerica API, built from
`nuphos-ios.xcodeproj` (Xcode 26.2+). It lets people pick a conversation back up
away from the desk.

## Targets

| Target / folder                | Purpose                                                                                                             |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------- |
| `nuphos-ios/`                  | the app: `NuphosApp.swift`, `Models/`, `Services/`, `Views/`                                                        |
| `NuphosNotifications/`         | notification service extension: draws a Bot's face or a Task's runtime mark using only identity the server supplies |
| `NuphosShare/`                 | share extension for sending content into a conversation                                                             |
| `NuphosWidgets/`               | widgets and the turn Live Activity                                                                                  |
| `Shared/`                      | code and strings shared across targets (`SessionLink`, `TurnActivityAttributes`, `Localizable.xcstrings`)           |
| `BotAvatars/`, `ShareSupport/` | assets and helpers                                                                                                  |
| `tests/`, `UITests/`           | unit tests and UI tests                                                                                             |

## Services

`nuphos-ios/Services/`:

- **API** — `NuphosAPIBase.swift` (base URL, error decoding, step-up detection),
  `NuphosAPI.swift`, `AccountAPI`, `WorkspaceAPI`, `ConnectorsAPI`.
- **Chat** — `Services/Chat/`: `AgentChatAPI` (calls `POST /agent/chat`),
  `SSEClient`, `UIStreamReducer` and `StreamingMarkdown` to fold the run's frames
  into transcript rows, `StreamBacklog`/`ResumeFallback` for reconnects, open
  questions, tool runs, transfers and composer drafts.
- **Auth** — `AuthSession`, `SavedAccounts`, `SignInSessions`, `Passkeys`,
  `StepUp` (a `403 reauth_required` with method `mfa` asks for an authenticator
  code), `Keychain` (the session token is the only secret the app holds and never
  touches UserDefaults).
- **Push and activity** — `PushNotifications`, `PushTarget`, `TurnLiveActivity`.
- **Remote desktop** — `Services/Desktop/` implements an RFB (VNC) client with
  H.264 and zlib streams, used to view and control a computer's or Box's screen;
  `Services/Terminal/` provides a terminal.
- `Analytics` (PostHog), `VoiceDictation`, `LaunchCache`, `PreviewTransport` for
  offline fixtures.

The remote desktop viewer accepts continuous RFB updates only when the host
offers them and uses incremental requests otherwise. Fence responses pace
pushed updates.

The desktop viewer requests binary frames and still accepts base64 from older
servers. Existing team roles are explained in the member and invitation UI;
a failed Keychain read does not allow replacing the saved accounts registry.

## Backend endpoint

`NuphosAPIBase.baseURL` returns a shared-session override, else a self-hosted
origin saved under the `apiBaseURL` user default, else the built-in
`https://api.mexerica.app`. The sign-in screen's "Self-hosted? Set API endpoint"
link writes that default. Each session token is **pinned to its origin**:
`rememberOrigin` refuses to associate a token with a second origin, and
`baseURL(for:)` sends every request with that token to the server that issued
it. Android and Desktop apply the same rule (see
[Android](android.md#choosing-the-backend) and
[Desktop](../desktop/api-endpoint-and-sign-in.md)).

`MexericaTwoFactorAvailability` distinguishes an absent availability field
from an explicit refusal. The two-factor view disables enrollment after a
storage refusal and shows localized guidance. See [MFA](../backend/auth-and-identity.md#mfa).

## Transcript rendering

The transcript uses ChatLayout with self-sizing UIKit cells hosting SwiftUI rows.
The controller owns the reading position and applies changed rows only: server
updates preserve the visible row, a local send returns to the end above the
composer, and dragging takes over from automatic following.
`tests/scroll-simulator.sh` drives an offline fixture and fails on per-frame
drift during positioning, streaming growth, card resizing and rotation.

## Analytics

No analytics project token ships in the code, so a build sends nothing unless it
was given one: the `POSTHOG_PROJECT_TOKEN` build setting fills the
`PostHogProjectToken` entry of Info.plist. A blank value, or one left as an
unexpanded `$(…)` placeholder, counts as no token. A release build that has a
token and is on the built-in backend sends a curated set of PostHog events
(`app_active`, `$screen`, `login`/`logout`, …) with the same user id as
Desktop. Builds without a token, Debug builds, signed-out sessions and other
endpoints capture nothing, and no prompts, message text, attachment data, tokens
or backend URLs are recorded.

## MCP connection card

The connection card checks the server name, reserved namespaces, endpoint
and optional headers before saving. Empty rows are ignored; duplicate header
names and incomplete rows block submission. The card shows a localized
explanation. See [team server rules](../backend/mcp-server.md#team-mcp-servers).

Home opens on Bots, even before the first Bot is created. Loading chats does
not change the selected tab.

## Berga in the Bots list

On iPhone, the first row in Bots opens Berga and shows the same waiting
count as Desktop: proposals plus work needing a response. The row lets the
person review proposals and open the relevant conversation. Like
[Android](android.md#berga-in-the-bots-list), it requires `berga: 1`;
an absent or unsupported version hides the row.

The [pause controls](../architecture/system-overview.md#pausing-berga-dispatch)
require `requestPause: 1`. Paused work remains accessible without increasing
the decision count. Resuming requires confirmation; if no slot is available,
the app reports it without scheduling a retry. Changing accounts or teams
discards the previous requests.

## Box software updates

The Box software sheet lists the runtime separately from individually
updatable agent CLIs on [supported hosts](../backend/devices-and-runtimes.md#boxes).
It displays the component currently updating and any reported error.
Self-updating agents do not need a separate update row.

## Live artifacts

`ArtifactPage` puts the HTML in a sandboxed frame without same-origin access
or popups. It applies the visualization policy before rendering HTML and
adds a mobile viewport only if the page did not supply one. A web or mail
link opens outside the preview only after a tap. `ToolCard` applies the
WebRTC restriction to child frames as well. Visualization frames also
reject JavaScript URLs. Both previews drop static resource hints from supplied
markup while retaining the existing policies and sandbox. This does not
control hints inserted by running scripts. See [Android](android.md#live-artifacts).

## Live calls

The iPhone labels spoken and delegated messages separately, including
instructions sent during a turn. Typed messages remain unmarked. A voice
request that did not run is identified by its interruption code. While
[Full Access is suspended](../backend/conversations-and-turns.md#explaining-a-suspended-switch),
the selector shows the saved choice but sends use Auto Mode. The owner can
turn the switch off even before the first message in a saved conversation.

A live call with a Bot goes through the server's relay. Before a Gemini call,
the app asks for Google's terms and then, once, whether the call may reach the
person's Bot. That second choice has its own version (`voice.relay.geminiBot`)
and is never inferred from the terms. The app asks only while the choice in the
version it shows is unanswered; a server without it, a failed read or another
version calls without asking and never counts as a yes. Settings > Voice shows
the choice and lets the person change it. Desktop follows the same rule.

## Typed Vault entries

On a compatible server, the [restart flow](../backend/data-model-and-persistence.md#starting-the-vault-again)
requires confirmation before creating an empty Vault. If the response is
lost, the iPhone reconciles the pending key with the exact enrolled device
instead of assuming the restart succeeded.

The iPhone supports [device approval v2](../backend/data-model-and-persistence.md#device-confirmation).
It distinguishes a removed device's session ending from leaving the Vault
on this phone. An older server's empty response does not confirm sign-out.

The account page opens the Vault. New keys, including those for secrets
saved through a chat card, go only to devices confirmed on this iPhone.
The iPhone forgets a device removed elsewhere after receiving a complete
list without it. See [device confirmation](../backend/data-model-and-persistence.md#device-confirmation).

The iPhone Vault reads and writes [typed entries](../backend/data-model-and-persistence.md#typed-entries)
using the shared Desktop format. `EntryAPI` uses an ephemeral session to
avoid caching Vault responses on disk and sends the current consent version.
The detail view reveals masked fields individually and asks for confirmation
before saving an unencrypted document copy outside the Vault. Both phone apps
reject date fields with years below 100 to match Desktop validation.

## Tests

- Unit tests in `tests/` cover account origin pinning, app links, auth sessions,
  analytics, Bot questions and more.
- UI tests live under `UITests/`. Do not assume the inherited nightly workflow runs here.

- `tests/ui-evidence.sh` runs a new UI test against a _before_ and _after_
  checkout and fails unless it fails before the fix and passes after, with a
  control test proving the build launched.

See [Testing strategy](../testing/testing-strategy.md).

## Release

The inherited `release-ios.yml` describes the archive and TestFlight steps, not an active release guarantee. See [Releases](../operations/releases.md).
