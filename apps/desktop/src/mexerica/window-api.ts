// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { LocalRuntimeState } from '../api/device-types'
import type { AdminOp } from './admin/contract'
import type { BergaOperation, BergaResponse } from './berga/contract'
import type { BotTools, BotToolsOffer } from './bot-tools/client'
import type { ChatConnectAnswer, ChatConnectAnswered } from './chat-connect/contract'
import type {
  ChatSettingsCapabilities,
  ChatSettingsDecision,
  SettingProposal,
} from './chat-settings/contract'
import type {
  CatalogCapabilities,
  CatalogConnection,
  CatalogConnectionResult,
  CatalogPage,
  CatalogProject,
  CatalogWaitingChoice,
} from './composio/contract'
import type { ShareRequest, TeamConnection } from './composio/team-contract'
import type { ConnectionChecksApi } from './connect-ai/checks'
import type { ConnectAiLink } from './connect-ai/links'
import type {
  ConnectionNameTarget,
  ConnectionRenameChange,
  NamedConnection,
} from './connection-names'
import type { ConnectionPolicies, ConnectionPolicyChange } from './connection-policy-contract'
import type {
  DeviceAppAccess,
  DeviceAppDecision,
  DeviceAppGrant,
  DeviceAppId,
  DeviceAppsCapabilities,
  DeviceDestinationApp,
  DeviceDestinations,
  ThisMac,
} from './device-apps/contract'
import type { EngineApi } from './engine/contract'
import type { StorageWindowApi } from './files/window-api'
import type { AttachmentReference, AttachmentUpload } from './files/attachment-upload'
import type { OutboxCommand, OutboxLocation, OutboxReply } from './files/offline-outbox'
import type { GmailAccounts, GmailChange } from './gmail-contract'
import type { AccountSocialLinks, GoogleLinkStatus } from './google-link'
import type { HomeOperation, HomeResponse } from './home/contract'
import type { CenterCommand, CenterResult } from './memory-center/contract'
import type { MethodCommand, MethodResult } from './methods/contract'
import type { PluginOp, Snapshot } from './plugins/contract'
import type { ProjectCommand, ProjectResult, RecallMode } from './project-memory/contract'
import type { ProjectOperation, ProjectResponse } from './projects/contract'
import type { QueueCapabilities } from './queue/contract'
import type { BotReactionsPreference, ReactionCapabilities } from './reactions/contract'
import type { SealedWindowApi } from './sealed-window-api'
import type {
  SkillPack,
  SkillPackPreview,
  SkillPackScope,
  SkillPackUpdate,
} from './skill-packs/contract'
import type { PlanRequest } from './task-plan/contract'
import type { VoiceCapabilities, VoiceKey, VoiceProvider } from './voice/contract'
import type { RealtimeOptions } from './voice/realtime-contract'
import type { RelayAppMessage, RelayCallRequest, RelayEvent } from './voice/relay-contract'
import type { SavedKey } from './voice/saved-keys'
import type { SpeechChoice, SpeechVoiceOffer } from './voice/speech-voices'
import type {
  TranscriptionCapabilities,
  TranscriptionProvider,
  TranscriptionUsage,
} from './voice/transcription'
import type { WhatsappOp, WhatsappResult } from './whatsapp/client'
import type { PairingEvent, WhatsappCapabilities } from './whatsapp/contract'

/** One event of a bot's pairing stream, as the main process passes it on. */
export type WhatsappPairingMessage = { botId: string; event: PairingEvent }

/** The bridge calls Mexerica adds to the Desktop window API. */
export type MexericaWindowApi = SealedWindowApi & StorageWindowApi & MexericaBridge

type VoiceBridge = import('./voice/relay-contract').GeminiBotApi
type AiBridge = EngineApi & ConnectionChecksApi & VoiceBridge
type MexericaBridge = AiBridge & {
  mexericaAttachmentScope(userId: string): Promise<string>
  mexericaOfflineOutbox(
    location: OutboxLocation,
    command: OutboxCommand,
    scope: string,
  ): Promise<OutboxReply>
  mexericaUploadAttachment(request: AttachmentUpload): Promise<AttachmentReference>
  mexericaCancelAttachment(id: string): Promise<void>
  onMexericaAttachmentProgress(cb: (payload: unknown) => void): () => void
  memoryCenter<C extends CenterCommand>(teamId: string, cmd: C): Promise<CenterResult<C>>
  memoryMethods(teamId: string, cmd: MethodCommand): Promise<MethodResult>
  projectMemory(teamId: string, cmd: ProjectCommand): Promise<ProjectResult>
  personalRecall(
    teamId: string,
    id: string,
    mode: RecallMode,
  ): Promise<{ ok: true; recallMode: RecallMode }>
  atlasGmailAccounts(teamId: string, botId?: string): Promise<GmailAccounts | null>
  atlasWriteGmailAccount(teamId: string, change: GmailChange): Promise<void>
  atlasConnectionPolicies(teamId: string, botId: string): Promise<ConnectionPolicies | null>
  atlasWriteConnectionPolicy(teamId: string, change: ConnectionPolicyChange): Promise<void>
  atlasGoogleLinkStatus(): Promise<GoogleLinkStatus>
  atlasConnectGoogle(): Promise<void>
  atlasDisconnectGoogle(): Promise<GoogleLinkStatus>
  mexericaAccountSocialLinks(): Promise<AccountSocialLinks | null>
  mexericaConnectAccountSocialLink(provider: string): Promise<void>
  mexericaRemoveAccountSocialLink(provider: string): Promise<void>
  atlasCatalogCapabilities(): Promise<CatalogCapabilities>
  atlasCatalogServices(query: { q?: string; cursor?: string; team?: string }): Promise<CatalogPage>
  atlasCatalogConnections(teamId: string): Promise<CatalogConnection[] | null>
  atlasStartCatalogConnection(teamId: string, toolkit: string, again?: string): Promise<void>
  atlasConnectCatalogInWindow(teamId: string, toolkit: string): Promise<CatalogConnectionResult>
  atlasStartCatalogKeyConnection(teamId: string, toolkit: string, again?: string): Promise<void>
  atlasRequestCatalogSetup(teamId: string, toolkit: string): Promise<void>
  atlasChatConnectAnswer(teamId: string, answer: ChatConnectAnswer): Promise<ChatConnectAnswered>
  mexericaChatSettingsCapabilities(): Promise<ChatSettingsCapabilities>
  mexericaSettingProposal(id: string, locale?: string): Promise<SettingProposal>
  mexericaDecideSettingProposal(
    id: string,
    decision: 'approve' | 'refuse',
    card: ChatSettingsDecision,
    locale?: string,
  ): Promise<SettingProposal>
  atlasBindCatalogProject(teamId: string, id: string, project: CatalogProject): Promise<void>
  atlasCatalogConnectionAsNew(state: string): Promise<CatalogConnectionResult>
  atlasWaitingCatalogConnections(teamId: string): Promise<CatalogWaitingChoice[]>
  atlasForgetCatalogConnection(state: string): Promise<void>
  atlasRemoveCatalogConnection(teamId: string, id: string): Promise<void>
  atlasTeamConnections(teamId: string): Promise<TeamConnection[] | null>
  atlasStartTeamConnection(teamId: string, toolkit: string, reconnect?: string): Promise<void>
  atlasSetTeamConnectionMembers(
    teamId: string,
    id: string,
    memberAllowList: string[],
    listRevision: number,
  ): Promise<TeamConnection | null>
  atlasRemoveTeamConnection(teamId: string, id: string): Promise<void>
  atlasGithubAppReady(teamId: string): Promise<boolean>
  atlasShareRequests(teamId: string): Promise<ShareRequest[] | null>
  atlasRequestShare(teamId: string, id: string): Promise<void>
  atlasApproveShare(
    teamId: string,
    connectionId: string,
    revision: number,
    name?: string,
  ): Promise<void>
  atlasDeclineShare(teamId: string, connectionId: string): Promise<void>
  atlasUnshareConnection(teamId: string, connectionId: string): Promise<void>
  onCatalogConnectionDeepLink(cb: (payload: CatalogConnectionResult) => void): () => void
  atlasConnectionNames(target: ConnectionNameTarget): Promise<NamedConnection[] | null>
  atlasRenameConnection(target: ConnectionNameTarget, change: ConnectionRenameChange): Promise<void>
  mexericaVoiceCapabilities(): Promise<VoiceCapabilities | null>
  mexericaVoiceKeys(): Promise<VoiceKey[]>
  mexericaSaveVoiceKey(provider: VoiceProvider, key: string): Promise<VoiceKey>
  mexericaTestVoiceKey(provider: VoiceProvider): Promise<VoiceKey>
  mexericaRemoveVoiceKey(provider: VoiceProvider): Promise<void>
  mexericaTranscriptionCapabilities(): Promise<TranscriptionCapabilities | null>
  mexericaTranscriptionKeys(): Promise<SavedKey<TranscriptionProvider>[]>
  mexericaSaveTranscriptionKey(key: string): Promise<SavedKey<TranscriptionProvider>>
  mexericaTestTranscriptionKey(): Promise<SavedKey<TranscriptionProvider>>
  mexericaRemoveTranscriptionKey(): Promise<void>
  mexericaTranscriptionUsage(): Promise<TranscriptionUsage | null>
  /** With a choice, reads in that model and voice without saving it, as the preview does. */
  mexericaSpeak(
    requestId: string,
    provider: VoiceProvider,
    text: string,
    choice?: SpeechChoice,
  ): Promise<{ type: string; audio: Uint8Array<ArrayBuffer> }>
  mexericaSpeechVoices(): Promise<Partial<Record<VoiceProvider, SpeechVoiceOffer>>>
  mexericaSaveSpeechVoice(provider: VoiceProvider, choice: SpeechChoice): Promise<SpeechChoice>
  /** Refused when `account` is no longer the signed-in one: a take never goes out under another. */
  mexericaTranscribe(
    account: string,
    provider: VoiceProvider,
    file: { filename: string; bytes: Uint8Array; contentType?: string },
    prompt?: string,
  ): Promise<{ text: string; language: string | null }>
  /** The server's own dictation, under `account` only, with the AI sharing notice and no redirect. */
  mexericaTranscribeOnServer(
    account: string,
    teamId: string,
    file: { filename: string; bytes: Uint8Array; contentType?: string },
    prompt?: string,
  ): Promise<{ text: string; language: string | null }>
  /** Nuphos' own dictation request on plain HTTP, refused when `account` is no longer signed in. */
  mexericaTranscribeAsNuphos(
    account: string,
    teamId: string,
    file: { filename: string; bytes: Uint8Array; contentType?: string },
    prompt?: string,
  ): Promise<{ text: string; language: string | null }>
  /** `<user>@<server>` of the signed-in account, which a take is sent under. */
  mexericaDictationAccount(): Promise<{ account: string; safe: boolean } | null>
  mexericaStopSpeaking(requestId: string): Promise<void>
  mexericaReadingStarted(): Promise<void>
  mexericaLiveCallOptions(provider: VoiceProvider): Promise<RealtimeOptions>
  /** `requestId` lets the window stop the preview with `mexericaStopLiveCallPreview`. */
  mexericaLiveCallPreview(
    requestId: string,
    provider: VoiceProvider,
    voice: string,
    language: string,
    model?: string,
  ): Promise<{ type: string; audio: Uint8Array<ArrayBuffer> }>
  mexericaStopLiveCallPreview(requestId: string): Promise<void>
  /** Opens a call through the server; its events come back under `callKey`. */
  mexericaLiveCallStart(callKey: string, request: RelayCallRequest): Promise<void>
  mexericaLiveCallSend(callKey: string, message: RelayAppMessage): Promise<void>
  mexericaLiveCallHangup(callKey: string): Promise<void>
  onMexericaLiveCallEvent(cb: (callKey: string, event: RelayEvent) => void): () => void
  mexericaGeminiTerms(): Promise<{ version: number; accepted: boolean }>
  mexericaAcceptGeminiTerms(version: number): Promise<{ version: number; accepted: boolean }>
  onMexericaStopReading(cb: () => void): () => void
  mexericaPlugins(teamId: string, op: PluginOp): Promise<Snapshot>
  mexericaBerga(teamId: string, op: BergaOperation): Promise<BergaResponse>
  mexericaHome(teamId: string, op: HomeOperation): Promise<HomeResponse>
  mexericaProjects(teamId: string, op: ProjectOperation): Promise<ProjectResponse>
  mexericaTaskPlan: PlanRequest
  mexericaQueueCapabilities(): Promise<QueueCapabilities>
  mexericaReorderQueue(
    sessionId: string,
    ids: string[],
    teamId?: string,
  ): Promise<{ ok: boolean; ids: string[] }>
  mexericaSkillPackCapabilities(teamId: string): Promise<boolean>
  mexericaSkillPacks(teamId: string, scope?: SkillPackScope): Promise<SkillPack[]>
  mexericaSkillPackPreview(
    teamId: string,
    id: string,
    scope?: SkillPackScope,
  ): Promise<SkillPackPreview>
  mexericaSkillPackInstall(
    teamId: string,
    id: string,
    input: { commitSha: string; names: string[]; reviewId: string },
    scope?: SkillPackScope,
  ): Promise<{ installed: SkillPackPreview['skills'] }>
  mexericaSkillPackUpdates(
    teamId: string,
    id: string,
    scope?: SkillPackScope,
  ): Promise<{ updates: SkillPackUpdate[]; reviewId: string }>
  mexericaSkillPackUpdate(
    teamId: string,
    id: string,
    input: {
      names: string[]
      overwriteEdited: string[]
      commits: Record<string, string>
      reviewId: string
    },
    scope?: SkillPackScope,
  ): Promise<{ updated: SkillPackUpdate[] }>
  mexericaSkillPackRemove(
    teamId: string,
    id: string,
    names: string[] | undefined,
    scope?: SkillPackScope,
  ): Promise<{ removed: string[] }>
  mexericaReactionCapabilities(): Promise<ReactionCapabilities>
  /** A read of the server's admin routes, for the management panel. */
  mexericaAdmin(op: AdminOp): Promise<unknown>
  mexericaAiModels(userId: string): Promise<string[]>
  mexericaAiOffered(): Promise<boolean>
  mexericaConnectComputer(): Promise<LocalRuntimeState>
  mexericaConnectAiLinks(): Promise<ConnectAiLink[]>
  mexericaConnectAiLink(link: ConnectAiLink): Promise<ConnectAiLink[]>
  mexericaConnectAiUnlink(instanceId: string): Promise<ConnectAiLink[]>
  mexericaBotReactions(): Promise<BotReactionsPreference>
  mexericaSetBotReactions(on: boolean): Promise<BotReactionsPreference>
  mexericaDeviceAppsCapabilities(): Promise<DeviceAppsCapabilities>
  mexericaDeviceAppsGrants(botId: string): Promise<DeviceAppGrant[]>
  mexericaDeviceAppsSetGrant(input: {
    botId: string
    deviceId: string
    app: DeviceAppId
    access: DeviceAppAccess
  }): Promise<{ app: DeviceAppId; access: DeviceAppAccess }>
  mexericaDeviceAppsDecide(cardId: string, decision: DeviceAppDecision): Promise<{ ok: boolean }>
  /** Null on Windows, Linux, an older macOS or before the local runtime started. */
  mexericaDeviceAppsThisMac(): Promise<ThisMac | null>
  /** The system prompt; `not_in_front` when the window is not the one in front. */
  mexericaDeviceAppsRequestAccess(app: DeviceAppId): Promise<string>
  mexericaDeviceAppsOpenSettings(app: DeviceAppId): Promise<boolean>
  /** This Mac's writable calendars or lists, read without asking; null off a Mac. */
  mexericaDeviceAppsDestinations(app: DeviceDestinationApp): Promise<DeviceDestinations | null>
  /** Saves which ones Bots may write to: ids and the `default` marker; false when not saved. */
  mexericaDeviceAppsRelease(
    app: DeviceDestinationApp,
    targets: string[],
    on: boolean,
  ): Promise<boolean>
  mexericaWhatsappCapabilities(): Promise<WhatsappCapabilities | null>
  mexericaWhatsapp<Op extends WhatsappOp>(
    teamId: string,
    botId: string,
    op: Op,
  ): Promise<WhatsappResult<Op['kind']>>
  /** Follows the bot's pairing; events arrive through `onMexericaWhatsappPairing`. */
  mexericaWhatsappPairStart(teamId: string, botId: string): Promise<void>
  mexericaWhatsappPairStop(botId: string): Promise<void>
  onMexericaWhatsappPairing(cb: (message: WhatsappPairingMessage) => void): () => void
  mexericaBotToolsOffer(): Promise<BotToolsOffer | null>
  /** Null on a 404: the card is not shown. */
  mexericaBotTools(botId: string): Promise<BotTools | null>
  mexericaSaveBotTools(botId: string, tools: BotTools): Promise<BotTools>
}
