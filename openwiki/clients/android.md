---
type: client
title: Android app
description: The Mexerica Android client (Kotlin + Jetpack Compose) — package layout, backend origin selection and token pinning for self-hosted servers, chat and agent features, notifications and FCM push, translations, tests and release.
tags: [android, kotlin, compose, mobile, client]
verified:
  - by: openwiki/0.9.0
    at: 2026-12-01T18:49:58.420Z
sources:
  - id: openwiki-source-117684dcb27da584db2e0329
    resource: repo://apps/android/README.md
  - id: openwiki-source-9f9369621445ee87b9c25002
    resource: repo://apps/android/app/build.gradle.kts
  - id: openwiki-source-e4e27a34fda606b0abc3471d
    resource: repo://apps/android/app/src/androidTest/java/ai/nuphos/android/ConversationLinksFixtureDeviceTest.kt
  - id: openwiki-source-a3a047cd4c268cad03582d3c
    resource: repo://apps/android/app/src/androidTest/java/ai/nuphos/android/HomeNavigationFixtureDeviceTest.kt
  - id: openwiki-source-b5a8fe984c1d788d02591e5e
    resource: repo://apps/android/app/src/androidTest/java/ai/nuphos/android/RemovedTeamFixtureDeviceTest.kt
  - id: openwiki-source-df5693628a5ff04cd72247b4
    resource: repo://apps/android/app/src/androidTest/java/ai/nuphos/android/TaskMarkdownChartParityDeviceTest.kt
  - id: openwiki-source-9b8dfedee15797de942567cf
    resource: repo://apps/android/app/src/androidTest/java/ai/nuphos/android/mexerica/ProfileVaultDeviceTest.kt
  - id: openwiki-source-96fc8a346ec01a3e596730c3
    resource: repo://apps/android/app/src/androidTest/java/ai/nuphos/android/mexerica/berga/BergaRowDeviceTest.kt
  - id: openwiki-source-3352e55b397557840032bac4
    resource: repo://apps/android/app/src/main/java/ai/nuphos/android/data/AccountApi.kt
  - id: openwiki-source-552e253426d3b857bf6487b8
    resource: repo://apps/android/app/src/main/java/ai/nuphos/android/data/BackendOrigin.kt
  - id: openwiki-source-72970e59753a69f93a1767fd
    resource: repo://apps/android/app/src/main/java/ai/nuphos/android/data/NubieOnboardingImport.kt
  - id: openwiki-source-1f740c720f5d3d674400cd06
    resource: repo://apps/android/app/src/main/java/ai/nuphos/android/desktop/DesktopSession.kt
  - id: openwiki-source-6106358146ddb2499685a09f
    resource: repo://apps/android/app/src/main/java/ai/nuphos/android/desktop/RfbProtocol.kt
  - id: openwiki-source-2e48d2a691415dbe13d7e212
    resource: repo://apps/android/app/src/main/java/ai/nuphos/android/mexerica/berga/BergaRequestCard.kt
  - id: openwiki-source-d753c7db3575b909b2710af5
    resource: repo://apps/android/app/src/main/java/ai/nuphos/android/mexerica/berga/BergaRow.kt
  - id: openwiki-source-a9c24112503f61bcbd3fce02
    resource: repo://apps/android/app/src/main/java/ai/nuphos/android/mexerica/vaultapproval/VaultApprover.kt
  - id: openwiki-source-7501f606bbb733e44f625786
    resource: repo://apps/android/app/src/main/java/ai/nuphos/android/mexerica/vaultentries/EntryClient.kt
  - id: openwiki-source-10ac3211c0b3917d2e94840a
    resource: repo://apps/android/app/src/main/java/ai/nuphos/android/mexerica/vaultentries/VaultEntriesSection.kt
  - id: openwiki-source-70834fc3f3079b3b22599df1
    resource: repo://apps/android/app/src/main/java/ai/nuphos/android/mexerica/voice/GeminiBot.kt
  - id: openwiki-source-d0071c30dcc9add3a900b7fc
    resource: repo://apps/android/app/src/main/java/ai/nuphos/android/mexerica/voice/VoiceSwitch.kt
  - id: openwiki-source-5970e35c2d22f5f5b16ac2db
    resource: repo://apps/android/app/src/main/java/ai/nuphos/android/model/TeamRoleCapabilities.kt
  - id: openwiki-source-365d4eb145ae1aa2a949ee02
    resource: repo://apps/android/app/src/main/java/ai/nuphos/android/notifications/LocalNotificationTarget.kt
  - id: openwiki-source-91dd0976305a6a47c40ce555
    resource: repo://apps/android/app/src/main/java/ai/nuphos/android/session/AgentStore.kt
  - id: openwiki-source-67080315f82d688eb5312c01
    resource: repo://apps/android/app/src/main/java/ai/nuphos/android/ui/chat/ArtifactDocument.kt
  - id: openwiki-source-2cecf11cb74eaefc9359b843
    resource: repo://apps/android/app/src/main/java/ai/nuphos/android/ui/chat/ToolCardView.kt
  - id: openwiki-source-1abf0f2cb8d5ce8be0e4a98b
    resource: repo://apps/android/app/src/main/java/ai/nuphos/android/ui/components/MarkdownText.kt
  - id: openwiki-source-7dc0b1dc333d51fa03e18704
    resource: repo://apps/android/app/src/main/java/ai/nuphos/android/ui/components/VisualizeBlock.kt
  - id: openwiki-source-52a67523f1bc4d2fe3205897
    resource: repo://apps/android/app/src/main/java/ai/nuphos/android/ui/home/HomeScreen.kt
  - id: openwiki-source-970edcd163b12eebc6d7594a
    resource: repo://apps/android/app/src/main/java/ai/nuphos/android/ui/profile/TwoFactorSheet.kt
  - id: openwiki-source-80a3ed2294ee86e228f158fc
    resource: repo://apps/android/app/src/main/res/values-pt-rBR/strings_team_roles.xml
  - id: openwiki-source-1153cc0febfcf5e704e58f2d
    resource: repo://apps/android/app/src/main/res/values-pt/strings_team_roles.xml
  - id: openwiki-source-789f30f8cdbcbf3c647ccf0d
    resource: repo://apps/android/app/src/test/java/ai/nuphos/android/NubieOnboardingImportTest.kt
  - id: openwiki-source-86fb9c98fe7a8cb467f029a6
    resource: repo://apps/android/app/src/test/java/ai/nuphos/android/TeamRoleStringsParityTest.kt
  - id: openwiki-source-9e957e9332b89a64359945df
    resource: repo://apps/android/app/src/test/java/ai/nuphos/android/VaultStringsTest.kt
  - id: openwiki-source-63881aefede9fcf4a58e27a4
    resource: repo://apps/android/app/src/test/java/ai/nuphos/android/chats/ChannelTest.kt
  - id: openwiki-source-7f2b416b8450b1bc321d2ab2
    resource: repo://apps/android/app/src/test/java/ai/nuphos/android/desktop/RfbProtocolTest.kt
  - id: openwiki-source-a4e3f09791f9f94c68c563dd
    resource: repo://apps/android/app/src/test/java/ai/nuphos/android/mexerica/LiveCallGeminiBotTest.kt
  - id: openwiki-source-8fe4d4bce7fba5be727c70e6
    resource: repo://apps/android/app/src/test/java/ai/nuphos/android/mexerica/VoiceMarkTest.kt
  - id: openwiki-source-bf73033cfef796ad850ae503
    resource: repo://apps/android/app/src/test/java/ai/nuphos/android/mexerica/VoiceSuspendedSwitchTest.kt
  - id: openwiki-source-65c3d1a3f5b22516818518a0
    resource: repo://apps/android/app/src/test/java/ai/nuphos/android/mexerica/berga/BergaTest.kt
  - id: openwiki-source-3c1450a37b8c71a74c401911
    resource: repo://apps/android/app/src/test/java/ai/nuphos/android/mexerica/vaultapproval/VaultApprovalTest.kt
  - id: openwiki-source-c294195a6e728765312fdaf8
    resource: repo://apps/android/app/src/test/java/ai/nuphos/android/mexerica/vaultcard/VaultSecretModelTest.kt
  - id: openwiki-source-f43e79a001dab38794178a57
    resource: repo://apps/android/app/src/test/java/ai/nuphos/android/mexerica/vaultentries/EntryClientTest.kt
  - id: openwiki-source-658d6735dbcae9bf817f4f59
    resource: repo://apps/android/app/src/test/java/ai/nuphos/android/mexerica/vaultentries/EntrySchemaTest.kt
  - id: openwiki-source-078b75803655a9214e3ccbf6
    resource: repo://apps/android/app/src/test/java/ai/nuphos/android/mexerica/vaultentries/EntrySealTest.kt
  - id: openwiki-source-6359e4d1369cdc6cf659dac2
    resource: repo://apps/android/app/src/test/java/ai/nuphos/android/mexerica/vaultrestart/VaultRestartTest.kt
  - id: openwiki-source-5720fba4e1e5a5d795875fb9
    resource: repo://apps/android/app/src/test/java/ai/nuphos/android/mexerica/vaulttrust/VaultTrustTest.kt
  - id: openwiki-source-006e5c11ef9bd21083d2e980
    resource: repo://apps/android/app/src/test/java/ai/nuphos/android/ui/chat/ArtifactDocumentTest.kt
  - id: openwiki-source-117819f3730cc069fa5d6f41
    resource: repo://apps/android/app/src/test/java/ai/nuphos/android/ui/chat/VisualizeTest.kt
  - id: openwiki-source-23a38e06665b8f2ba014ea95
    resource: repo://apps/android/mexerica/res/values-fr/mexerica_vault_card_strings.xml
  - id: openwiki-source-91eea2fb60ef3a6e13ea385b
    resource: repo://apps/android/mexerica/res/values-pt-rBR/mexerica_vault_card_strings.xml
  - id: openwiki-source-f9a448eccd41549fde5c78ab
    resource: repo://apps/android/package.json
generated: { by: "unspecified", at: "2026-12-01T18:49:58.420Z" }
---

# Android app

`apps/android` is a native Kotlin / Jetpack Compose client (application id
`computer.mexerica.android`, min SDK 33, target SDK 36, compile SDK 37). It talks to the
same backend API as Desktop and iOS; it needs no backend changes of its own.
Build with Gradle from `apps/android` (JDK 21 to launch Gradle, a JDK 17 Kotlin
toolchain, Android SDK 37):

```sh
./gradlew :app:testDebugUnitTest :app:lintDebug :app:assembleDebug :app:assembleDebugAndroidTest
```

## Package layout

Under `app/src/main/java/ai/nuphos/android/`:

| Package          | Contents                                                                                                                                                       |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `data/`          | HTTP clients per area (`AccountApi`, `AgentChatApi`, `AgentRuntimeApi`, `BoxApi`, `ConnectorApi`, …), `BackendOrigin`, attachment transfers, draft preferences |
| `model/`         | wire and UI models (conversations, chat rows, channels, connectors, Bot faces)                                                                                 |
| `session/`       | state holders: `AuthSession`, `AgentStore`, `ChatSession`, `ChannelSession`, composer drafts, connector flow, Bot pins and questions                           |
| `ui/`            | Compose screens: login, home, chats, chat, agent, inbox, connectors, monitoring                                                                                |
| `notifications/` | local notifications, FCM `NuphosMessagingService`, reply-from-notification, push binding policy                                                                |
| `voice/`         | microphone capture and Whisper transcription transport                                                                                                         |
| `desktop/`       | a VNC/RFB viewer (`RfbProtocol`, `DesktopSession`, trackpad) for remote computer desktops                                                                      |

`share-sender/` is a separate module used for Sharesheet fixtures.

## Choosing the backend

The app starts on the built-in backend (`API_BASE_URL` =
`https://api.mexerica.app` in `app/build.gradle.kts`; debug builds can override
it). On the welcome screen, **Server settings** accepts the HTTPS origin of
another backend.

`BackendOrigin` (`data/BackendOrigin.kt`) enforces the rules:

- only `https://` with a host and an optional port — no path, user info, query,
  fragment or cleartext HTTP;
- each session token is **pinned** to the server that issued it (by SHA-256
  fingerprint), and binding a token to a different origin fails with "This
  session belongs to another server";
- a saved token is restored only if its saved origin is the current one.

Changing servers requires signing out and clears the previous local session.
FCM push is disabled for sessions on a server other than the built-in one; local
notifications still work. Desktop's equivalent logic is described in
[Desktop endpoint and sign-in](../desktop/api-endpoint-and-sign-in.md).

## Sign-in

Google sign-in and email + password (12–128 characters, via
`/auth/password/sign-in`, the same endpoint iOS uses) are supported; passwords
are never saved, only the validated session token. The app does not create
accounts or reset passwords. MFA codes are handled in `ui/MfaCode.kt`. See
[Authentication](../backend/auth-and-identity.md).

`TwoFactorSheet` uses `MfaStatus.canTurnOn` to disable enrollment when the
server cannot store a new factor. Older servers can omit the availability
field; see [MFA](../backend/auth-and-identity.md#mfa).

## Features

If a list refresh is refused as unauthorized, Android rechecks team
membership in case the person left or the team was deleted. Repeated
failures trigger at most one membership refresh every 30 seconds.

- Conversations with shared history, attachments, runtime controls,
  permissions and approval decisions, Connectors, account settings, read-only
  Monitoring and read-only Trigger runs, subject to team permissions and backend
  capabilities.
- **Agent picker**: the agent chip beside Send opens the picker for a new
  conversation or the assigned agent's usage for an existing one. Owners and
  managers can switch idle conversations; only owners can select local or
  self-hosted agents; moving to a personal computer asks for confirmation. A move
  carries history but not files (see
  [ACP bridge](../backend/acp-runtime-bridge.md#moving-a-conversation-to-another-runtime)).
  Usage reads `GET /teams/:id/agent-runtimes/quota` once a minute while visible.
- **Drafts** persist per account, workspace and conversation in app-private
  storage, excluded from backup and device transfer.
- **App Links**: `https://web.mexerica.app/teams/{teamId}/agent/{conversationId}` opens a
  conversation after re-checking membership and access; a link never sends a
  message or approves a permission.
- Sharesheet receive, image saving and sharing, sent-attachment cards with
  credential-free, size-limited downloads.

The desktop viewer can switch to pushed RFB updates when the host offers
continuous updates. It answers fences to pace those updates and still uses
incremental requests with hosts that do not offer them.

The viewer requests binary frames and accepts the text format from older
servers. The team-member UI describes the existing roles without changing
server-side access. The first Bot is imported under the name picked before
its initial conversation starts.

Home opens on Bots, even before the first Bot is created. Tasks remain a
separate tab, and loading chats does not switch the tab under the reader.

## Berga in the Bots list

Android shows Berga at the top of Bots only when the server announces
`berga: 1`. The badge combines proposals and work waiting for the person,
and disappears at zero. The person can approve or decline a proposal or
open a task at the step awaiting a reply. A refused answer leaves the
proposal visible. Older servers do not receive follow-up requests.

With `requestPause: 1`, the owner can [pause future steps](../architecture/system-overview.md#pausing-berga-dispatch)
and confirm a resume. Paused requests remain accessible even with no open
decisions. Each change carries the current revision. Stopping is separate
from pausing, and switching accounts clears the previous request list.

## Channel attachments

Android renders images inside channel Markdown, preserving neighboring text
and quotes. A file citation displays an attachment rather than loading it
as an image. Standalone Bot citations appear only once in the attachment list.

## Live artifacts

`ArtifactDocument` loads the page in a sandboxed frame inside a WebView shell.
The frame cannot open popups or share the shell's origin. The visualization
policy applies before page content.
Libraries may load only from the approved visualization sources. Only a tap
on a web or mail link can open it outside the preview. On WebViews supporting
document-start scripts, `ToolCardView` disables WebRTC in child frames before
page scripts run. Without document-start support, scripts stay disabled.
Visualization frames also reject JavaScript URLs and restrict WebRTC.
Both previews drop static resource hints from the supplied markup. This does
not replace the sandbox or control hints inserted at runtime.
See the [iOS counterpart](ios.md#live-artifacts).

## Opening a notification

A notification waits for the signed-in account, its AI consent and confirmed
workspace membership. For another workspace, the app reads the conversation
under that workspace before switching. An unavailable target opens nothing.
Choosing Later on the onboarding notification page still defers its prompt.

## Typed Vault entries

The **Shared with** label names the recipient devices in each supported
language, so the person can check where an item is available.

When the server offers [Vault restart](../backend/data-model-and-persistence.md#starting-the-vault-again),
Android follows the requested identity checks. Pending restart keys are
separate for each account and server. A server change cannot complete an
earlier restart with the wrong account.

With [approval v2](../backend/data-model-and-persistence.md#device-confirmation),
Android can prove this phone holds its enrolled key and retry a refused
approval or removal once. The result distinguishes leaving the Vault from
signing out of the account.

Open the Vault from the account page. Compare the device code on this phone
before sharing new keys. The chat's Vault card also uses only locally
confirmed recipients. A changed key or device ID requires a new comparison.
A complete list clears trust for devices no longer present. See
[device confirmation](../backend/data-model-and-persistence.md#device-confirmation).

The Android Vault reads and writes [typed entries](../backend/data-model-and-persistence.md#typed-entries)
on compatible servers. The phone validates entries before upload and encrypts
the summary and body locally. Android and Desktop share format and encryption
test vectors. Entries this device cannot open are marked unavailable. Edits
and deletes use the revision the phone read; pending devices receive no key.
Document attachments require the server's separate document capability.
Before opening the system file picker, Android asks for confirmation because
the saved copy is readable outside the Vault, including on a cloud drive.
Cancelling the warning leaves the picker closed.

## Gemini calls and the Bot

Android labels a spoken request separately from work forwarded by another
conversation. It shows no label for a missing or malformed mark. When
[Full Access is suspended](../backend/conversations-and-turns.md#explaining-a-suspended-switch),
the switch still shows the saved preference but sends use Auto Mode.
The owner can turn the switch off; readers cannot. The app explains when a
voice request did not run and suggests typing only if the server says it helps.

Before applying a change to a suspended switch, Android reads its state
again. A failed or incomplete response keeps the suspension notice. When
the server confirms the suspension has ended, turning Full Access on still
requires permission at write time. A failed save shows an error and keeps
the last confirmed server state.

When the server announces `voice.relay.geminiBot` in the version the app shows,
a Gemini call asks once, after Google's terms, whether it may reach the
person's Bot. Either answer is saved on the server and the call starts; "Not
now" keeps the call that only talks. Settings > Voice shows the same choice
with a button to change it. An older server, an unknown version or a failed
read places the call without asking, and never counts as a yes.

## Translations

The app follows the system language with localized resources
(`zh-rTW`, `zh-rCN`, `ja`, `ko`, `th`, `in`, `es`, `pt-rBR`, `fr`) and English fallback.
`node scripts/fill-mobile-locales.mjs android` copies Desktop translations where
the English matches; `lintDebug` fails on a missing translation. Legal and
consent texts are only translated into reviewed languages, enforced by
`LegalTextTest`.

The Portuguese and Brazilian Portuguese team-role strings use the same current
set of roles and capabilities as Desktop, including the confirmation text.

## Tests

- **JVM unit tests** under `app/src/test`, e.g. transcript and
  identity parity with other clients, attachments, unlink contracts.
- **Device fixture tests** under `app/src/androidTest` run
  against synthetic transport and storage, never a real account.
- **Configured live tests** via `scripts/e2e_runner.py` use a dedicated account
  configured in an ignored `.env.e2e.local`; they verify identity, membership and
  consent, are opt-in, and never run in public PR CI.

See [Testing strategy](../testing/testing-strategy.md).

## Release

`apps/android/RELEASE.md`: the version lives in `apps/android/package.json` and
is the source for release builds. The Android artifact workflow builds packages; a successful build does not mean a store rollout. See [Releases](../operations/releases.md).
