---
type: client
title: iOS app
description: The Mexerica SwiftUI iOS client — app structure, services (chat streaming, auth, keychain, push, Live Activities, remote desktop), self-hosted endpoint selection with per-token origin pinning, extensions (notifications, share, widgets), test suites and TestFlight release.
tags: [ios, swiftui, mobile, client]
verified:
  - by: openwiki/0.9.0
    at: 2027-01-02T04:11:16.961Z
sources:
  - id: openwiki-source-fbe1892c082dc24e373f7a11
    resource: repo://.github/workflows/ios-ui.yml
  - id: openwiki-source-4d3e58cde7e1e8db60b3cc3e
    resource: repo://apps/android/app/src/main/java/ai/nuphos/android/mexerica/vaultentries/EntrySchema.kt
  - id: openwiki-source-a3bf6397ebf82117e7d4f82d
    resource: repo://apps/desktop/electron/mexerica/vault-entries/vectors.json
  - id: openwiki-source-f2c306f3a2798079ee6e6046
    resource: repo://apps/ios/nuphos-ios/Mexerica/ApprovalDefault/ApprovalDefault.swift
  - id: openwiki-source-ec74d17b3ce4d486fb07ac59
    resource: repo://apps/ios/nuphos-ios/Mexerica/ApprovalDefault/ApprovalDefaultModel.swift
  - id: openwiki-source-ed9a2a3cd0ceb714b7f40ad6
    resource: repo://apps/ios/nuphos-ios/Mexerica/Berga/BergaHomePage.swift
  - id: openwiki-source-482f0a8581bb0e5f5cbee011
    resource: repo://apps/ios/nuphos-ios/Mexerica/Berga/MexericaBerga.swift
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
  - id: openwiki-source-6d73e41e8407b643e96be175
    resource: repo://apps/ios/nuphos-ios/Mexerica/VaultEntries/EntryClient.swift
  - id: openwiki-source-d1becf5113ba718aaab6e110
    resource: repo://apps/ios/nuphos-ios/Mexerica/VaultEntries/EntrySchema.swift
  - id: openwiki-source-ab84ae67c7b231f227423c3e
    resource: repo://apps/ios/nuphos-ios/Mexerica/VaultEntries/VaultEntriesSection.swift
  - id: openwiki-source-9c45bdd384662d8d5cd5f91f
    resource: repo://apps/ios/nuphos-ios/Mexerica/VaultRestart/VaultRestartFlow.swift
  - id: openwiki-source-8aa77ba1ff14528b0b3cc60a
    resource: repo://apps/ios/nuphos-ios/Mexerica/VaultRestart/VaultRestartView.swift
  - id: openwiki-source-d0f5eeb6f56ae9ce27758915
    resource: repo://apps/ios/nuphos-ios/Mexerica/Voice/LiveCallModel.swift
  - id: openwiki-source-a6c4355c7ca2ad519a36be51
    resource: repo://apps/ios/nuphos-ios/Mexerica/Voice/VoiceMark.swift
  - id: openwiki-source-be53d3e3a9ee77b86b343fc8
    resource: repo://apps/ios/nuphos-ios/Models/CredentialCatalog.swift
  - id: openwiki-source-78f6d62c50ccc007d8366fc2
    resource: repo://apps/ios/nuphos-ios/Services/Analytics.swift
  - id: openwiki-source-4e06675929b53b1e2196c037
    resource: repo://apps/ios/nuphos-ios/Services/Chat/ArtifactPage.swift
  - id: openwiki-source-4dce063096beaade09da773e
    resource: repo://apps/ios/nuphos-ios/Services/Chat/ChatSession.swift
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
  - id: openwiki-source-dde109f2397b3412c9d87a8d
    resource: repo://apps/ios/nuphos-ios/Views/Chat/VisualizeBlock.swift
  - id: openwiki-source-3be11103fbdf1290d1f06a45
    resource: repo://apps/ios/nuphos-ios/Views/Home/AgentPage.swift
  - id: openwiki-source-e4813fd58263f6e94c21021a
    resource: repo://apps/ios/nuphos-ios/Views/Home/BoxSoftwareSheet.swift
  - id: openwiki-source-70f253595aeada201ea7f3fa
    resource: repo://apps/ios/nuphos-ios/Views/Home/HomeView.swift
  - id: openwiki-source-3a6765cd804a1480d15f4133
    resource: repo://apps/ios/nuphos-ios/Views/Home/ProfileSheet.swift
  - id: openwiki-source-7466087b7adf95b4c87f3abd
    resource: repo://apps/ios/nuphos-ios/Views/TwoFactorView.swift
  - id: openwiki-source-23428d2cdd0224980dacb4fb
    resource: repo://apps/ios/nuphos-iosTests/VaultCardTrustTests.swift
  - id: openwiki-source-af57edfde5ffcf1fb188015a
    resource: repo://apps/ios/README.md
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
servers. The saved accounts registry is not overwritten when it is unreadable
or unsafe to write.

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

The connection card checks the server name, reserved names (`nuphos-credentials`
and `nuphos-tools`), the HTTPS endpoint and optional headers before saving. Empty rows are ignored; duplicate header
names and incomplete rows block submission. The card shows a localized
explanation. See [team server rules](../backend/mcp-server.md#team-mcp-servers).

Home opens on Conversations. With the Mexerica bar and Berga offered, a cold
start moves to Berga once its check finishes, unless a link, draft, selection or
open panel already chose a tab. Later answers never change the tab.

## Berga on iPhone

With the Mexerica bar, iPhone shows Berga as its own first tab; on other layouts
it is a row in the Conversations list. Either one shows how many requests wait
for the person. Its count opens those requests, and each piece of work opens its
conversation. Like [Android](android.md#berga-in-the-bots-list), it requires
`berga: 1`; an absent or unsupported version hides it.

The [pause controls](../architecture/system-overview.md#pausing-berga-dispatch)
require `requestPause: 1`. Paused work remains accessible without increasing
the decision count. Resuming requires confirmation. Changing accounts or teams
discards the previous requests.

## Box software updates

The Box software sheet lists the runtime separately from individually
updatable agent CLIs on [supported hosts](../backend/devices-and-runtimes.md#boxes).
It displays the component currently updating and any reported error; a failed
row also keeps the installed version beside the error. Self-updating agents do
not need a separate update row.

## Live artifacts

`ArtifactPage` puts the HTML in a sandboxed frame without same-origin access
or popups. It applies the visualization policy before rendering HTML and
adds a mobile viewport only if the page did not supply one. A link
opens outside the preview only after a tap. `ToolCard` applies the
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

## New conversations

A new conversation starts in the mode the person saved. With no saved pick, it
starts in Full Access only when the server announces `catastropheGuard: 1` and
the one-time notice is on record; otherwise it starts in Auto Mode. A first turn
in Full Access waits while the server is asked again, and a pick saved in the
meantime wins.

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
before saving a readable copy of a document outside the Vault. Both phone apps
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
