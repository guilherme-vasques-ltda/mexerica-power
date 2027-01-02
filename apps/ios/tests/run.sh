#!/bin/bash
# Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
set -euo pipefail
cd "$(dirname "$0")/.."
test_dir=$(mktemp -d)
source tests/support/suites.sh
trap 'status=$?; finish_suites "$status" || status=1; rm -rf "$test_dir"; exit "$status"' EXIT
swiftc -parse-as-library nuphos-ios/Mexerica/About/*.swift tests/MexericaAboutTests.swift -o "$test_dir/mexerica-about-tests"
"$test_dir/mexerica-about-tests"
# Code and data written in a message: the rule and the examples every app shares.
swiftc -parse-as-library -default-isolation MainActor nuphos-ios/Mexerica/CodeDetect/{CodeShapes,JsonShape,MarkupShape,ShellShape,SqlShape,SourceShape,TableShape,CodeDetect,DataNode,Documents,CodeViews}.swift \
  tests/CodeDetectTests.swift -o "$test_dir/code-detect-tests"
"$test_dir/code-detect-tests" ../../packages/code-detect/src/cases.json
# Suites that build against the app alone run in the nuphos-iosTests target (xcodebuild test).
bash tests/analytics.sh
bash tests/social-login.sh
bash tests/auth-session.sh

swiftc -parse-as-library -default-isolation MainActor nuphos-ios/Services/Chat/ComposerDrafts.swift \
  nuphos-ios/Mexerica/ComposerDrafts/DraftPhotos.swift \
  nuphos-ios/Mexerica/ComposerDrafts/KeptDrafts.swift nuphos-ios/Services/Keychain.swift tests/DraftPhotosTests.swift -o "$test_dir/draft-photo-tests"
"$test_dir/draft-photo-tests"

swiftc nuphos-ios/Models/Connector.swift nuphos-ios/Services/Chat/JSONValue.swift nuphos-ios/Models/OnboardingConnectors.swift tests/OnboardingConnectorsTests.swift -o "$test_dir/onboarding-connectors-tests"
"$test_dir/onboarding-connectors-tests" Shared/Localizable.xcstrings
# The Vault card: which card saves to the Vault, the reply, and the devices it is wrapped for (MEP-529).
swiftc -parse-as-library nuphos-ios/Services/Chat/JSONValue.swift nuphos-ios/Mexerica/VaultCard/MexericaVaultCard.swift tests/MexericaVaultCardTests.swift -o "$test_dir/mexerica-vault-card-tests"
"$test_dir/mexerica-vault-card-tests"
python3 -B tests/turn_latency_test.py
swiftc -parse-as-library -default-isolation MainActor nuphos-ios/Services/Chat/JSONValue.swift \
  nuphos-ios/Mexerica/TurnLatency.swift tests/TurnLatencyTests.swift -o "$test_dir/turn-latency-tests"
"$test_dir/turn-latency-tests"
# Messages kept without a connection: the queue on disk, one delivery each, accounts and teams apart, files in parts (MEP-725).
swiftc -parse-as-library -default-isolation MainActor nuphos-ios/Services/Chat/JSONValue.swift nuphos-ios/Mexerica/OfflineSend/OfflineOutbox.swift \
  nuphos-ios/Mexerica/OfflineSend/OfflineSender.swift nuphos-ios/Mexerica/OfflineSend/ResumableUpload.swift tests/MexericaOfflineSendTests.swift -o "$test_dir/mexerica-offline-send-tests"
"$test_dir/mexerica-offline-send-tests"
# Rewind to here: who is offered it, what is asked first, the refusals and Undo (MEP-1851).
swiftc -parse-as-library -default-isolation MainActor tests/support/LinuxLocalized.swift nuphos-ios/Mexerica/Rewind/Rewind.swift tests/RewindTests.swift -o "$test_dir/rewind-tests"
"$test_dir/rewind-tests"
# /compact: what counts as the command, one request at a time and what each answer says (MEP-1981).
swiftc -parse-as-library -default-isolation MainActor tests/support/LinuxLocalized.swift nuphos-ios/Mexerica/Compact/Compact.swift tests/CompactTests.swift -o "$test_dir/compact-tests"
"$test_dir/compact-tests"
# A Bot's failed reply in its chat: the capability and the reasons, with and without it (MEP-430).
swiftc -parse-as-library tests/support/LinuxLocalized.swift nuphos-ios/Mexerica/ReplyFailure/MexericaReplyFailure.swift tests/MexericaReplyFailureTests.swift -o "$test_dir/reply-failure-tests"
"$test_dir/reply-failure-tests"
# The remote's clipboard reaches the phone only while it holds control and asked for a copy (MEP-364).
swiftc -parse-as-library nuphos-ios/Mexerica/RemoteClipboard/MexericaClipboardGate.swift tests/MexericaClipboardGateTests.swift -o "$test_dir/clipboard-gate-tests"
"$test_dir/clipboard-gate-tests"
swiftc -parse-as-library nuphos-ios/Mexerica/RemoteImages.swift nuphos-ios/Mexerica/SvgImage.swift tests/OriginHostGuardTests.swift -o "$test_dir/origin-host-guard-tests"
# Which images the app fetches on its own, and which wait for a tap (MEP-479).
swiftc -parse-as-library nuphos-ios/Mexerica/RemoteImages.swift nuphos-ios/Mexerica/SvgImage.swift nuphos-ios/Mexerica/ExternalImagePolicy.swift \
  nuphos-ios/Services/Chat/MarkdownImages.swift nuphos-ios/Services/Chat/Visualize.swift tests/ExternalImagePolicyTests.swift -o "$test_dir/external-image-policy-tests"
# An artifact's page: the inline visualization's policy first, and only a tapped link leaves (MEP-621).
swiftc -parse-as-library nuphos-ios/Services/Chat/Visualize.swift nuphos-ios/Services/Chat/ArtifactPage.swift tests/ArtifactPageTests.swift -o "$test_dir/artifact-page-tests"
"$test_dir/artifact-page-tests"
# Catalog logos are SVG: what counts as one and the page that draws it (MEP-534).
swiftc -parse-as-library nuphos-ios/Mexerica/SvgImage.swift tests/SvgImageTests.swift -o "$test_dir/svg-image-tests"
"$test_dir/svg-image-tests"
"$test_dir/external-image-policy-tests"
# Connect your AI: which sign-in option and which runtime is a card (MEP-271).
swiftc -parse-as-library nuphos-ios/Mexerica/ConnectAiCards.swift tests/support/LinuxLocalized.swift tests/ConnectAiCardsTests.swift -o "$test_dir/connect-ai-cards-tests"
"$test_dir/connect-ai-cards-tests"
# The live call's pure rules: options, picks, refusals and the relay protocol (MEP-198).
swiftc nuphos-ios/Mexerica/Voice/VoiceCapabilities.swift nuphos-ios/Mexerica/Voice/VoiceKeys.swift nuphos-ios/Mexerica/Voice/LiveCallModel.swift \
  nuphos-ios/Mexerica/Voice/LiveCallProtocol.swift tests/support/LinuxLocalized.swift tests/support/LinuxCoreFoundation.swift tests/LiveCallModelTests.swift -o "$test_dir/live-call-model-tests"
"$test_dir/live-call-model-tests"
# The optional AI check for hidden orders and its warning: the offer, the answers, each refusal and the reasons (MEP-1744).
swiftc -parse-as-library nuphos-ios/Mexerica/OutsideCheck/OutsideCheck.swift nuphos-ios/Mexerica/OutsideSignals/OutsideSignal.swift \
  nuphos-ios/Mexerica/Voice/VoiceCapabilities.swift nuphos-ios/Mexerica/Voice/VoiceKeys.swift nuphos-ios/Services/Chat/JSONValue.swift \
  tests/support/LinuxLocalized.swift tests/support/LinuxCoreFoundation.swift tests/OutsideCheckTests.swift -o "$test_dir/outside-check-tests"
"$test_dir/outside-check-tests"
swiftc -parse-as-library nuphos-ios/Mexerica/Voice/LiveCallProtocol.swift nuphos-ios/Mexerica/Voice/LiveCallInputFrames.swift \
  tests/support/LinuxLocalized.swift tests/support/LinuxCoreFoundation.swift tests/LiveCallInputFramesTests.swift -o "$test_dir/live-call-input-frames-tests"
"$test_dir/live-call-input-frames-tests"
# A call hung up while its place is asked for gives it back before the next call asks (MEP-240).
swiftc -parse-as-library nuphos-ios/Mexerica/Voice/LiveCallPlaces.swift tests/LiveCallPlacesTests.swift -o "$test_dir/live-call-places-tests"
"$test_dir/live-call-places-tests"
# What a person lets Berga do by voice in one call: read strictly, shown while in force, sent only whole (MEP-1179).
swiftc -parse-as-library nuphos-ios/Mexerica/Voice/BergaDriveModel.swift tests/support/LinuxLocalized.swift tests/support/LinuxCoreFoundation.swift \
  tests/BergaDriveModelTests.swift -o "$test_dir/berga-drive-model-tests"
"$test_dir/berga-drive-model-tests"
# What the car shows: Berga first, the Bots within the car's limit, what waits and works, when a yes counts, five voice states and the words of a failed call (MEP-1178).
swiftc -parse-as-library nuphos-ios/Mexerica/CarPlay/CarPlayModel.swift nuphos-ios/Mexerica/CarPlay/CarPlayBoard.swift \
  tests/support/LinuxLocalized.swift tests/CarPlayModelTests.swift -o "$test_dir/carplay-model-tests"
"$test_dir/carplay-model-tests" Shared/Localizable.xcstrings
# The saved places: what counts as an arrival, what it starts, the names said out loud and what the server is told (MEP-1912).
swiftc -parse-as-library nuphos-ios/Mexerica/Places/PlaceBook.swift nuphos-ios/Mexerica/Places/PlaceNoticeRequest.swift tests/PlaceBookTests.swift -o "$test_dir/place-book-tests"
"$test_dir/place-book-tests"
# Automations on the iPhone: what a server's list reads as, what the form sends and the last runs (MEP-1912).
swiftc -parse-as-library nuphos-ios/Mexerica/Places/PlaceBook.swift nuphos-ios/Mexerica/Automations/Automation.swift tests/AutomationTests.swift -o "$test_dir/automation-tests"
"$test_dir/automation-tests"
swiftc -parse-as-library -default-isolation MainActor -D LIVE_CALL_DIAGNOSTICS_TEST \
  nuphos-ios/Mexerica/Voice/LiveCallDiagnostics.swift tests/LiveCallDiagnosticsTests.swift -o "$test_dir/live-call-diagnostics-tests"
"$test_dir/live-call-diagnostics-tests"
swiftc nuphos-ios/Mexerica/Voice/VoiceCapabilities.swift nuphos-ios/Mexerica/Voice/VoiceKeys.swift tests/VoiceCapabilitiesTests.swift -o "$test_dir/voice-capabilities-tests"
swiftc nuphos-ios/Mexerica/Voice/VoiceCapabilities.swift nuphos-ios/Mexerica/Voice/VoiceKeys.swift nuphos-ios/Mexerica/Voice/SpeechVoices.swift tests/SpeechVoicesTests.swift -o "$test_dir/speech-voices-tests"
# Bot voices: the offer, each area's value, views, saves, batches of the Bots shown and undo (MEP-1450).
swiftc -parse-as-library nuphos-ios/Mexerica/Voice/BotVoiceAreas.swift nuphos-ios/Mexerica/Voice/VoiceReserve.swift \
  nuphos-ios/Mexerica/Voice/VoiceCapabilities.swift nuphos-ios/Mexerica/Voice/VoiceKeys.swift \
  tests/support/LinuxLocalized.swift tests/support/LinuxCoreFoundation.swift \
  tests/BotVoiceAreasTests.swift -o "$test_dir/bot-voice-areas-tests"
"$test_dir/bot-voice-areas-tests"
# Optional backup for reading aloud and dictation: the server's offer, the notice, each save and the marks a run sends (MEP-1449).
swiftc -parse-as-library nuphos-ios/Mexerica/Voice/BotVoiceAreas.swift nuphos-ios/Mexerica/Voice/VoiceReserve.swift \
  nuphos-ios/Mexerica/Voice/VoiceCapabilities.swift nuphos-ios/Mexerica/Voice/VoiceKeys.swift nuphos-ios/Mexerica/Voice/VoiceToTextChoice.swift \
  tests/support/LinuxLocalized.swift tests/support/LinuxCoreFoundation.swift \
  tests/VoiceReserveTests.swift -o "$test_dir/voice-reserve-tests"
"$test_dir/voice-reserve-tests"
swiftc nuphos-ios/Mexerica/Voice/VoiceCapabilities.swift nuphos-ios/Mexerica/Voice/VoiceKeys.swift nuphos-ios/Mexerica/Voice/ReadAloudText.swift tests/ReadAloudTextTests.swift -o "$test_dir/read-aloud-text-tests"
swiftc nuphos-ios/Mexerica/Voice/VoiceCapabilities.swift nuphos-ios/Mexerica/Voice/VoiceKeys.swift nuphos-ios/Mexerica/Voice/VoiceToTextChoice.swift tests/VoiceToTextChoiceTests.swift -o "$test_dir/voice-to-text-choice-tests"
"$test_dir/read-aloud-text-tests"
"$test_dir/voice-to-text-choice-tests"
"$test_dir/voice-capabilities-tests"
"$test_dir/speech-voices-tests"
# A call's part in a chat: the mark on a message, Full Access held by a voice request and a request that did not run, with and without the server saying so.
swiftc -parse-as-library nuphos-ios/Services/Chat/JSONValue.swift nuphos-ios/Mexerica/Voice/VoiceMark.swift tests/support/LinuxLocalized.swift tests/VoiceMarkTests.swift -o "$test_dir/voice-mark-tests"
"$test_dir/voice-mark-tests" Shared/Localizable.xcstrings
swiftc -parse-as-library nuphos-ios/Mexerica/Voice/VoiceCapabilities.swift nuphos-ios/Mexerica/Voice/VoiceKeys.swift \
  nuphos-ios/Mexerica/Transcription/TranscriptionCapabilities.swift tests/TranscriptionContractTests.swift -o "$test_dir/transcription-contract-tests"
"$test_dir/transcription-contract-tests"
# The bot's transcription and translation tools, against servers with and without them (MEP-191).
swiftc -parse-as-library -default-isolation MainActor nuphos-ios/Mexerica/Transcription/BotTools.swift tests/BotToolsTests.swift -o "$test_dir/bot-tools-tests"
"$test_dir/bot-tools-tests"
# Whether a Bot may write first, against servers with and without it (MEP-1769).
swiftc -parse-as-library -default-isolation MainActor nuphos-ios/Mexerica/BotInitiative/BotInitiative.swift tests/BotInitiativeTests.swift -o "$test_dir/bot-initiative-tests"
"$test_dir/bot-initiative-tests"
# The team's one notice: what it reads, and what closing it keeps (MEP-1794).
swiftc -parse-as-library -default-isolation MainActor nuphos-ios/Mexerica/TeamNotice/TeamNotice.swift tests/TeamNoticeTests.swift -o "$test_dir/team-notice-tests"
"$test_dir/team-notice-tests"
# Checking one plan's progress once or for seven days (MEP-775).
swiftc -parse-as-library -default-isolation MainActor nuphos-ios/Services/Chat/JSONValue.swift nuphos-ios/Mexerica/PlanStatus/PlanStatus.swift tests/PlanStatusTests.swift -o "$test_dir/plan-status-tests"
"$test_dir/plan-status-tests"
# What an Agent waits on, answered in the chat with it, through a gap in the computer's status (MEP-2780).
swiftc -parse-as-library -default-isolation MainActor nuphos-ios/Services/Chat/JSONValue.swift nuphos-ios/Mexerica/PlanStatus/PlanStatus.swift \
  nuphos-ios/Mexerica/ChatApproval/ChatApproval.swift tests/ChatApprovalTests.swift -o "$test_dir/chat-approval-tests"
"$test_dir/chat-approval-tests"
"$test_dir/origin-host-guard-tests"
swiftc nuphos-ios/Mexerica/SkillPacks/SkillPacksContract.swift tests/SkillPacksContractTests.swift -o "$test_dir/skill-packs-contract-tests"
# The bot's sticker: which reply parts the app draws, and which row they replace (MEP-171).
swiftc -parse-as-library nuphos-ios/Services/Chat/JSONValue.swift nuphos-ios/Mexerica/Reactions/BotSticker.swift tests/BotStickerTests.swift -o "$test_dir/bot-sticker-tests"
"$test_dir/bot-sticker-tests"
# E-mail: its rules, its draft session, its requests and its texts in every language (MEP-1722).
swiftc -parse-as-library -default-isolation MainActor nuphos-ios/Services/Chat/Visualize.swift nuphos-ios/Mexerica/MexericaNoRedirect.swift \
  nuphos-ios/Mexerica/Mail/{MailContract,MailRules,MailAPI,MailDraftSession,MailStore,MailFrame,MailText}.swift \
  tests/MexericaMailTests.swift -o "$test_dir/mexerica-mail-tests"
"$test_dir/mexerica-mail-tests" Shared/Localizable.xcstrings
# The new home's Sessions, Search and Agenda, apart from their views (MEP-413).
swiftc -parse-as-library nuphos-ios/Mexerica/Home/BotSections.swift nuphos-ios/Mexerica/Home/HomeSearch.swift nuphos-ios/Mexerica/Home/AutomationCalendar.swift nuphos-ios/Mexerica/Home/AutomationRule.swift \
  nuphos-ios/Mexerica/Home/MexericaHomeCapabilities.swift tests/support/LinuxLocalized.swift tests/MexericaHomeTests.swift -o "$test_dir/mexerica-home-tests"
"$test_dir/mexerica-home-tests" Shared/Localizable.xcstrings
# Search inside messages: the server's answer, with and without the search, and the way back to an old message (MEP-1743).
swiftc -parse-as-library -default-isolation MainActor nuphos-ios/Services/Chat/JSONValue.swift nuphos-ios/Mexerica/MessageSearch/MessageSearch.swift \
  nuphos-ios/Mexerica/MessageSearch/EarlierTranscript.swift tests/MessageSearchTests.swift -o "$test_dir/message-search-tests"
"$test_dir/message-search-tests"
# A Bot's interview: the server's answers, and trying, judging and adjusting a case (MEP-1793).
swiftc -parse-as-library -default-isolation MainActor nuphos-ios/Services/Chat/JSONValue.swift \
  nuphos-ios/Mexerica/BotInterview/BotInterview.swift tests/BotInterviewTests.swift -o "$test_dir/bot-interview-tests"
"$test_dir/bot-interview-tests"
# What was done without asking and its undo, with and without the server that keeps it (MEP-1707).
swiftc -parse-as-library -default-isolation MainActor nuphos-ios/Services/Chat/JSONValue.swift nuphos-ios/Mexerica/ActAlone/ActAlone.swift \
  nuphos-ios/Mexerica/ActAlone/ActAloneModel.swift tests/ActAloneTests.swift -o "$test_dir/act-alone-tests"
"$test_dir/act-alone-tests"
# A Bot's earlier instructions: the server's answers, with and without them, and restoring one (MEP-1792).
swiftc -parse-as-library -default-isolation MainActor nuphos-ios/Services/Chat/JSONValue.swift \
  nuphos-ios/Mexerica/InstructionVersions/InstructionVersions.swift tests/InstructionVersionsTests.swift -o "$test_dir/instruction-versions-tests"
"$test_dir/instruction-versions-tests"
# Berga on the Bots list: the count, the routes and the answers, with and without the server's Berga (MEP-657).
swiftc -parse-as-library nuphos-ios/Mexerica/Berga/MexericaBerga.swift nuphos-ios/Mexerica/Berga/BergaWaiting.swift tests/MexericaBergaTests.swift -o "$test_dir/mexerica-berga-tests"
"$test_dir/mexerica-berga-tests"
# Berga's notices in the Tower: the answers, what the summary told and an older server (MEP-322).
swiftc -parse-as-library -default-isolation MainActor nuphos-ios/Services/Chat/JSONValue.swift nuphos-ios/Mexerica/Berga/Notices/BergaNotices.swift \
  nuphos-ios/Mexerica/Berga/Notices/BergaNoticesModel.swift tests/BergaNoticesTests.swift -o "$test_dir/berga-notices-tests"
"$test_dir/berga-notices-tests"
# Projects' pure rules: capabilities, names the server accepts, the bodies sent, a project's rows (MEP-500).
swiftc -parse-as-library tests/support/LinuxLocalized.swift nuphos-ios/Mexerica/Projects/MexericaProjects.swift tests/MexericaProjectsTests.swift -o "$test_dir/mexerica-projects-tests"
# Saving a project another person changed meanwhile, against a server with a revision per write, and a check that fails.
swiftc -parse-as-library -default-isolation MainActor tests/support/LinuxLocalized.swift nuphos-ios/Services/Chat/JSONValue.swift \
  nuphos-ios/Mexerica/Projects/{MexericaProjects,MexericaProjectsAPI,MexericaProjectsStore}.swift tests/MexericaProjectsSaveTests.swift -o "$test_dir/mexerica-projects-save-tests"
"$test_dir/mexerica-projects-save-tests"
# A removed person: the app's label, never the server's English name, only for an exact true (MEP-1272).
swiftc -parse-as-library nuphos-ios/Services/Chat/JSONValue.swift nuphos-ios/Mexerica/RemovedPerson/MexericaRemovedPerson.swift tests/support/LinuxLocalized.swift \
  tests/MexericaRemovedPersonTests.swift -o "$test_dir/mexerica-removed-person-tests"
"$test_dir/mexerica-removed-person-tests" Shared/Localizable.xcstrings
# Notify when a reply is ready: only a server announcing the preference shows the switch (MEP-1350).
swiftc -parse-as-library nuphos-ios/Services/Chat/JSONValue.swift nuphos-ios/Mexerica/Notifications/NotifyOnCompletion.swift \
  tests/NotifyOnCompletionTests.swift -o "$test_dir/notify-on-completion-tests"
"$test_dir/notify-on-completion-tests"
# Do not disturb: the server's answer, an older server and a change that was not saved (MEP-1773).
swiftc -parse-as-library -default-isolation MainActor nuphos-ios/Services/Chat/JSONValue.swift nuphos-ios/Mexerica/Notifications/NoticeSilence.swift \
  nuphos-ios/Mexerica/Notifications/NoticeSilenceModel.swift tests/NoticeSilenceTests.swift -o "$test_dir/notice-silence-tests"
"$test_dir/notice-silence-tests"
# Two-factor setup against servers with and without secret storage (MEP-563).
swiftc -parse-as-library nuphos-ios/Mexerica/TwoFactor/MexericaTwoFactorAvailability.swift tests/MexericaTwoFactorAvailabilityTests.swift -o "$test_dir/mexerica-two-factor-availability-tests"
"$test_dir/mexerica-two-factor-availability-tests"
# Swipe actions on Bots rows: defaults, saved values, RTL and unavailable actions (MEP-1354).
swiftc -parse-as-library nuphos-ios/Mexerica/Swipe/ConversationSwipePreference.swift tests/ConversationSwipePreferenceTests.swift -o "$test_dir/conversation-swipe-preference-tests"
swiftc -parse-as-library -default-isolation MainActor tests/support/LinuxLocalized.swift \
  BotAvatars/MexericaClock.swift nuphos-ios/Mexerica/ClockFormat/ClockPreference.swift nuphos-ios/Mexerica/ClockFormat/Snooze.swift \
  tests/ClockFormatTests.swift -o "$test_dir/clock-format-tests"
"$test_dir/clock-format-tests"
swiftc -parse-as-library nuphos-ios/Mexerica/NextPrompt/NextPrompt.swift nuphos-ios/Mexerica/NextPrompt/NextPromptPreference.swift tests/NextPromptTests.swift -o "$test_dir/next-prompt-tests"
swiftc -parse-as-library nuphos-ios/Mexerica/NextPrompt/ReplySuggestions.swift tests/ReplySuggestionsTests.swift -o "$test_dir/reply-suggestions-tests"
"$test_dir/reply-suggestions-tests"
"$test_dir/next-prompt-tests"
# Approve automatically by default only on a server that announces the destructive command check (MEP-1429).
swiftc -parse-as-library nuphos-ios/Mexerica/ApprovalDefault/ApprovalDefault.swift nuphos-ios/Mexerica/ApprovalDefault/ApprovalDefaultModel.swift \
  tests/ApprovalDefaultTests.swift -o "$test_dir/approval-default-tests"
"$test_dir/approval-default-tests" ../..
"$test_dir/conversation-swipe-preference-tests"
"$test_dir/mexerica-projects-tests"
"$test_dir/skill-packs-contract-tests"
# The Mexerica Plugins card's logic, apart from its SwiftUI view (MEP-159).
swiftc -parse-as-library -default-isolation MainActor nuphos-ios/Services/Chat/JSONValue.swift nuphos-ios/Services/NuphosAPIBase.swift nuphos-ios/Views/OnboardingLanguage.swift \
  nuphos-ios/Mexerica/MexericaChatConnect.swift tests/support/LinuxLocalized.swift tests/MexericaChatConnectTests.swift -o "$test_dir/mexerica-chat-connect-tests"
# The settings card's logic, apart from its SwiftUI view (MEP-141).
swiftc -parse-as-library -default-isolation MainActor nuphos-ios/Services/Chat/JSONValue.swift nuphos-ios/Services/NuphosAPIBase.swift nuphos-ios/Views/OnboardingLanguage.swift \
  nuphos-ios/Mexerica/MexericaChatSettings.swift nuphos-ios/Mexerica/MexericaToolLabels.swift tests/support/LinuxLocalized.swift tests/MexericaChatSettingsTests.swift -o "$test_dir/mexerica-chat-settings-tests"
"$test_dir/mexerica-chat-settings-tests"
# The Connectors page's catalog: connections with their names, the services to add, the sign-in (MEP-79).
swiftc -parse-as-library -default-isolation MainActor nuphos-ios/Services/Chat/JSONValue.swift nuphos-ios/Services/NuphosAPIBase.swift nuphos-ios/Views/OnboardingLanguage.swift \
  nuphos-ios/Mexerica/MexericaChatConnect.swift nuphos-ios/Mexerica/MexericaCatalog.swift tests/support/LinuxLocalized.swift \
  tests/MexericaCatalogTests.swift -o "$test_dir/mexerica-catalog-tests"
"$test_dir/mexerica-catalog-tests"
# The platform catalog on the Connectors page: the capability first, all-or-nothing, one card per identity, plain refusals (MEP-1586).
swiftc -parse-as-library -default-isolation MainActor nuphos-ios/Services/Chat/JSONValue.swift nuphos-ios/Services/NuphosAPIBase.swift nuphos-ios/Views/OnboardingLanguage.swift \
  nuphos-ios/Mexerica/MexericaPlatformCatalog.swift tests/support/LinuxLocalized.swift tests/MexericaPlatformCatalogTests.swift -o "$test_dir/mexerica-platform-catalog-tests"
"$test_dir/mexerica-platform-catalog-tests"
"$test_dir/mexerica-chat-connect-tests"
# The catalog inside the Connectors list: places, one card per service, our words, one search (MEP-280).
swiftc -parse-as-library -default-isolation MainActor nuphos-ios/Services/Chat/JSONValue.swift nuphos-ios/Services/NuphosAPIBase.swift nuphos-ios/Views/OnboardingLanguage.swift \
  nuphos-ios/Models/Connector.swift nuphos-ios/Mexerica/MexericaChatConnect.swift nuphos-ios/Mexerica/MexericaCatalog.swift \
  nuphos-ios/Mexerica/MexericaCatalogGrid.swift nuphos-ios/Mexerica/OfficialMcp/MexericaOfficialMcp.swift tests/support/LinuxLocalized.swift tests/MexericaCatalogGridTests.swift -o "$test_dir/mexerica-catalog-grid-tests"
"$test_dir/mexerica-catalog-grid-tests" nuphos-ios/Mexerica/MexericaCatalogGrid.swift Shared/Localizable.xcstrings
# Every catalog connection row shows its card's logo: by slug, one query per service, the native logo first.
swiftc -parse-as-library -default-isolation MainActor nuphos-ios/Services/Chat/JSONValue.swift nuphos-ios/Services/NuphosAPIBase.swift nuphos-ios/Views/OnboardingLanguage.swift \
  nuphos-ios/Models/Connector.swift nuphos-ios/Mexerica/MexericaChatConnect.swift nuphos-ios/Mexerica/MexericaCatalog.swift \
  nuphos-ios/Mexerica/MexericaCatalogGrid.swift nuphos-ios/Mexerica/OfficialMcp/MexericaOfficialMcp.swift nuphos-ios/Mexerica/MexericaCatalogLogos.swift \
  tests/support/LinuxLocalized.swift \
  tests/MexericaCatalogLogosTests.swift -o "$test_dir/mexerica-catalog-logos-tests"
"$test_dir/mexerica-catalog-logos-tests"
# Every AI, connector and storage service has its brand's icon, and one of ours by kind behind it.
swiftc -parse-as-library -default-isolation MainActor nuphos-ios/Models/Connector.swift nuphos-ios/Services/Chat/JSONValue.swift nuphos-ios/Mexerica/ConnectAiCards.swift \
  nuphos-ios/Mexerica/OfficialMcp/MexericaOfficialMcp.swift nuphos-ios/Mexerica/ServiceMark/ServiceMarks.swift BotAvatars/BotAvatars.swift BotAvatars/MexeriquinhaCatalog.swift \
  tests/support/LinuxLocalized.swift tests/ServiceMarksTests.swift -o "$test_dir/service-marks-tests"
"$test_dir/service-marks-tests"
# The official MCP sign-ins: the six cards, the server's list, the broad permission, the return and disconnecting (MEP-1032).
swiftc -parse-as-library -default-isolation MainActor nuphos-ios/Services/Chat/JSONValue.swift nuphos-ios/Mexerica/OfficialMcp/MexericaOfficialMcp.swift \
  nuphos-ios/Mexerica/OfficialMcp/MexericaOfficialMcpModel.swift tests/support/LinuxLocalized.swift tests/MexericaOfficialMcpTests.swift -o "$test_dir/mexerica-official-mcp-tests"
"$test_dir/mexerica-official-mcp-tests" Shared/Localizable.xcstrings nuphos-ios/Mexerica/OfficialMcp/MexericaOfficialMcp.swift \
  nuphos-ios/Mexerica/OfficialMcp/MexericaOfficialMcpViews.swift
# Team connections and requests to share, against servers with and without each announcement (MEP-96).
swiftc -parse-as-library -default-isolation MainActor nuphos-ios/Services/Chat/JSONValue.swift nuphos-ios/Services/NuphosAPIBase.swift nuphos-ios/Views/OnboardingLanguage.swift \
  nuphos-ios/Mexerica/MexericaChatConnect.swift nuphos-ios/Mexerica/MexericaCatalog.swift nuphos-ios/Mexerica/MexericaTeam.swift \
  tests/support/LinuxLocalized.swift tests/MexericaTeamTests.swift -o "$test_dir/mexerica-team-tests"
"$test_dir/mexerica-team-tests"
# Account → Authentication: the sign-in methods list against servers with and without account links and removal (MEP-398).
swiftc -parse-as-library -default-isolation MainActor nuphos-ios/Services/Chat/JSONValue.swift nuphos-ios/Services/NuphosAPIBase.swift nuphos-ios/Views/OnboardingLanguage.swift \
  nuphos-ios/Mexerica/Authentication/MexericaSignInMethods.swift tests/support/LinuxLocalized.swift \
  tests/MexericaSignInMethodsTests.swift -o "$test_dir/mexerica-sign-in-methods-tests"
"$test_dir/mexerica-sign-in-methods-tests"
# Calls that carry a secret refuse redirects, against a local server (MEP-159).
swiftc -parse-as-library -default-isolation MainActor nuphos-ios/Mexerica/MexericaNoRedirect.swift tests/MexericaNoRedirectTests.swift \
  -o "$test_dir/mexerica-no-redirect-tests"
"$test_dir/mexerica-no-redirect-tests"
# A Bot's files: what the app reads of the server and what it refuses (MEP-180).
swiftc -parse-as-library -default-isolation MainActor nuphos-ios/Mexerica/MexericaNoRedirect.swift nuphos-ios/Mexerica/BotFiles/BotStorage.swift \
  nuphos-ios/Mexerica/BotFiles/BotStorageAPI.swift tests/BotStorageTests.swift -o "$test_dir/bot-storage-tests"
"$test_dir/bot-storage-tests" nuphos-ios/Mexerica/BotFiles/*.swift
# Where a person's files go, a Bot's own copies and a computer that is off, both ways (MEP-180 S6, S10, S11).
swiftc -parse-as-library -default-isolation MainActor nuphos-ios/Mexerica/MexericaNoRedirect.swift nuphos-ios/Mexerica/BotFiles/BotStorage.swift \
  nuphos-ios/Mexerica/BotFiles/BotStorageAPI.swift nuphos-ios/Mexerica/BotFiles/StoragePlaces.swift tests/StoragePlacesTests.swift \
  -o "$test_dir/storage-places-tests"
"$test_dir/storage-places-tests"
# Connecting a bucket of the person's own and sending a file to a Bot's folder, both ways (MEP-1270).
swiftc -parse-as-library -default-isolation MainActor nuphos-ios/Mexerica/MexericaNoRedirect.swift nuphos-ios/Mexerica/BotFiles/BotStorage.swift \
  nuphos-ios/Mexerica/BotFiles/BotStorageAPI.swift nuphos-ios/Mexerica/BotFiles/StoragePlaces.swift nuphos-ios/Mexerica/BotFiles/MyStorage.swift \
  tests/MyStorageTests.swift -o "$test_dir/my-storage-tests"
# The pages a person published: the list, the links taken, the changes sent and the refusals.
swiftc -parse-as-library -default-isolation MainActor nuphos-ios/Mexerica/MexericaNoRedirect.swift nuphos-ios/Mexerica/BotFiles/BotStorage.swift \
  nuphos-ios/Mexerica/BotFiles/BotStorageAPI.swift nuphos-ios/Mexerica/BotFiles/StoragePlaces.swift nuphos-ios/Mexerica/BotFiles/MyStorage.swift \
  nuphos-ios/Mexerica/Home/HomeSearch.swift nuphos-ios/Mexerica/Pages/MyPages.swift tests/MyPagesTests.swift -o "$test_dir/my-pages-tests"
"$test_dir/my-pages-tests"
# Folders of a Bot's files, and renaming and moving what is in them, both ways (MEP-1805).
swiftc -parse-as-library -default-isolation MainActor nuphos-ios/Mexerica/MexericaNoRedirect.swift nuphos-ios/Mexerica/BotFiles/BotStorage.swift \
  nuphos-ios/Mexerica/BotFiles/BotStorageAPI.swift nuphos-ios/Mexerica/BotFiles/StoragePlaces.swift nuphos-ios/Mexerica/BotFiles/MyStorage.swift \
  nuphos-ios/Mexerica/BotFiles/BotFolders.swift nuphos-ios/Mexerica/Drive/DriveContract.swift tests/BotFoldersTests.swift -o "$test_dir/bot-folders-tests"
"$test_dir/bot-folders-tests"
# The personal and team Drive: its folders, documents and routes, both ways (MEP-1833).
swiftc -parse-as-library -default-isolation MainActor nuphos-ios/Mexerica/MexericaNoRedirect.swift nuphos-ios/Mexerica/BotFiles/BotStorage.swift \
  nuphos-ios/Mexerica/BotFiles/BotStorageAPI.swift nuphos-ios/Mexerica/BotFiles/StoragePlaces.swift nuphos-ios/Mexerica/BotFiles/MyStorage.swift \
  nuphos-ios/Mexerica/BotFiles/BotFolders.swift nuphos-ios/Mexerica/Drive/DriveContract.swift \
  nuphos-ios/Mexerica/Drive/DriveFolderNames.swift nuphos-ios/Mexerica/Drive/DriveItem.swift nuphos-ios/Mexerica/Drive/DriveLink.swift \
  Shared/SessionLink.swift tests/DriveTests.swift -o "$test_dir/drive-tests"
"$test_dir/drive-tests"
"$test_dir/my-storage-tests"
# Saving a note or a contact whose earlier answer was lost.
swiftc -parse-as-library -default-isolation MainActor tests/support/LinuxLocalized.swift nuphos-ios/Mexerica/Notes/MexericaNotesAPI.swift \
  nuphos-ios/Mexerica/Notes/MexericaNotesStore.swift nuphos-ios/Mexerica/People/MexericaPeopleAPI.swift nuphos-ios/Mexerica/People/MexericaPeopleStore.swift \
  tests/MexericaPersonalSaveTests.swift -o "$test_dir/personal-save-tests"
"$test_dir/personal-save-tests"
# The iPhone's side of the device apps contract, both ways (MEP-194).
swiftc -parse-as-library -default-isolation MainActor nuphos-ios/Mexerica/DeviceApps/MexericaDeviceAppsWire.swift \
  nuphos-ios/Mexerica/DeviceApps/MexericaDeviceAppsModel.swift \
  nuphos-ios/Mexerica/DeviceApps/MexericaDeviceAppsRules.swift \
  tests/MexericaDeviceAppsTests.swift -o "$test_dir/mexerica-device-apps-tests"
"$test_dir/mexerica-device-apps-tests"
# A bot's WhatsApp screen, against servers with and without WhatsApp, turnRefusal, transcription and contacts (MEP-174).
swiftc -parse-as-library -default-isolation MainActor nuphos-ios/Services/Chat/JSONValue.swift \
  nuphos-ios/Mexerica/WhatsApp/MexericaWhatsappWire.swift nuphos-ios/Mexerica/WhatsApp/MexericaWhatsappText.swift \
  nuphos-ios/Mexerica/WhatsApp/MexericaWhatsappModel.swift \
  nuphos-ios/Mexerica/WhatsApp/MexericaWhatsappContacts.swift tests/support/LinuxLocalized.swift \
  tests/support/MexericaWhatsappFakes.swift tests/MexericaWhatsappTests.swift -o "$test_dir/mexerica-whatsapp-tests"
"$test_dir/mexerica-whatsapp-tests"
# A turn that stopped by itself: the contract, and one conversation's or chat's cards against servers with and without it (MEP-1787).
swiftc -parse-as-library -default-isolation MainActor nuphos-ios/Services/Chat/JSONValue.swift tests/support/LinuxLocalized.swift \
  nuphos-ios/Mexerica/TurnPause/TurnPause.swift nuphos-ios/Mexerica/TurnPause/TurnPauses.swift tests/TurnPauseTests.swift \
  -o "$test_dir/turn-pause-tests"
"$test_dir/turn-pause-tests" tests/fixtures/turn-pause-responses.json Shared/Localizable.xcstrings
swiftc -parse-as-library ShareSupport/ShareSendGate.swift tests/ShareSendGateTests.swift -o "$test_dir/share-send-gate-tests"
"$test_dir/share-send-gate-tests"
# Conversations with no computer: the chats under a card, the full prompt only over an empty list.
swiftc -parse-as-library nuphos-ios/Mexerica/Home/ConversationsScreen.swift tests/ConversationsScreenTests.swift -o "$test_dir/conversations-screen-tests"
"$test_dir/conversations-screen-tests"
# The role words, row for row and word for word Desktop's (#6839).
swiftc nuphos-ios/Models/TeamRoleCapabilities.swift tests/TeamRoleCapabilitiesTests.swift -o "$test_dir/team-role-capabilities-tests"
"$test_dir/team-role-capabilities-tests" ../desktop/src Shared/Localizable.xcstrings
swiftc tests/StringCatalogTests.swift -o "$test_dir/string-catalog-tests"
"$test_dir/string-catalog-tests" Shared/Localizable.xcstrings
"$test_dir/string-catalog-tests" nuphos-ios/InfoPlist.xcstrings
# A chat's real read builds against UIKit: as Mac Catalyst, it runs here without a simulator.
macos_sdk=$(xcrun --sdk macosx --show-sdk-path)
chat_sources=(
  BotAvatars/BotAvatars.swift BotAvatars/MexeriquinhaCatalog.swift \
  nuphos-ios/Services/Chat/ThreadReference.swift \
  nuphos-ios/Services/ImageAttachment.swift \
  nuphos-ios/Services/PastedFile.swift \
  nuphos-ios/Services/Chat/JSONValue.swift \
  nuphos-ios/Services/Chat/RuntimeObservation.swift \
  nuphos-ios/Services/Chat/ConversationUnread.swift \
  nuphos-ios/Services/Chat/ChatModels.swift \
  nuphos-ios/Mexerica/OutsideSignals/OutsideSignal.swift \
  nuphos-ios/Mexerica/RemovedPerson/MexericaRemovedPerson.swift nuphos-ios/Mexerica/RemovedPerson/MexericaRemovedAvatar.swift \
  nuphos-ios/Mexerica/MexericaChatSettings.swift \
  nuphos-ios/Mexerica/MexericaToolLabels.swift \
  nuphos-ios/Services/Chat/MessageReactions.swift \
  nuphos-ios/Services/NuphosAPIBase.swift \
  nuphos-ios/Views/OnboardingLanguage.swift \
  nuphos-ios/Services/Chat/ToolRuns.swift \
  nuphos-ios/Mexerica/ActAlone/ActAlone.swift nuphos-ios/Mexerica/ActAlone/ActedPart.swift \
  nuphos-ios/Mexerica/ChatUI/UICatalog.swift nuphos-ios/Mexerica/ChatUI/UIBlock.swift nuphos-ios/Mexerica/ChatUI/ReplyCards.swift \
  Shared/SessionLink.swift \
  nuphos-ios/Models/Channel.swift \
  nuphos-ios/Views/Home/SessionMention.swift \
  nuphos-ios/Mexerica/ReplyFailure/MexericaReplyFailure.swift nuphos-ios/Mexerica/ReplyFailure/ReplyFailureOffers.swift \
  nuphos-ios/Mexerica/Voice/VoiceMark.swift nuphos-ios/Mexerica/Voice/VoiceMarkViews.swift \
  nuphos-ios/Models/EntityRef.swift \
  nuphos-ios/Views/Home/ChatTime.swift \
  BotAvatars/MexericaClock.swift \
  nuphos-ios/Mexerica/ClockFormat/ClockPreference.swift \
  nuphos-ios/Mexerica/ClockFormat/Snooze.swift \
  nuphos-ios/Services/Chat/TransferDownloads.swift \
  nuphos-ios/Services/Chat/MarkdownImages.swift \
  nuphos-ios/Services/Chat/Visualize.swift \
  nuphos-ios/Models/AgentConversation.swift \
  nuphos-ios/Mexerica/Rewind/Rewind.swift nuphos-ios/Mexerica/Rewind/RewindAPI.swift \
  nuphos-ios/Mexerica/QuestionExplain/QuestionExplanation.swift nuphos-ios/Mexerica/QuestionExplain/QuestionExplainAPI.swift \
  nuphos-ios/Mexerica/ApprovalExplain/ApprovalExplanation.swift \
  nuphos-ios/Mexerica/NextPrompt/NextPrompt.swift \
  nuphos-ios/Services/ConversationNesting.swift \
  nuphos-ios/Services/Chat/BotQuestions.swift \
  nuphos-ios/Models/CredentialCatalog.swift \
  nuphos-ios/Models/Connector.swift \
  nuphos-ios/Models/OnboardingConnectors.swift \
  nuphos-ios/Models/AgentRuntime.swift \
  nuphos-ios/Mexerica/RuntimeEngine.swift \
  nuphos-ios/Models/SelectorBox.swift \
  nuphos-ios/Models/NuphosUser.swift \
  nuphos-ios/Models/Team.swift \
  nuphos-ios/Services/SignInSessions.swift \
  nuphos-ios/Services/NuphosAPI.swift \
  nuphos-ios/Mexerica/TaskCompletionAPI.swift \
  nuphos-ios/Services/WorkspaceAPI.swift \
  nuphos-ios/Mexerica/OfflineSend/OfflineOutbox.swift nuphos-ios/Mexerica/OfflineSend/OfflineSender.swift \
  nuphos-ios/Mexerica/OfflineSend/ResumableUpload.swift nuphos-ios/Mexerica/OfflineSend/MexericaOfflineSend.swift \
  nuphos-ios/Services/Chat/OpenQuestions.swift \
  nuphos-ios/Services/BotFaces.swift \
  nuphos-ios/Mexerica/Notifications/NotifyOnCompletion.swift \
  nuphos-ios/Services/Chat/AgentChatAPI.swift \
  nuphos-ios/Models/SessionAccess.swift \
  nuphos-ios/Services/LaunchCache.swift nuphos-ios/Mexerica/KeptChats/KeptChats.swift \
  nuphos-ios/Views/Home/ComposerAttachment.swift \
  nuphos-ios/Views/Chat/VideoFrame.swift \
  nuphos-ios/Services/Chat/TransferFiles.swift \
  nuphos-ios/Mexerica/RemoteImages.swift nuphos-ios/Mexerica/SvgImage.swift \
  nuphos-ios/Services/AccountAPI.swift \
  nuphos-ios/Models/TeamMember.swift \
  nuphos-ios/Models/TeamRoster.swift \
  nuphos-ios/Services/NuphosAPI+Members.swift \
  nuphos-ios/Services/StepUp.swift \
  nuphos-ios/Views/Home/LucideIcon.swift \
  Shared/Theme.swift \
  nuphos-ios/Services/Passkeys.swift \
  nuphos-ios/Mexerica/MexericaPasskeys.swift \
  nuphos-ios/Mexerica/MexericaQueueAPI.swift \
  nuphos-ios/Mexerica/TurnPause/TurnPause.swift nuphos-ios/Mexerica/TurnPause/TurnPauses.swift nuphos-ios/Mexerica/TurnPause/TurnPauseAPI.swift \
  nuphos-ios/Mexerica/Reactions/MexericaReactionCapabilities.swift \
  nuphos-ios/Mexerica/Reactions/ReactionsAPI.swift \
  nuphos-ios/Services/Chat/SSEClient.swift \
  ShareSupport/SubmissionAdmission.swift \
  ShareSupport/SharedShareSession.swift \
  nuphos-ios/Services/BotShareSuggestions.swift \
  nuphos-ios/Mexerica/MessageSearch/MessageSearch.swift nuphos-ios/Mexerica/MessageSearch/EarlierTranscript.swift \
  nuphos-ios/Mexerica/ListChanges/ListChanges.swift \
  nuphos-ios/Mexerica/PlanStatus/PlanStatus.swift nuphos-ios/Mexerica/PlanStatus/PlanStatusAPI.swift \
  nuphos-ios/Mexerica/ChatApproval/ChatApproval.swift nuphos-ios/Mexerica/ChatApproval/ChatApprovalAPI.swift \
  nuphos-ios/Services/Chat/ChannelSession.swift)
# A Bot the share sheet suggests, and a chat the share extension posts to (#5732).
for chat_test in BotShareSuggestionTests CancelledLoadTests MexericaProjectChatTests ChannelOpenTests ChannelPosterTests ChannelPushTests ChannelWakeTests CutApprovalTests ExpiredFilesTests HeldFilesTests MexericaQueueTests MexericaReactionsTests QueueHoldTests RewindChatTests RemovedSenderTests SentCopiesTests StaleLinksTests TaskCompletionTests TeamInvitationTests UploadProgressTests; do
  swiftc -target arm64-apple-ios18.0-macabi -sdk "$macos_sdk" -Fsystem "$macos_sdk/System/iOSSupport/System/Library/Frameworks" \
    -I "$macos_sdk/System/iOSSupport/usr/lib/swift" -L "$macos_sdk/System/iOSSupport/usr/lib/swift" -parse-as-library -default-isolation MainActor \
    "${chat_sources[@]}" "tests/$chat_test.swift" -o "$test_dir/$chat_test"
  "$test_dir/$chat_test"
done

# Only `~~` strikes through: which tildes are escaped before parsing, apart from the views (MEP-1715).
swiftc -parse-as-library BotAvatars/SingleTilde.swift tests/SingleTildeEscapeTests.swift -o "$test_dir/single-tilde-escape-tests"
"$test_dir/single-tilde-escape-tests"
swiftc BotAvatars/BotWidgetSnapshot.swift BotAvatars/SingleTilde.swift tests/BotWidgetSnapshotTests.swift -o "$test_dir/bot-widget-snapshot-tests"
swiftc BotAvatars/BotWidgetLockSummary.swift tests/BotWidgetLockSummaryTests.swift -o "$test_dir/bot-widget-lock-summary-tests"
"$test_dir/bot-widget-lock-summary-tests"
"$test_dir/bot-widget-snapshot-tests"
# The widget lists the Bots itself, so a force-quit app cannot leave it stale (#6057).
swiftc BotAvatars/BotWidgetSnapshot.swift BotAvatars/SingleTilde.swift NuphosWidgets/BotWidgetFeed.swift ShareSupport/SharedShareSession.swift tests/BotWidgetFeedTests.swift -o "$test_dir/bot-widget-feed-tests"
"$test_dir/bot-widget-feed-tests"
# Its rows decide a Bot, its chat and a question as AgentConversation does.
swiftc -target arm64-apple-ios18.0-macabi -sdk "$macos_sdk" -Fsystem "$macos_sdk/System/iOSSupport/System/Library/Frameworks" \
  -I "$macos_sdk/System/iOSSupport/usr/lib/swift" -L "$macos_sdk/System/iOSSupport/usr/lib/swift" -parse-as-library -default-isolation MainActor \
  "${chat_sources[@]}" BotAvatars/BotWidgetSnapshot.swift BotAvatars/SingleTilde.swift NuphosWidgets/BotWidgetFeed.swift tests/BotWidgetFeedParityTests.swift -o "$test_dir/bot-widget-feed-parity-tests"
"$test_dir/bot-widget-feed-parity-tests"
# Managing a team: each change's route and body, the 204 answers, and the refusal codes (#6502).
swiftc -target arm64-apple-ios18.0-macabi -sdk "$macos_sdk" -Fsystem "$macos_sdk/System/iOSSupport/System/Library/Frameworks" \
  -I "$macos_sdk/System/iOSSupport/usr/lib/swift" -L "$macos_sdk/System/iOSSupport/usr/lib/swift" -parse-as-library -default-isolation MainActor \
  "${chat_sources[@]}" tests/TeamMembersTests.swift -o "$test_dir/team-members-tests"
"$test_dir/team-members-tests"

# The share sheet suggesting only the listed Bots (#5840), the store and the session it keeps (#3525), a kept chat the list shows changed (#5791), the runtimes it reloads, a chat moved between them (#4214), a run over that the conversation still names (#5248), the archived read Retry repeats (#5470), a model picked during a reply that outlives the app (#5613), the pins a cold start shows before the favorites are read, a pinned Bot whose Task's only question is snoozed (#6646), a queued message taken back that a read in flight must not bring back, a team that removed this account, which the store leaves (#6813), a send kept on the device when its connection drops (MEP-725), and what a chat waits for before its messages, with what they name. Analytics and AuthSession are stand-ins in the tests.
for store_test in BotShareListingTests ChannelListCatchUpTests ChatReopenTests RuntimeReloadTests RuntimeMoveTests EndedRunTests RuntimePollTests ListChangesTests ArchivedRetryTests PendingModelTests LaunchPinsTests PinStateSnoozeTests QueueTakeBackTests RemovedTeamTests TurnPauseLiveTests VoiceMarkRowsTests OfflineSendChatTests RewindSessionTests ReplyFailureOffersTests; do
swiftc -target arm64-apple-ios18.0-macabi -sdk "$macos_sdk" -Fsystem "$macos_sdk/System/iOSSupport/System/Library/Frameworks" \
  -I "$macos_sdk/System/iOSSupport/usr/lib/swift" -L "$macos_sdk/System/iOSSupport/usr/lib/swift" -parse-as-library -default-isolation MainActor \
  "${chat_sources[@]}" \
  BotAvatars/BotWidgetSnapshot.swift BotAvatars/SingleTilde.swift \
  nuphos-ios/Services/AgentStore.swift nuphos-ios/Mexerica/ListChanges/ListsBusy.swift nuphos-ios/Mexerica/Home/BotJobState.swift \
  nuphos-ios/Mexerica/ApprovalDefault/ApprovalDefault.swift nuphos-ios/Mexerica/ApprovalDefault/ApprovalDefaultModel.swift \
  nuphos-ios/Services/UIEventLog.swift nuphos-ios/Mexerica/TurnLatency.swift \
  nuphos-ios/Services/Chat/ChatSession.swift nuphos-ios/Mexerica/OfflineSend/ChatSession+OfflineSend.swift \
  nuphos-ios/Mexerica/NextPrompt/NextPromptAPI.swift \
  nuphos-ios/Mexerica/MexericaChatQueue.swift \
  nuphos-ios/Services/Chat/UIStreamReducer.swift \
  nuphos-ios/Services/Chat/RuntimeTranscript.swift \
  nuphos-ios/Services/Chat/ResumeFallback.swift \
  nuphos-ios/Services/Chat/StreamBacklog.swift \
  nuphos-ios/Services/Chat/DockDestination.swift \
  nuphos-ios/Services/Chat/BrowserTabs.swift \
  nuphos-ios/Services/Chat/AnsweredQuestion.swift \
  nuphos-ios/Services/Desktop/*.swift \
  nuphos-ios/Mexerica/RemoteClipboard/MexericaClipboardGate.swift \
  nuphos-ios/Services/Terminal/TerminalSession.swift \
  nuphos-ios/Views/Chat/ChatRow.swift \
  nuphos-ios/Views/Chat/ShareSessionSheet.swift \
  nuphos-ios/Views/Components/AvatarView.swift \
  nuphos-ios/Views/Home/HomePage.swift \
  nuphos-ios/Views/Home/NewBox.swift \
  "tests/$store_test.swift" -o "$test_dir/$store_test"
"$test_dir/$store_test"
done
