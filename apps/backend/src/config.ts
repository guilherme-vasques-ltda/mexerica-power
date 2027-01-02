// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The backend's single source of truth for environment variables. The value
// each key takes — and the comment explaining it — lives in one of the section
// modules under `src/config/`; this file only composes them into the `config`
// object every other module imports. Nothing outside `src/config.ts` and
// `src/config/` may read process.env (config.env-sync.test.ts enforces both
// that and .env.example staying in sync with the sections).

import { agentConfig } from './config/agent'
import { boxConfig } from './config/box'
import { botBridgeConfig } from './config/bot-bridge'
import { byosCloudConfig } from './config/byos-cloud'
import { byosIntegrationsConfig } from './config/byos-integrations'
import { claudeCodePreviewConfig } from './config/claude-code-preview'
import { coreConfig } from './config/core'
import { dashboardsConfig } from './config/dashboards'
import { bool, optional, optionalList } from './config/env'
import { meetingsConfig } from './config/meetings'
import { messagingConfig } from './config/messaging'
import { mexericaCloudSaleConfig } from './config/mexerica-cloud-sale'
import { mexericaCloudWorkConfig } from './config/mexerica-cloud-work'
import { mexericaAiGatewayConfig } from './config/mexerica-ai-gateway'
import { mexericaBergaAutopilotConfig } from './config/mexerica-berga-autopilot'
import { mexericaBotStorageConfig } from './config/mexerica-bot-storage'
import { mexericaChannelRouterConfig } from './config/mexerica-channel-router'
import { mexericaSkybergaConfig } from './config/mexerica-skyberga'
import { mexericaDecisionFilesConfig } from './config/mexerica-decision-files'
import {
  mexericaDeliverableApprovalsEnabled,
  mexericaDeliverableCommentsEnabled,
  mexericaDeliverableCorrectionsConfig,
  mexericaDeliverableShortcutsConfig,
  mexericaProjectDeliverablesEnabled,
} from './config/mexerica-deliverables'
import { mexericaExternalMcpConfig } from './config/mexerica-external-mcp'
import { mexericaConnectorUsageConfig } from './config/mexerica-connector-usage'
import { mexericaMcpCallAuditConfig } from './config/mexerica-mcp-call-audit'
import { mexericaLiveReplyEnabled } from './config/mexerica-live-reply'
import { mexericaRewindEnabled } from './config/mexerica-rewind'
import { mexericaTopicResultsEnabled } from './config/mexerica-topic-results'
import { mexericaTurnUndoEnabled } from './config/mexerica-turn-undo'
import { mexericaTurnPauseConfig } from './config/mexerica-turn-pause'
import { mexericaModelCatalogEnabled } from './config/mexerica-model-catalog'
import { mexericaComputerUseConfig } from './config/mexerica-computer-use'
import { mexericaWebrtcConfig } from './config/mexerica-webrtc'
import { mexericaDeviceAppsConfig } from './config/mexerica-device-apps'
import { mexericaGestaoConfig } from './config/mexerica-gestao'
import { mexericaModerationConfig } from './config/mexerica-moderation'
import { mexericaGmailReviewConfig } from './config/mexerica-gmail-review'
import { mexericaGithubAccountRulesConfig } from './config/mexerica-github-account-rules'
import { legalConsentVersion } from './config/mexerica-legal-consent'
import { mexericaMemoryConfig } from './config/mexerica-memory'
import { mexericaIdleWarmCompactionEnabled } from './config/mexerica-idle-compaction'
import { instructionCompareEnabled } from './config/mexerica-instruction-compare'
import { mexericaKeptChatsEnabled } from './config/mexerica-kept-chats'
import { mexericaMoveServicesConfig } from './config/mexerica-move-services'
import { mexericaUsageImageConfig } from './config/mexerica-usage-image'
import { mexericaUsageSpikeEnabled } from './config/mexerica-usage-spike'
import {
  mexericaIdleHibernationEnabled,
  mexericaIdleMemoryMinutes,
  mexericaIdleSessionHours,
} from './config/mexerica-idle-memory'
import { mexericaHeldMessagesEnabled } from './config/mexerica-held-messages'
import { mexericaKeptYesEnabled } from './config/mexerica-crash-recovery'
import { mexericaLoopsEnabled } from './config/mexerica-loops'
import {
  automationDraftEnabled,
  mexericaWorkflowRepairsEnabled,
  mexericaWorkflowsEnabled,
} from './config/mexerica-workflows'
import { mexericaGateReadsConfig } from './config/mexerica-gate-reads'
import { mexericaRoutineEmailsEnabled } from './config/mexerica-routine-emails'
import { mexericaPlaceAutomationsEnabled } from './config/mexerica-place-automations'
import { mexericaScheduledChecksEnabled } from './config/mexerica-scheduled-checks'
import { mexericaScheduledGateConfig } from './config/mexerica-scheduled-gate'
import { mexericaOfflineSendEnabled } from './config/mexerica-offline-send'
import { mexericaMessageQueueConfig } from './config/mexerica-message-queue'
import { mexericaMeteringConfig } from './config/mexerica-metering'
import { mexericaAccountErasureConfig } from './config/mexerica-account-erasure'
import { mexericaOriginErasureConfig } from './config/mexerica-origin-erasure'
import { mexericaPersonalTasksConfig } from './config/mexerica-personal-tasks'
import { mexericaAgentExchangesConfig } from './config/mexerica-agent-exchanges'
import { mexericaOwedWakesConfig } from './config/mexerica-owed-wakes'
import { mexericaPersonalNotesConfig } from './config/mexerica-personal-notes'
import { mexericaPersonalPeopleConfig } from './config/mexerica-personal-people'
import { mexericaPrivateRoomsConfig } from './config/mexerica-private-rooms'
import { mexericaReservedBotsConfig } from './config/mexerica-reserved-bots'
import { mexericaSpecialistsConfig } from './config/mexerica-specialists'
import { mexericaSharedTasksConfig } from './config/mexerica-shared-tasks'
import { mexericaGuestFoldersConfig } from './config/mexerica-guest-folders'
import { mexericaOfficialMcpConfig } from './config/mexerica-official-mcp'
import { mexericaGoogleCalendarConfig } from './config/mexerica-google-calendar'
import { mexericaPublicBotsConfig } from './config/mexerica-public-bots'
import { mexericaReactionsConfig } from './config/mexerica-reactions'
import { mexericaSearchConfig } from './config/mexerica-search'
import { mexericaXBotConfig } from './config/mexerica-x-bot'
import { mexericaSupportTicketsConfig } from './config/mexerica-support-tickets'
import { mexericaRuntimeReleasesConfig } from './config/mexerica-runtime-releases'
import { mexericaSkillLinksConfig } from './config/mexerica-skill-links'
import { mexericaCalendlyConfig } from './config/mexerica-calendly'
import { mexericaTodoistConfig } from './config/mexerica-todoist'
import { mexericaPersonalInboxConfig } from './config/mexerica-personal-inbox'
import { mexericaSleepReviewConfig } from './config/mexerica-sleep-review'
import { mexericaOpenAIAsyncConfig } from './config/mexerica-openai-async'
import { mexericaSkillPacksConfig } from './config/mexerica-skill-packs'
import { mexericaSkillApprovalConfig } from './config/mexerica-skill-approval'
import { mexericaSkillsDiscoverConfig } from './config/mexerica-skills-discover'
import { mexericaChatMapsConfig } from './config/mexerica-chat-maps'
import { mexericaBotDataEnabled } from './config/mexerica-bot-data'
import { mexericaBotPacksConfig } from './config/mexerica-bot-packs'
import { mexericaLinearConfig } from './config/mexerica-linear'
import { mexericaMailConfig } from './config/mexerica-mail'
import { mexericaPluginPlatformConfig } from './config/mexerica-plugin-platform'
import { mexericaTranscriptionConfig } from './config/mexerica-transcription'
import { mexericaVaultEntriesConfig } from './config/mexerica-vault-entries'
import { mexericaOutsideCheckConfig } from './config/mexerica-outside-check'
import { mexericaBotQuestionsConfig } from './config/mexerica-bot-questions'
import { falRequestsPerDay, mexericaImagesConfig } from './config/mexerica-images'
import { mexericaPagesConfig } from './config/mexerica-pages'
import { mexericaResearchConfig } from './config/mexerica-research'
import { mexericaVoiceConfig } from './config/mexerica-voice'
import { mexericaDirectSearchConfig, mexericaWebsearchConfig } from './config/mexerica-websearch'
import { mexericaWhatsappConfig } from './config/mexerica-whatsapp'
import { otelConfig } from './config/otel'
import { platformConfig } from './config/platform'
import { storageConfig } from './config/storage'
import { voiceConfig } from './config/voice'
import { webConfig } from './config/web'
import { webhooksConfig } from './config/webhooks'
import { webrtcConfig } from './config/webrtc'

const core = coreConfig()

export const config = {
  ...core,
  botBridge: botBridgeConfig(core),
  ...platformConfig(),
  ...messagingConfig(),
  // Split across two modules purely for size: the cloud half is the federated
  // credential machinery, the integrations half is the per-team SaaS keys.
  byos: {
    ...byosCloudConfig(),
    ...byosIntegrationsConfig(),
  },
  otel: otelConfig(),
  ...storageConfig(),
  agent: agentConfig(),
  claudeCodePreview: claudeCodePreviewConfig(),
  dashboards: dashboardsConfig(),
  box: boxConfig(),
  voice: voiceConfig(),
  web: webConfig(),
  meetings: meetingsConfig(),
  mexericaAiGateway: mexericaAiGatewayConfig(),
  mexericaLegalConsentVersion: legalConsentVersion(optional('MEXERICA_LEGAL_CONSENT_VERSION')),
  mexericaBergaAutopilot: mexericaBergaAutopilotConfig(),
  mexericaBergaFullAccess: bool('MEXERICA_BERGA_FULL_ACCESS', true),
  mexericaBergaAlwaysLoaded: bool('MEXERICA_BERGA_ALWAYS_LOADED', true),
  mexericaGroupQuestions: bool('MEXERICA_GROUP_QUESTIONS_ENABLED', true),
  mexericaBergaRequiredReviewer: bool('MEXERICA_BERGA_REQUIRED_REVIEWER', true),
  mexericaBergaCorrections: bool('MEXERICA_BERGA_CORRECTIONS', true),
  mexericaBergaOutcomes: bool('MEXERICA_BERGA_OUTCOMES', true),
  mexericaBergaStepAdjustments: bool('MEXERICA_BERGA_STEP_ADJUSTMENTS', true),
  mexericaBergaUntil: bool('MEXERICA_BERGA_UNTIL', true),
  mexericaBergaConsultation: bool('MEXERICA_BERGA_CONSULTATION', false),
  mexericaBergaRequiredMethod: bool('MEXERICA_BERGA_REQUIRED_METHOD', true),
  mexericaBergaProjects: bool('MEXERICA_BERGA_PROJECTS', false),
  mexericaBergaNoticeReplies: bool('MEXERICA_BERGA_NOTICE_REPLIES', true),
  mexericaBotStorage: mexericaBotStorageConfig(),
  mexericaWorkImages: bool('MEXERICA_WORK_IMAGES', true),
  mexericaPages: mexericaPagesConfig(),
  mexericaPageOutcomes: bool('MEXERICA_PAGE_OUTCOMES', true),
  mexericaChannelRouter: mexericaChannelRouterConfig(),
  mexericaGroupBotPauseEnabled: bool('MEXERICA_GROUP_BOT_PAUSE_ENABLED', true),
  mexericaSkyberga: mexericaSkybergaConfig(),
  mexericaComputerUse: mexericaComputerUseConfig(),
  mexericaWebrtc: mexericaWebrtcConfig(),
  mexericaDeviceApps: mexericaDeviceAppsConfig(),
  mexericaInstructionContext: bool('MEXERICA_INSTRUCTION_CONTEXT', true),
  mexericaAgentCorePrompt: bool('MEXERICA_AGENT_CORE_PROMPT', true),
  mexericaAgentContentRule: bool('MEXERICA_AGENT_CONTENT_RULE', false),
  mexericaOutsideContentNotes: bool('MEXERICA_OUTSIDE_CONTENT_NOTES', true),
  mexericaTriggerEventValues: bool('MEXERICA_TRIGGER_EVENT_VALUES', true),
  mexericaFollowUpEndNote: bool('MEXERICA_FOLLOW_UP_END_NOTE', true),
  mexericaLeanToolsCodex: bool('MEXERICA_LEAN_TOOLS_CODEX', true),
  mexericaEngineEnabled: bool('MEXERICA_ENGINE_ENABLED', false),
  /** Who has the Pi the app carries: 'off', 'teams' (the list below) or 'everyone'. */
  mexericaPi: optional('MEXERICA_PI') ?? 'off',
  mexericaPiTeams: optionalList('MEXERICA_PI_TEAMS'),
  mexericaEngineRemoval: bool('MEXERICA_ENGINE_REMOVAL', false),
  mexericaBotResourceMonitor: bool('MEXERICA_BOT_RESOURCE_MONITOR', true),
  mexericaEngineImpossibl: bool('MEXERICA_ENGINE_IMPOSSIBL', true),
  mexericaEngineConcentrate: bool('MEXERICA_ENGINE_CONCENTRATE', true),
  mexericaGestao: mexericaGestaoConfig(),
  mexericaCloudSale: mexericaCloudSaleConfig(core.nodeEnv),
  mexericaSandboxRouting: bool('MEXERICA_SANDBOX_ROUTING', true),
  mexericaSandboxStockDevices: new Set(optionalList('MEXERICA_SANDBOX_STOCK_DEVICES')),
  mexericaCloudWork: mexericaCloudWorkConfig(),
  mexericaManagedBrowser: optional('MEXERICA_MANAGED_BROWSER') === 'on',
  mexericaModeration: mexericaModerationConfig(),
  ...mexericaMemoryConfig(),
  mexericaMessageQueue: mexericaMessageQueueConfig(),
  mexericaIdleWarmCompaction: mexericaIdleWarmCompactionEnabled(),
  mexericaBotData: mexericaBotDataEnabled(),
  mexericaKeptChats: mexericaKeptChatsEnabled(),
  mexericaMoveServices: mexericaMoveServicesConfig(),
  mexericaUsageImage: mexericaUsageImageConfig(),
  mexericaUsageSpike: mexericaUsageSpikeEnabled(),
  mexericaIdleMemoryMinutes: mexericaIdleMemoryMinutes(),
  mexericaIdleHibernation: mexericaIdleHibernationEnabled(),
  mexericaIdleSessionHours: mexericaIdleSessionHours(),
  mexericaHeldMessages: mexericaHeldMessagesEnabled(),
  mexericaKeptApprovals: mexericaKeptYesEnabled(),
  mexericaLoops: mexericaLoopsEnabled(),
  mexericaOfflineSend: mexericaOfflineSendEnabled(),
  mexericaWorkflows: mexericaWorkflowsEnabled(),
  mexericaWorkflowConfirmations: bool('MEXERICA_WORKFLOW_CONFIRMATIONS', true),
  mexericaWorkflowRepairs: mexericaWorkflowRepairsEnabled(),
  mexericaAutomationDraft: automationDraftEnabled(),
  mexericaInstructionCompare: instructionCompareEnabled(),
  mexericaProjectDeliverables: mexericaProjectDeliverablesEnabled(),
  mexericaMcpCallAudit: mexericaMcpCallAuditConfig(),
  mexericaConnectorUsage: mexericaConnectorUsageConfig(),
  mexericaExternalMcp: mexericaExternalMcpConfig(),
  mexericaTurnUndo: mexericaTurnUndoEnabled(),
  mexericaTurnPause: mexericaTurnPauseConfig(),
  mexericaModelCatalog: mexericaModelCatalogEnabled(),
  mexericaIosModelLimits: bool('MEXERICA_IOS_MODEL_LIMITS', false),
  mexericaRewind: mexericaRewindEnabled(),
  mexericaLiveReply: mexericaLiveReplyEnabled(),
  mexericaTopicResults: mexericaTopicResultsEnabled(),
  mexericaDeliverableApprovals: mexericaDeliverableApprovalsEnabled(),
  mexericaDeliverableComments: mexericaDeliverableCommentsEnabled(),
  mexericaDeliverableShortcuts: mexericaDeliverableShortcutsConfig(),
  mexericaDeliverableCorrections: mexericaDeliverableCorrectionsConfig(),
  mexericaScheduledGate: mexericaScheduledGateConfig(),
  mexericaGateReads: mexericaGateReadsConfig(),
  mexericaRoutineEmails: mexericaRoutineEmailsEnabled(),
  mexericaPlaceAutomations: mexericaPlaceAutomationsEnabled(),
  mexericaScheduledChecks: mexericaScheduledChecksEnabled(),
  mexericaOriginErasure: mexericaOriginErasureConfig(),
  mexericaAccountErasure: mexericaAccountErasureConfig(),
  mexericaPersonalTasks: mexericaPersonalTasksConfig(),
  mexericaAgentExchanges: mexericaAgentExchangesConfig(),
  mexericaOwedWakes: mexericaOwedWakesConfig(),
  mexericaPersonalNotes: mexericaPersonalNotesConfig(),
  mexericaPersonalPeople: mexericaPersonalPeopleConfig(),
  mexericaPublicBots: mexericaPublicBotsConfig(),
  mexericaPrivateRooms: mexericaPrivateRoomsConfig(),
  mexericaReservedBots: mexericaReservedBotsConfig(),
  mexericaSpecialists: mexericaSpecialistsConfig(),
  mexericaSharedTasks: mexericaSharedTasksConfig(),
  mexericaGuestFolders: mexericaGuestFoldersConfig(),
  mexericaOfficialMcp: mexericaOfficialMcpConfig(),
  mexericaGoogleCalendar: mexericaGoogleCalendarConfig(),
  mexericaVaultEntries: mexericaVaultEntriesConfig(),
  mexericaReuseOpenClarifications: bool('MEXERICA_REUSE_OPEN_CLARIFICATIONS', true),
  /** A person may keep an answer and have agents consult it before asking again. */
  mexericaSavedAnswers: bool('MEXERICA_SAVED_ANSWERS', true),
  mexericaDecisionFiles: mexericaDecisionFilesConfig(),
  mexericaReactions: mexericaReactionsConfig(),
  mexericaMcpRecoveryNotices: bool('MEXERICA_MCP_RECOVERY_NOTICES', true),
  mexericaSearch: mexericaSearchConfig(),
  mexericaXBot: mexericaXBotConfig(),
  mexericaSupportTickets: mexericaSupportTicketsConfig(),
  mexericaGmailReview: mexericaGmailReviewConfig(),
  mexericaGithubAccountRules: mexericaGithubAccountRulesConfig(),
  mexericaRuntimeReleases: mexericaRuntimeReleasesConfig(),
  mexericaSkillPacks: mexericaSkillPacksConfig(),
  mexericaCalendly: mexericaCalendlyConfig(),
  mexericaTodoist: mexericaTodoistConfig(),
  mexericaPersonalInbox: mexericaPersonalInboxConfig(),
  mexericaSleepReview: mexericaSleepReviewConfig(),
  mexericaOpenAIAsync: mexericaOpenAIAsyncConfig(),
  mexericaSkillLinks: mexericaSkillLinksConfig(),
  mexericaLinear: mexericaLinearConfig(),
  mexericaBotPacks: mexericaBotPacksConfig(),
  mexericaMail: mexericaMailConfig(),
  mexericaPluginPlatform: mexericaPluginPlatformConfig(),
  mexericaSkillsDiscover: mexericaSkillsDiscoverConfig(),
  mexericaSkillApproval: mexericaSkillApprovalConfig(),
  mexericaChatMaps: mexericaChatMapsConfig(),
  mexericaMetering: mexericaMeteringConfig(),
  mexericaTranscription: mexericaTranscriptionConfig(),
  mexericaVoice: mexericaVoiceConfig(),
  mexericaWebsearch: mexericaWebsearchConfig(),
  mexericaResearch: mexericaResearchConfig(),
  mexericaOutsideCheck: mexericaOutsideCheckConfig(),
  mexericaBotQuestions: mexericaBotQuestionsConfig(),
  mexericaImages: mexericaImagesConfig(),
  mexericaFalRequestsPerDay: falRequestsPerDay(),
  mexericaDirectSearch: mexericaDirectSearchConfig(),
  codingPlugins: {
    // All teams with the credential key by default. Allow an incremental rollout and a per-provider kill switch.
    teams: optionalList('MEXERICA_CODING_PLUGIN_TEAMS'),
    disabled: optionalList('MEXERICA_CODING_PLUGIN_DISABLED'),
  },
  mexericaWhatsapp: mexericaWhatsappConfig(),
  webhooks: webhooksConfig(),
  webrtc: webrtcConfig(),
}
