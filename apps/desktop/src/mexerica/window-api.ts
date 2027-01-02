// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint-disable max-lines -- the file was at the limit; the machine memory API adds its lines */
import type { BrowserProfilesApi } from '../../shared/mexerica/browser-profiles'
import type { LocalDictationWindowApi } from '../../shared/mexerica/voice/local-dictation'
import type { AgentCredentialsWindowApi } from '../../shared/mexerica/agent-credentials'
import type { ApprovalDefaultWindowApi } from '../../shared/mexerica/approval-default'
import type { VideoFrameWindowApi } from '../../shared/mexerica/video-frame'
import type { ComputerUseWindowApi } from '../../shared/mexerica/computer-use'
import type { TerminalKeyWindowApi } from '../../shared/mexerica/terminal-key'
import type { CheckpointsWindowApi } from '../../shared/mexerica/turn-undo-screen'
import type { EquivalentModelsWindowApi } from '../../shared/mexerica/equivalent-models'
import type { ModelCatalogWindowApi } from '../../shared/mexerica/model-catalog'
import type { ConnectedAppsWindowApi } from '../../shared/mexerica/connected-apps'
import type { McpCallAuditWindowApi } from '../../shared/mexerica/mcp-call-audit'
import type { PublicBotsWindowApi } from '../../shared/mexerica/public-bots'
import type {
  ConversationReadWindowApi,
  MarkUnreadWindowApi,
} from '../../shared/mexerica/mark-unread'
import type { CompactWindowApi } from '../../shared/mexerica/compact'
import type { RewindWindowApi } from '../../shared/mexerica/rewind'
import type { AutoCompactionWindowApi } from '../../shared/mexerica/auto-compaction'
import type { ChannelsWindowApi } from '../../shared/mexerica/channels'
import type { ChatSummaryWindowApi } from '../../shared/mexerica/chat-summary'
import type { QuickQuestionWindowApi } from '../../shared/mexerica/quick-question'
import type { ReplySuggestionsWindowApi } from '../../shared/mexerica/reply-suggestions'
import type { UsageDataWindowApi } from '../../shared/mexerica/usage-data'
import type { UsageSpikeWindowApi } from '../../shared/mexerica/usage-spike'
import type { AgentExchangesWindowApi } from '../../shared/mexerica/agent-exchanges'
import type { ResponseStyleWindowApi } from '../../shared/mexerica/response-style'
import type { BotInterviewWindowApi } from '../../shared/mexerica/bot-interview'
import type { GuestFoldersWindowApi } from '../../shared/mexerica/guest-folders'
import type { SavedAnswersWindowApi } from '../../shared/mexerica/saved-answers'
import type { TeamNoticeWindowApi } from '../../shared/mexerica/team-notice'
import type { InstructionReviewWindowApi } from '../../shared/mexerica/instruction-review'
import type { InstructionCompareWindowApi } from '../../shared/mexerica/instruction-compare'
import type { InstructionVersionsWindowApi } from '../../shared/mexerica/instruction-versions'
import type { BotTopicsWindowApi } from '../../shared/mexerica/bot-topics'
import type { LegalConsentWindowApi } from '../../shared/mexerica/legal-consent'
import type { KeptChatsWindowApi } from '../../shared/mexerica/kept-chats'
import type { OpeningWindowApi } from '../../shared/mexerica/opening'
import type { MemoryLimit } from '../../shared/mexerica/machine-memory'
import type { McpIconWindowApi } from '../../shared/mexerica/mcp-icons'
import type {
  FoundFile,
  MemorySearchIpcResponse,
  MessageSearchIpcResponse,
  MessageSearchParams,
} from '../../shared/mexerica/message-search'
import type { MetaPdfWindowApi } from '../../shared/mexerica/meta-pdf'
import type { BotInitiativeWindowApi } from '../../shared/mexerica/bot-initiative'
import type { NoticeSilenceWindowApi } from '../../shared/mexerica/notice-silence'
import type { PluginComponentsWindowApi } from '../../shared/mexerica/plugin-components'
import type { AnyProjectOperation } from '../../shared/mexerica/project-folders'
import type { PublicSearchWindowApi } from '../../shared/mexerica/public-search'
import type { PreviewWatchApi } from '../../shared/mexerica/preview-watch'
import type { ResourceMonitorApi } from '../../shared/mexerica/resource-monitor'
import type { ShowOnScreenWindowApi } from '../../shared/mexerica/show-on-screen'
import type { VersionedBatch, VersionedChange } from '../../shared/mexerica/voice/bot-area-wire'
import type { Area, CloudRead, Pace, Tone } from '../../shared/mexerica/voice/bot-voice-areas'
import type {
  VoiceKeyProvider,
  VoiceModelProvider,
} from '../../shared/mexerica/voice/model-catalog'
import type { ReserveArea, ReserveChange } from '../../shared/mexerica/voice/voice-reserve'
import type { LocalRuntimeState } from '../api/device-types'
import type { PersonalAreasWindowApi } from './areas/window-api'
import type { BergaOperation, BergaResponse } from './berga/contract'
import type { BotPackageCard, PackageAnswer } from './bot-packages/contract'
import type { BotTools, BotToolsOffer } from './bot-tools/client'
import type { StatusRule } from './plan-status-approval/contract'
import type { ChatConnectAnswer, ChatConnectAnswered } from './chat-connect/contract'
import type {
  ChatSettingsCapabilities,
  ChatSettingsDecision,
  SettingProposal,
} from './chat-settings/contract'
import type { ChatPreviewsWindowApi } from './chat-ui/window-api'
import type { ShareRequest, TeamConnection } from './composio/team-contract'
import type { CatalogWindowApi } from './composio/window-bridge'
import type { ComputerWaitWindowApi } from './computer-wait/window-api'
import type { ConnectionChecksApi } from './connect-ai/checks'
import type { ConnectAiLink } from './connect-ai/links'
import type {
  ConnectionNameTarget,
  ConnectionRenameChange,
  NamedConnection,
} from './connection-names'
import type { ConnectionPolicies, ConnectionPolicyChange } from './connection-policy-contract'
import type { ConversationLifecycleWindowApi } from './conversation-lifecycle/window-api'
import type {
  AccountDevice,
  DeviceAppAccess,
  DeviceAppDecision,
  DeviceAppGrant,
  DeviceAppId,
  DeviceAppsCapabilities,
  DeviceDestinationApp,
  DeviceDestinations,
  DeviceStatus,
  LocalDeviceApps,
  PersonalComputer,
} from './device-apps/contract'
import type { EngineApi } from './engine/contract'
import type { PiConnectionsApi } from '../../shared/mexerica/pi-connections'
import type { DraftWindowApi } from './files/attachment-upload'
import type { StorageWindowApi } from './files/window-api'
import type { GmailAccounts, GmailChange } from './gmail-contract'
import type { GmailReviewWindowApi } from './gmail-review/window-bridge'
import type { AccountSocialLinks, GoogleLinkStatus } from './google-link'
import type { HomeOperation, HomeResponse } from './home/contract'
import type { McpExtrasWindowApi } from './mcp-extras/window-bridge'
import type { CenterCommand, CenterResult } from './memory-center/contract'
import type {
  MethodProposalCommand,
  MethodProposalResult,
} from '../../shared/mexerica/method-proposal'
import type { MethodCommand, MethodResult } from './methods/contract'
import type { CatalogResult } from '../../shared/mexerica/plugin-catalog'
import type { MailWindowApi } from '../../shared/mexerica/mail-contract'
import type { PluginOp, Snapshot } from './plugins/contract'
import type { ProjectCommand, ProjectResult, RecallMode } from './project-memory/contract'
import type { ProjectResponse } from './projects/contract'
import type { QueueCapabilities } from './queue/contract'
import type { BotReactionsPreference, ReactionCapabilities } from './reactions/contract'
import type { OIncognitoPreview, Provisioned, ReservedArchived } from './reserved-bots/client'
import type { Cleanup, ReadySpace } from '../../shared/mexerica/disk-cleanup'
import type { DiskAreaId, UnsentFolders } from '../../shared/mexerica/disk-space'
import type { Maintenance, MaintenanceRun } from '../../shared/mexerica/specialists'
import type { SealedWindowApi } from './sealed-window-api'
import type { SessionRecentsWindowApi } from './search/session-recents-window-api'
import type { TaskOperation, TaskResult, TaskScope } from './shared-tasks/contract'
import type {
  ModelCatalog,
  ModelResult,
  ModelScope,
  ModelSetting,
  TeamDefaultModel,
} from '../../shared/mexerica/team-default-model'
import type { SkillApprovalWindowApi } from './skill-approval/window-api'
import type { SkillAlertsWindowApi } from './skill-alerts/window-api'
import type { SkillCheckupWindowApi } from './skill-checkup/window-api'
import type { SkillTrialWindowApi } from './skill-trial/window-api'
import type { SkillLinksWindowApi } from './skill-links/window-api'
import type {
  SkillPack,
  SkillPackPreview,
  SkillPackScope,
  SkillPackUpdate,
} from './skill-packs/contract'
import type { OutsideCheckWindowApi } from './outside-check/window-api'
import type { ImagesWindowApi } from './images/window-api'
import type { ResearchWindowApi } from './research/window-api'
import type { SkillsDiscoverWindowApi } from './skills-discover/window-api'
import type { SupportWindowApi } from './support/window-api'
import type { PlanRequest } from './task-plan/contract'
import type { PlanFirstWindowApi } from './plan-first/window-api'
import type { TurnPauseWindowApi } from './turn-pause/window-api'
import type { AudioToolsWindowApi } from './voice/audio-tools-window-api'
import type { BotVoice } from './voice/bot-voice'
import type { VoiceCapabilities, VoiceKey, VoiceProvider } from './voice/contract'
import type { VoiceCostWindowApi } from './voice/cost-window-api'
import type { ReadingModelSelection } from './voice/model-selection'
import type { RealtimeOptions } from './voice/realtime-contract'
import type { RelayAppMessage, RelayCallRequest, RelayEvent } from './voice/relay-contract'
import type { SpeechChoice, SpeechVoiceOffer } from './voice/speech-voices'
import type { TranscriptionWindowApi } from './voice/transcription-window-api'
import type { WhatsappOp, WhatsappResult } from './whatsapp/client'
import type { PairingEvent, WhatsappCapabilities } from './whatsapp/contract'

/** One event of a bot's pairing stream, as the main process passes it on. */
export type WhatsappPairingMessage = { botId: string; event: PairingEvent }

/** The bridge calls Mexerica adds to the Desktop window API. */
export type MexericaWindowApi = BrowserProfilesApi &
  UsageDataWindowApi &
  SealedWindowApi &
  PluginComponentsWindowApi &
  MailWindowApi &
  SessionRecentsWindowApi &
  BotTopicsWindowApi &
  StorageWindowApi &
  DraftWindowApi &
  CatalogWindowApi &
  McpIconWindowApi &
  ComputerWaitWindowApi &
  PlanFirstWindowApi &
  TurnPauseWindowApi &
  AudioToolsWindowApi &
  LocalDictationWindowApi &
  ResearchWindowApi &
  OutsideCheckWindowApi &
  ImagesWindowApi &
  VideoFrameWindowApi &
  VoiceCostWindowApi &
  TranscriptionWindowApi &
  ComputerUseWindowApi &
  LegalConsentWindowApi &
  OpeningWindowApi &
  KeptChatsWindowApi &
  SupportWindowApi & {
    /** MEP-997: a machine's RAM limit for new sessions; whoever manages it may. */
    mexericaSetMemoryLimit(
      deviceId: string,
      teamId: string,
      limit: MemoryLimit,
    ): Promise<MemoryLimit>
    /** Minutes without use before a computer on the team's own account pauses; 0 keeps it on. */
    mexericaSetBoxIdle(
      deviceId: string,
      teamId: string,
      minutes: number,
    ): Promise<{ minutes: number }>
  } & GmailReviewWindowApi &
  ShowOnScreenWindowApi &
  PreviewWatchApi &
  ResourceMonitorApi &
  PersonalAreasWindowApi &
  BotInitiativeWindowApi &
  NoticeSilenceWindowApi &
  CheckpointsWindowApi &
  TerminalKeyWindowApi &
  SkillAlertsWindowApi &
  SkillCheckupWindowApi &
  SkillTrialWindowApi &
  SkillLinksWindowApi &
  SkillsDiscoverWindowApi &
  SkillApprovalWindowApi &
  ChatPreviewsWindowApi &
  PublicSearchWindowApi &
  ConversationLifecycleWindowApi &
  EquivalentModelsWindowApi &
  ModelCatalogWindowApi &
  AutoCompactionWindowApi &
  ChannelsWindowApi &
  ChatSummaryWindowApi &
  QuickQuestionWindowApi &
  ReplySuggestionsWindowApi &
  UsageSpikeWindowApi &
  ResponseStyleWindowApi &
  AgentExchangesWindowApi &
  TeamNoticeWindowApi &
  InstructionReviewWindowApi &
  BotInterviewWindowApi &
  SavedAnswersWindowApi &
  GuestFoldersWindowApi &
  InstructionCompareWindowApi &
  InstructionVersionsWindowApi &
  McpCallAuditWindowApi &
  PublicBotsWindowApi &
  ConnectedAppsWindowApi &
  CompactWindowApi &
  RewindWindowApi &
  MarkUnreadWindowApi &
  ConversationReadWindowApi &
  ApprovalDefaultWindowApi &
  AgentCredentialsWindowApi &
  McpExtrasWindowApi &
  MexericaBridge

type VoiceBridge = import('./voice/relay-contract').GeminiBotApi
type AiBridge = EngineApi & PiConnectionsApi & ConnectionChecksApi & VoiceBridge
type MexericaBridge = AiBridge & {
  metaPdf?: MetaPdfWindowApi
  mexericaSetBrowserPopupAudio?(guestId: number, muted: boolean): void
  onMexericaBrowserAudibility?(callback: (guestId: number, audible: boolean) => void): () => void
  memoryCenter<C extends CenterCommand>(teamId: string, cmd: C): Promise<CenterResult<C>>
  memoryMethods(teamId: string, cmd: MethodCommand): Promise<MethodResult>
  methodProposals<C extends MethodProposalCommand>(
    teamId: string,
    cmd: C,
  ): Promise<MethodProposalResult<C>>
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
  atlasChatConnectAnswer(teamId: string, answer: ChatConnectAnswer): Promise<ChatConnectAnswered>
  mexericaChatSettingsCapabilities(): Promise<ChatSettingsCapabilities>
  mexericaSettingProposal(id: string, locale?: string): Promise<SettingProposal>
  mexericaDecideSettingProposal(
    id: string,
    decision: 'approve' | 'refuse',
    card: ChatSettingsDecision,
    locale?: string,
  ): Promise<SettingProposal>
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
  atlasConnectionNames(target: ConnectionNameTarget): Promise<NamedConnection[] | null>
  atlasRenameConnection(target: ConnectionNameTarget, change: ConnectionRenameChange): Promise<void>
  /** The raw answer of the GitHub account rules route; parsed in github-account-rules/contract. */
  atlasGithubAccountRules(teamId: string): Promise<unknown>
  atlasWriteGithubAccountRules(teamId: string, input: unknown): Promise<unknown>
  /** The raw answer of the team's default model route; null when the server has none. */
  mexericaTeamDefaultModel(scope: ModelScope): Promise<ModelSetting>
  mexericaDefaultModelCatalog(scope: ModelScope, runtimeId: string): Promise<ModelCatalog>
  mexericaSaveTeamDefaultModel(
    scope: ModelScope,
    value: TeamDefaultModel | null,
  ): Promise<ModelResult<unknown>>
  mexericaVoiceCapabilities(teamId?: string): Promise<VoiceCapabilities | null>
  mexericaVoiceKeys(): Promise<VoiceKey[]>
  mexericaSaveVoiceKey(provider: VoiceKeyProvider, key: string): Promise<VoiceKey>
  mexericaTestVoiceKey(provider: VoiceKeyProvider): Promise<VoiceKey>
  mexericaRemoveVoiceKey(provider: VoiceKeyProvider): Promise<void>
  /** With a choice, reads in that model and voice without saving it, as the preview does. */
  mexericaSpeak(
    requestId: string,
    provider: VoiceModelProvider,
    text: string,
    choice?: SpeechChoice,
    reserveRevision?: string,
    account?: string,
    catalogVersion?: 1,
  ): Promise<{ type: string; audio: Uint8Array<ArrayBuffer>; reserveUsed?: true }>
  mexericaSpeakAsBot(
    requestId: string,
    teamId: string,
    botId: string,
    text: string,
    ifRevision: string,
    reserveRevision?: string,
    account?: string,
  ): ReturnType<MexericaWindowApi['mexericaSpeak']>
  mexericaReadVoicePreview(
    requestId: string,
    choice: CloudRead,
    language: string,
  ): ReturnType<MexericaWindowApi['mexericaSpeak']>
  mexericaReadModelPreview(
    requestId: string,
    choice: ReadingModelSelection,
    language: string,
    account: string,
  ): ReturnType<MexericaWindowApi['mexericaSpeak']>
  mexericaSpeechVoices(): Promise<Partial<Record<VoiceProvider, SpeechVoiceOffer>>>
  mexericaSaveSpeechVoice(provider: VoiceProvider, choice: SpeechChoice): Promise<SpeechChoice>
  mexericaVoiceReserve(area: ReserveArea, account: string): Promise<unknown>
  mexericaSaveVoiceReserve<A extends ReserveArea>(
    area: A,
    value: ReserveChange<A>['value'],
    revision: string,
    account: string,
  ): Promise<unknown>
  mexericaBotVoices(teamId: string, botIds: string[]): Promise<unknown>
  mexericaBotVoice(teamId: string, botId: string): Promise<unknown>
  mexericaSaveBotVoice(teamId: string, botId: string, voice: BotVoice): Promise<unknown>
  mexericaBotVoiceArea(teamId: string, botId: string, area: Area, version?: 1): Promise<unknown>
  mexericaBotVoiceAreaList(
    teamId: string,
    area: Area,
    botIds: string[],
    version?: 1,
  ): Promise<unknown>
  mexericaSaveBotVoiceArea<A extends Area>(
    teamId: string,
    botId: string,
    area: A,
    body: VersionedChange<A>,
    version?: 1,
  ): Promise<unknown>
  mexericaSaveBotVoiceAreaBatch<A extends Area>(
    teamId: string,
    area: A,
    body: VersionedBatch<A>,
    version?: 1,
  ): Promise<unknown>
  /** Refused when `account` is no longer the signed-in one: a take never goes out under another. */
  mexericaTranscribe(
    account: string,
    provider: VoiceModelProvider,
    file: { filename: string; bytes: Uint8Array; contentType?: string },
    prompt?: string,
    reserveRevision?: string,
    requestId?: string,
    language?: string,
    model?: string,
  ): Promise<{ text: string; language: string | null; reserveUsed?: true }>
  /** The server's own dictation, under `account` only, with the AI sharing notice and no redirect. */
  mexericaTranscribeOnServer(
    account: string,
    teamId: string,
    file: { filename: string; bytes: Uint8Array; contentType?: string },
    prompt?: string,
    requestId?: string,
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
    direction?: { tone?: Tone; pace?: Pace },
  ): Promise<{ type: string; audio: Uint8Array<ArrayBuffer> }>
  mexericaStopLiveCallPreview(requestId: string): Promise<void>
  mexericaVoiceRequests(sessionId: string, teamId?: string, remove?: true): Promise<unknown>
  /** Opens a call through the server; its events come back under `callKey`. */
  mexericaLiveCallStart(callKey: string, request: RelayCallRequest): Promise<void>
  mexericaLiveCallSend(callKey: string, message: RelayAppMessage): Promise<void>
  mexericaLiveCallHangup(callKey: string): Promise<void>
  onMexericaLiveCallEvent(cb: (callKey: string, event: RelayEvent) => void): () => void
  mexericaGeminiTerms(): Promise<{ version: number; accepted: boolean }>
  mexericaAcceptGeminiTerms(version: number): Promise<{ version: number; accepted: boolean }>
  onMexericaStopReading(cb: () => void): () => void
  mexericaPlugins(teamId: string, op: PluginOp): Promise<Snapshot>
  mexericaPluginCatalog(teamId: string): Promise<CatalogResult>
  mexericaBerga(teamId: string, op: BergaOperation): Promise<BergaResponse>
  mexericaHome(teamId: string, op: HomeOperation): Promise<HomeResponse>
  mexericaProjects(teamId: string, op: AnyProjectOperation): Promise<ProjectResponse>
  mexericaSaveDeliverablesZip(
    defaultPath: string,
    bytes: Uint8Array,
  ): Promise<{ saved: boolean; path?: string }>
  mexericaTaskPlan: PlanRequest
  mexericaSharedTaskEpoch: () => Promise<number | null>
  onMexericaSharedTaskScope: (listener: (epoch: number) => void) => () => void
  mexericaSharedTasks: (scope: TaskScope, op: TaskOperation) => Promise<TaskResult>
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
  mexericaAiModels(userId: string): Promise<string[]>
  mexericaAiOffered(): Promise<boolean>
  mexericaConnectComputer(): Promise<LocalRuntimeState>
  mexericaConnectAiLinks(): Promise<ConnectAiLink[]>
  mexericaConnectAiLink(link: ConnectAiLink): Promise<ConnectAiLink[]>
  mexericaConnectAiUnlink(instanceId: string): Promise<ConnectAiLink[]>
  mexericaBotReactions(): Promise<BotReactionsPreference>
  mexericaSetBotReactions(on: boolean): Promise<BotReactionsPreference>
  mexericaDeviceAppsCapabilities(): Promise<DeviceAppsCapabilities>
  mexericaDeviceAppsPersonalComputers(teamId: string, userId: string): Promise<PersonalComputer[]>
  mexericaDeviceAppsAccountDevices(teamId: string, userId: string): Promise<AccountDevice[]>
  mexericaDeviceAppsStatus(teamId: string, userId: string, deviceId: string): Promise<DeviceStatus>
  mexericaDeviceAppsSkyberga(
    teamId: string,
    userId: string,
    deviceId: string,
  ): Promise<string | null>
  mexericaDeviceAppsGrants(botId?: string): Promise<DeviceAppGrant[]>
  mexericaDeviceAppsSetGrant(input: {
    botId: string
    deviceId: string
    app: DeviceAppId
    access: DeviceAppAccess
  }): Promise<{ app: DeviceAppId; access: DeviceAppAccess }>
  mexericaDeviceAppsDecide(cardId: string, decision: DeviceAppDecision): Promise<{ ok: boolean }>
  /** Null when status is not available yet, rather than confirmed unsupported. */
  mexericaDeviceAppsThisMac(): Promise<LocalDeviceApps>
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
  /** False on an older server: nothing about reserved Bots shows. */
  mexericaReservedOffer(): Promise<boolean>
  /** Null on a 404: the switch is not shown. */
  mexericaReservedRead(teamId: string, botId: string): Promise<boolean | null>
  /** `release` needs the owner's explicit confirmation, asked before this call. */
  mexericaReservedSet(
    teamId: string,
    botId: string,
    release: boolean,
  ): Promise<{ reserved: boolean }>
  mexericaReservedArchived(teamId: string): Promise<ReservedArchived[]>
  mexericaOincognitoPreview(teamId: string, locale: string): Promise<OIncognitoPreview>
  mexericaOincognitoCreate(teamId: string, locale: string): Promise<Provisioned>
  /** False on an older server: nothing about the Maintenance Bot shows. */
  mexericaMaintenanceOffer(): Promise<boolean>
  mexericaMaintenance(teamId: string): Promise<Maintenance>
  mexericaMaintenanceSet(teamId: string, on: boolean): Promise<boolean>
  /** One step of measuring one of the person's own Macs; `scan` goes on with it. Nothing is removed. */
  mexericaMaintenanceAnalyze(
    teamId: string,
    deviceId: string,
    scan?: number,
  ): Promise<MaintenanceRun>
  /** Folders with work not sent, from this computer itself; empty for another one or an old scan. */
  mexericaMaintenanceFolders(deviceId: string, scan: number): Promise<UnsentFolders>
  /** What of that analysis can be removed, by area; null when it is another computer. */
  mexericaMaintenanceReady(deviceId: string, scan: number): Promise<ReadySpace | null>
  /** Asks the person in a system dialog and removes only that; null when they did not approve. */
  mexericaMaintenanceClean(
    teamId: string,
    deviceId: string,
    scan: number,
    ids: DiskAreaId[],
  ): Promise<Cleanup | null>
  mexericaPlanStatusRules(teamId: string, botId: string): Promise<StatusRule[]>
  mexericaRevokePlanStatus(teamId: string, botId: string, id: string): Promise<boolean>
  mexericaReadFoundFile(teamId: string, file: FoundFile): Promise<Uint8Array<ArrayBuffer> | null>
  mexericaSearchMemories(teamId: string, query: string): Promise<MemorySearchIpcResponse>
  /** Forwards a GET or PUT under the packs route; a refusal comes back as its status. */
  mexericaBotPacksRequest(
    method: string,
    path: string,
    body?: unknown,
  ): Promise<{ ok: true; body: unknown } | { ok: false; status: number }>
  /** The complete packages this app carries. */
  mexericaBotPackages(): Promise<BotPackageCard[]>
  /** Forwards a GET or PUT under the packages route; a refusal comes back as its status and code. */
  mexericaBotPackagesRequest(method: string, path: string, body?: unknown): Promise<PackageAnswer>
  mexericaBotPackageUpdate(bot: string, id: string): Promise<PackageAnswer>
  mexericaBotPackageSave(id: string): Promise<boolean>
  mexericaSearchMessages(
    teamId: string,
    params: MessageSearchParams,
  ): Promise<MessageSearchIpcResponse>
}
