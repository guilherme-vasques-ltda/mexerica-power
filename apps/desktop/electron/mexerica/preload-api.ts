// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint-disable max-lines -- the file was at the limit; the machine memory API adds its lines */
import { profilesApi } from './browser-profiles/preload'
import { ipcRenderer } from 'electron'

import {
  BROWSER_AUDIBILITY_CHANNEL,
  BROWSER_POPUP_AUDIO_CHANNEL,
} from '../../shared/mexerica/browser-audio'

import { agentExchangesPreloadApi } from './agent-exchanges-preload'
import { agentCredentialsPreloadApi } from './agent-credentials/preload'
import { approvalDefaultPreloadApi } from './approval-default-preload'
import { audioToolsPreloadApi, voiceCostPreloadApi } from './audio-tools-preload'
import { autoCompactionPreloadApi } from './auto-compaction-preload'
import { usageSpikePreloadApi } from './usage-spike-preload'
import { botConnectorsPreloadApi } from './bot-connectors-preload'
import { botTopicsPreloadApi } from './bot-topics-preload'
import { catalogPreloadApi } from './catalog-preload'
import { chatPreviewsPreloadApi } from './chat-previews-preload'
import { checkpointsPreloadApi } from './checkpoints-preload'
import { terminalKeyPreloadApi } from './terminal-key-preload'
import { computerUsePreloadApi } from './computer-use-preload'
import { computerWaitPreloadApi } from './computer-wait-preload'
import { connectedAppsPreloadApi } from './connected-apps-preload'
import { deviceAppsPreloadApi } from './device-apps-preload'
import { enginePreload } from './engine-preload'
import { engineUpdatesPreloadApi } from './engine-updates-preload'
import { equivalentModelPreloadApi } from './equivalent-models-preload'
import { localDictationPreloadApi } from './local-dictation/preload'
import { modelCatalogPreloadApi } from './model-catalog-preload'
import { channelsPreloadApi } from './channels-preload'
import { chatSummaryPreloadApi } from './chat-summary-preload'
import { quickQuestionPreloadApi } from './quick-question-preload'
import { replySuggestionsPreloadApi } from './reply-suggestions-preload'
import { responseStylePreloadApi } from './response-style-preload'
import { botInterviewPreloadApi } from './bot-interview-preload'
import { savedAnswersPreloadApi } from './saved-answers-preload'
import { guestFoldersPreloadApi } from './guest-folders/preload'
import { teamNoticePreloadApi } from './team-notice-preload'
import { instructionReviewPreloadApi } from './instruction-review-preload'
import { instructionComparePreloadApi } from './instruction-compare-preload'
import { instructionVersionsPreloadApi } from './instruction-versions-preload'
import { gmailReviewPreloadApi } from './gmail-review-preload'
import { homePreloadApi } from './home-preload'
import { boxIdlePreloadApi } from './box-idle-preload'
import { machineMemoryPreloadApi } from './machine-memory-preload'
import { mcpExtrasPreloadApi } from './mcp-extras-preload'
import { mcpIconsPreloadApi } from './mcp-icons-preload'
import { memoryPreloadApi } from './memory-preload'
import { botInitiativePreloadApi } from './bot-initiative-preload'
import { noticeSilencePreloadApi } from './notice-silence-preload'
import { personalAreasPreloadApi } from './personal-areas-preload'
import { pluginComponentsPreloadApi } from './plugin-components-preload'
import { mailPreloadApi } from './mail-preload'
import { pluginsPreloadApi } from './plugins-preload'
import { projectsPreloadApi } from './projects-preload'
import { publicSearchPreloadApi } from './public-search-preload'
import { sealedPreloadApi } from './sealed-preload'
import { mcpCallAuditPreloadApi } from './mcp-call-audit-preload'
import { outsideCheckPreloadApi } from './outside-check-preload'
import { imagesPreloadApi } from './images-preload'
import { videoFramePreloadApi } from './video-frame-preload'
import { publicBotsPreloadApi } from './public-bots-preload'
import { researchPreloadApi } from './research-preload'
import { markUnreadPreloadApi } from './mark-unread-preload'
import { compactPreloadApi } from './compact-preload'
import { rewindPreloadApi } from './rewind-preload'
import { searchPreloadApi } from './search-preload'
import { sessionRecentsPreloadApi } from './session-recents-preload'
import { sharedTasksPreloadApi } from './shared-tasks-preload'
import { skillApprovalPreloadApi } from './skill-approval-preload'
import { skillAlertsPreloadApi } from './skill-alerts-preload'
import { skillCheckupPreloadApi } from './skill-checkup-preload'
import { skillTrialPreloadApi } from './skill-trial-preload'
import { skillLinksPreloadApi } from './skill-links-preload'
import { skillsDiscoverPreloadApi } from './skills-discover-preload'
import { storagePreloadApi } from './storage-preload'
import { supportPreloadApi } from './support-preload'
import { transcriptionPreloadApi } from './transcription-preload'
import { reservedBotsPreloadApi } from './reserved-bots-preload'
import { specialistsPreloadApi } from './specialists-preload'
import { planFirstPreloadApi } from './plan-first-preload'
import { turnPausePreloadApi } from './turn-pause-preload'
import { whatsappPreloadApi } from './whatsapp-preload'

import type { AdminOp } from '../../src/mexerica/admin/contract'
import type { ChatConnectAnswer } from '../../src/mexerica/chat-connect/contract'
import type { ChatSettingsDecision } from '../../src/mexerica/chat-settings/contract'
import type { CatalogProject } from '../../src/mexerica/composio/contract'
import type {
  ConnectionNameTarget,
  ConnectionRenameChange,
} from '../../src/mexerica/connection-names'
import type { ConnectionPolicyChange } from '../../src/mexerica/connection-policy-contract'
import type { ModelScope, TeamDefaultModel } from '../../shared/mexerica/team-default-model'
import type { GmailChange } from '../../src/mexerica/gmail-contract'
import type { SkillPackScope } from '../../src/mexerica/skill-packs/contract'
import type { PlanArgs } from '../../src/mexerica/task-plan/contract'

type Subscribe = (channel: string, cb: (payload: unknown) => void) => () => void
/** The bridge calls Mexerica adds to the Desktop window API (see src/mexerica/window-api.ts). */
export function mexericaPreloadApi(subscribeDeepLink: Subscribe) {
  return {
    ...profilesApi,
    mexericaSetBrowserPopupAudio: (guestId: number, muted: boolean) =>
      ipcRenderer.send(BROWSER_POPUP_AUDIO_CHANNEL, guestId, muted),
    onMexericaBrowserAudibility: (callback: (guestId: number, audible: boolean) => void) => {
      const listener = (_event: unknown, guestId: number, audible: boolean) =>
        callback(guestId, audible)

      ipcRenderer.on(BROWSER_AUDIBILITY_CHANNEL, listener)

      return () => ipcRenderer.off(BROWSER_AUDIBILITY_CHANNEL, listener)
    },
    ...equivalentModelPreloadApi,
    ...modelCatalogPreloadApi,
    ...autoCompactionPreloadApi,
    ...channelsPreloadApi,
    ...chatSummaryPreloadApi,
    ...quickQuestionPreloadApi,
    ...replySuggestionsPreloadApi,
    ...usageSpikePreloadApi,
    ...responseStylePreloadApi,
    ...teamNoticePreloadApi,
    ...instructionReviewPreloadApi,
    ...botInterviewPreloadApi,
    ...savedAnswersPreloadApi,
    ...guestFoldersPreloadApi,
    ...instructionComparePreloadApi,
    ...instructionVersionsPreloadApi,
    ...approvalDefaultPreloadApi,
    ...agentCredentialsPreloadApi,
    ...memoryPreloadApi,
    atlasGmailAccounts: (teamId: string, botId?: string) =>
      ipcRenderer.invoke('atlas:gmailAccounts', teamId, botId),
    atlasWriteGmailAccount: (teamId: string, change: GmailChange) =>
      ipcRenderer.invoke('atlas:writeGmailAccount', teamId, change),
    atlasConnectionPolicies: (teamId: string, botId: string) =>
      ipcRenderer.invoke('atlas:connectionPolicies', teamId, botId),
    atlasWriteConnectionPolicy: (teamId: string, change: ConnectionPolicyChange) =>
      ipcRenderer.invoke('atlas:writeConnectionPolicy', teamId, change),
    atlasGoogleLinkStatus: () => ipcRenderer.invoke('atlas:googleLinkStatus'),
    atlasConnectGoogle: () => ipcRenderer.invoke('atlas:connectGoogle'),
    atlasDisconnectGoogle: () => ipcRenderer.invoke('atlas:disconnectGoogle'),
    mexericaAccountSocialLinks: () => ipcRenderer.invoke('mexerica:accountSocialLinks'),
    mexericaConnectAccountSocialLink: (provider: string) =>
      ipcRenderer.invoke('mexerica:connectAccountSocialLink', provider),
    mexericaRemoveAccountSocialLink: (provider: string) =>
      ipcRenderer.invoke('mexerica:removeAccountSocialLink', provider),
    ...catalogPreloadApi,
    ...gmailReviewPreloadApi,
    ...mcpExtrasPreloadApi,
    atlasChatConnectAnswer: (teamId: string, answer: ChatConnectAnswer) =>
      ipcRenderer.invoke('atlas:chatConnectAnswer', teamId, answer),
    mexericaChatSettingsCapabilities: () => ipcRenderer.invoke('mexerica:chatSettingsCapabilities'),
    mexericaSettingProposal: (id: string, locale?: string) =>
      ipcRenderer.invoke('mexerica:settingProposal', id, locale),
    mexericaDecideSettingProposal: (
      id: string,
      decision: 'approve' | 'refuse',
      card: ChatSettingsDecision,
      locale?: string,
    ) => ipcRenderer.invoke('mexerica:decideSettingProposal', id, decision, card, locale),
    atlasBindCatalogProject: (teamId: string, id: string, project: CatalogProject) =>
      ipcRenderer.invoke('atlas:bindCatalogProject', teamId, id, project),
    atlasCatalogConnectionAsNew: (state: string) =>
      ipcRenderer.invoke('atlas:catalogConnectionAsNew', state),
    atlasWaitingCatalogConnections: (teamId: string) =>
      ipcRenderer.invoke('atlas:waitingCatalogConnections', teamId),
    atlasForgetCatalogConnection: (state: string) =>
      ipcRenderer.invoke('atlas:forgetCatalogConnection', state),
    atlasRemoveCatalogConnection: (teamId: string, id: string) =>
      ipcRenderer.invoke('atlas:removeCatalogConnection', teamId, id),
    atlasTeamConnections: (teamId: string) => ipcRenderer.invoke('atlas:teamConnections', teamId),
    atlasStartTeamConnection: (teamId: string, toolkit: string, reconnect?: string) =>
      ipcRenderer.invoke('atlas:startTeamConnection', teamId, toolkit, reconnect),
    atlasSetTeamConnectionMembers: (
      teamId: string,
      id: string,
      memberAllowList: string[],
      listRevision: number,
    ) =>
      ipcRenderer.invoke(
        'atlas:setTeamConnectionMembers',
        teamId,
        id,
        memberAllowList,
        listRevision,
      ),
    atlasRemoveTeamConnection: (teamId: string, id: string) =>
      ipcRenderer.invoke('atlas:removeTeamConnection', teamId, id),
    atlasGithubAppReady: (teamId: string) => ipcRenderer.invoke('atlas:githubAppReady', teamId),
    atlasShareRequests: (teamId: string) => ipcRenderer.invoke('atlas:shareRequests', teamId),
    atlasRequestShare: (teamId: string, id: string) =>
      ipcRenderer.invoke('atlas:requestShare', teamId, id),
    atlasApproveShare: (teamId: string, connectionId: string, revision: number, name?: string) =>
      ipcRenderer.invoke('atlas:approveShare', teamId, connectionId, revision, name),
    atlasDeclineShare: (teamId: string, connectionId: string) =>
      ipcRenderer.invoke('atlas:declineShare', teamId, connectionId),
    atlasUnshareConnection: (teamId: string, connectionId: string) =>
      ipcRenderer.invoke('atlas:unshareConnection', teamId, connectionId),
    onCatalogConnectionDeepLink: (cb: (payload: unknown) => void) =>
      subscribeDeepLink('deep-link:catalog-connection', cb),
    onOfficialMcpDeepLink: (cb: (payload: unknown) => void) =>
      subscribeDeepLink('deep-link:official-mcp', cb),
    onGoogleCalendarDeepLink: (cb: (payload: unknown) => void) =>
      subscribeDeepLink('deep-link:google-calendar', cb),
    onTodoistDeepLink: (cb: (payload: unknown) => void) =>
      subscribeDeepLink('deep-link:todoist', cb),
    onPersonalInboxDeepLink: (cb: (payload: unknown) => void) =>
      subscribeDeepLink('deep-link:personal-inbox', cb),
    onMailSignIn: (cb: (payload: unknown) => void) =>
      subscribeDeepLink('deep-link:mail-sign-in', cb),
    onGoogleCalendarAgentDeepLink: (cb: (payload: unknown) => void) =>
      subscribeDeepLink('deep-link:google-calendar-agent', cb),
    atlasConnectionNames: (target: ConnectionNameTarget) =>
      ipcRenderer.invoke('atlas:connectionNames', target),
    atlasRenameConnection: (target: ConnectionNameTarget, change: ConnectionRenameChange) =>
      ipcRenderer.invoke('atlas:renameConnection', target, change),
    atlasGithubAccountRules: (teamId: string): Promise<unknown> =>
      ipcRenderer.invoke('atlas:githubAccountRules', teamId),
    atlasWriteGithubAccountRules: (teamId: string, input: unknown): Promise<unknown> =>
      ipcRenderer.invoke('atlas:writeGithubAccountRules', teamId, input),
    mexericaTeamDefaultModel: (scope: ModelScope) =>
      ipcRenderer.invoke('mexerica:teamDefaultModel', scope),
    mexericaDefaultModelCatalog: (scope: ModelScope, runtimeId: string) =>
      ipcRenderer.invoke('mexerica:defaultModelCatalog', scope, runtimeId),
    mexericaSaveTeamDefaultModel: (scope: ModelScope, value: TeamDefaultModel | null) =>
      ipcRenderer.invoke('mexerica:saveTeamDefaultModel', scope, value),
    mexericaVoiceCapabilities: (teamId?: string) =>
      ipcRenderer.invoke('mexerica:voiceCapabilities', teamId),
    mexericaVoiceKeys: () => ipcRenderer.invoke('mexerica:voiceKeys'),
    mexericaSaveVoiceKey: (provider: string, key: string) =>
      ipcRenderer.invoke('mexerica:saveVoiceKey', provider, key),
    mexericaTestVoiceKey: (provider: string) =>
      ipcRenderer.invoke('mexerica:testVoiceKey', provider),
    mexericaRemoveVoiceKey: (provider: string) =>
      ipcRenderer.invoke('mexerica:removeVoiceKey', provider),
    mexericaSpeak: (
      requestId: string,
      provider: string,
      text: string,
      choice?: { model: string | null; voice: string },
      reserveRevision?: string,
      account?: string,
      catalogVersion?: 1,
    ) =>
      ipcRenderer.invoke(
        'mexerica:speak',
        requestId,
        provider,
        text,
        choice,
        reserveRevision,
        account,
        catalogVersion,
      ),
    mexericaSpeakAsBot: (
      requestId: string,
      teamId: string,
      botId: string,
      text: string,
      ifRevision: string,
      reserveRevision?: string,
      account?: string,
    ) =>
      ipcRenderer.invoke(
        'mexerica:speakAsBot',
        requestId,
        teamId,
        botId,
        text,
        ifRevision,
        reserveRevision,
        account,
      ),
    mexericaVoiceReserve: (area: string, account: string) =>
      ipcRenderer.invoke('mexerica:voiceReserve', area, account),
    mexericaSaveVoiceReserve: (area: string, value: unknown, revision: string, account: string) =>
      ipcRenderer.invoke('mexerica:saveVoiceReserve', area, value, revision, account),
    mexericaReadVoicePreview: (requestId: string, choice: unknown, language: string) =>
      ipcRenderer.invoke('mexerica:readVoicePreview', requestId, choice, language),
    mexericaReadModelPreview: (
      requestId: string,
      choice: unknown,
      language: string,
      account: string,
    ) => ipcRenderer.invoke('mexerica:readModelPreview', requestId, choice, language, account),
    mexericaSpeechVoices: () => ipcRenderer.invoke('mexerica:speechVoices'),
    mexericaBotVoices: (teamId: string, botIds: string[]) =>
      ipcRenderer.invoke('mexerica:botVoices', teamId, botIds),
    mexericaBotVoice: (teamId: string, botId: string) =>
      ipcRenderer.invoke('mexerica:botVoice', teamId, botId),
    mexericaSaveBotVoice: (teamId: string, botId: string, voice: unknown) =>
      ipcRenderer.invoke('mexerica:saveBotVoice', teamId, botId, voice),
    mexericaBotVoiceArea: (teamId: string, botId: string, area: string, version?: 1) =>
      ipcRenderer.invoke('mexerica:botVoiceArea', teamId, botId, area, version),
    mexericaBotVoiceAreaList: (teamId: string, area: string, botIds: string[], version?: 1) =>
      ipcRenderer.invoke('mexerica:botVoiceAreaList', teamId, area, botIds, version),
    mexericaSaveBotVoiceArea: (
      teamId: string,
      botId: string,
      area: string,
      body: unknown,
      version?: 1,
    ) => ipcRenderer.invoke('mexerica:saveBotVoiceArea', teamId, botId, area, body, version),
    mexericaSaveBotVoiceAreaBatch: (teamId: string, area: string, body: unknown, version?: 1) =>
      ipcRenderer.invoke('mexerica:saveBotVoiceAreaBatch', teamId, area, body, version),
    mexericaSaveSpeechVoice: (provider: string, choice: { model: string | null; voice: string }) =>
      ipcRenderer.invoke('mexerica:saveSpeechVoice', provider, choice),
    mexericaTranscribe: (
      account: string,
      provider: string,
      file: { filename: string; bytes: Uint8Array; contentType?: string },
      prompt?: string,
      reserveRevision?: string,
      requestId?: string,
      language?: string,
      model?: string,
    ) =>
      ipcRenderer.invoke(
        'mexerica:transcribe',
        account,
        provider,
        file,
        prompt,
        reserveRevision,
        requestId,
        language,
        model,
      ),
    mexericaTranscribeOnServer: (
      account: string,
      teamId: string,
      file: { filename: string; bytes: Uint8Array; contentType?: string },
      prompt?: string,
      requestId?: string,
    ) =>
      ipcRenderer.invoke('mexerica:transcribeOnServer', account, teamId, file, prompt, requestId),
    mexericaTranscribeAsNuphos: (
      account: string,
      teamId: string,
      file: { filename: string; bytes: Uint8Array; contentType?: string },
      prompt?: string,
    ) => ipcRenderer.invoke('mexerica:transcribeAsNuphos', account, teamId, file, prompt),
    mexericaDictationAccount: () => ipcRenderer.invoke('mexerica:dictationAccount'),
    mexericaStopSpeaking: (requestId: string) =>
      ipcRenderer.invoke('mexerica:stopSpeaking', requestId),
    mexericaReadingStarted: () => ipcRenderer.invoke('mexerica:readingStarted'),
    mexericaLiveCallOptions: (provider: string) =>
      ipcRenderer.invoke('mexerica:liveCallOptions', provider),
    mexericaLiveCallPreview: (
      requestId: string,
      provider: string,
      voice: string,
      language: string,
      model?: string,
      direction?: unknown,
    ) =>
      ipcRenderer.invoke(
        'mexerica:liveCallPreview',
        requestId,
        provider,
        voice,
        language,
        model,
        direction,
      ),
    mexericaStopLiveCallPreview: (requestId: string) =>
      ipcRenderer.invoke('mexerica:stopLiveCallPreview', requestId),
    mexericaVoiceRequests: (sessionId: string, teamId?: string, remove?: true) =>
      ipcRenderer.invoke('mexerica:voiceRequests', sessionId, teamId, remove),
    mexericaLiveCallStart: (callKey: string, request: unknown) =>
      ipcRenderer.invoke('mexerica:liveCallStart', callKey, request),
    mexericaLiveCallSend: (callKey: string, message: unknown) =>
      ipcRenderer.invoke('mexerica:liveCallSend', callKey, message),
    mexericaLiveCallHangup: (callKey: string) =>
      ipcRenderer.invoke('mexerica:liveCallHangup', callKey),
    onMexericaLiveCallEvent: (cb: (callKey: string, event: unknown) => void) => {
      const handler = (_e: unknown, callKey: string, event: unknown) => cb(callKey, event)

      ipcRenderer.on('mexerica:liveCallEvent', handler)

      return () => {
        ipcRenderer.removeListener('mexerica:liveCallEvent', handler)
      }
    },
    mexericaGeminiTerms: () => ipcRenderer.invoke('mexerica:geminiTerms'),
    mexericaAcceptGeminiTerms: (version: number) =>
      ipcRenderer.invoke('mexerica:acceptGeminiTerms', version),
    mexericaGeminiBot: () => ipcRenderer.invoke('mexerica:geminiBot'),
    mexericaChooseGeminiBot: (version: number, allowed: boolean) =>
      ipcRenderer.invoke('mexerica:chooseGeminiBot', version, allowed),
    onMexericaStopReading: (cb: () => void) => {
      const handler = () => cb()

      ipcRenderer.on('mexerica:stopReading', handler)

      return () => {
        ipcRenderer.removeListener('mexerica:stopReading', handler)
      }
    },
    ...storagePreloadApi,
    ...pluginsPreloadApi,
    ...mailPreloadApi,
    ...botConnectorsPreloadApi,
    ...homePreloadApi,
    ...mcpIconsPreloadApi,
    ...skillAlertsPreloadApi,
    ...skillCheckupPreloadApi,
    ...skillTrialPreloadApi,
    ...skillLinksPreloadApi,
    ...skillsDiscoverPreloadApi,
    ...skillApprovalPreloadApi,
    ...chatPreviewsPreloadApi,
    ...publicSearchPreloadApi,
    ...projectsPreloadApi,
    ...searchPreloadApi,
    ...mcpCallAuditPreloadApi,
    ...publicBotsPreloadApi,
    ...connectedAppsPreloadApi,
    ...compactPreloadApi,
    ...rewindPreloadApi,
    ...markUnreadPreloadApi,
    mexericaTaskPlan: (...args: PlanArgs) => ipcRenderer.invoke('agent:mexericaTaskPlan', ...args),
    ...sharedTasksPreloadApi,
    ...personalAreasPreloadApi,
    ...botInitiativePreloadApi,
    ...noticeSilencePreloadApi,
    ...checkpointsPreloadApi,
    ...terminalKeyPreloadApi,
    mexericaQueueCapabilities: () => ipcRenderer.invoke('agent:mexericaQueueCapabilities'),
    mexericaReorderQueue: (sessionId: string, ids: string[], teamId?: string) =>
      ipcRenderer.invoke('agent:mexericaReorderQueue', sessionId, ids, teamId),
    ...sessionRecentsPreloadApi,
    ...botTopicsPreloadApi,
    ...computerWaitPreloadApi,
    ...planFirstPreloadApi,
    ...turnPausePreloadApi,
    ...audioToolsPreloadApi,
    ...localDictationPreloadApi,
    ...researchPreloadApi,
    ...outsideCheckPreloadApi,
    ...imagesPreloadApi,
    ...videoFramePreloadApi,
    ...voiceCostPreloadApi,
    ...transcriptionPreloadApi,
    ...computerUsePreloadApi,
    ...machineMemoryPreloadApi,
    ...boxIdlePreloadApi,
    mexericaSkillPackCapabilities: (teamId: string) =>
      ipcRenderer.invoke('mexerica:skillPackCapabilities', teamId),
    mexericaSkillPacks: (teamId: string, scope?: SkillPackScope) =>
      ipcRenderer.invoke('mexerica:skillPacks', teamId, scope),
    mexericaSkillPackPreview: (teamId: string, id: string, scope?: SkillPackScope) =>
      ipcRenderer.invoke('mexerica:skillPackPreview', teamId, id, scope),
    mexericaSkillPackInstall: (
      teamId: string,
      id: string,
      input: { commitSha: string; names: string[]; reviewId: string },
      scope?: SkillPackScope,
    ) => ipcRenderer.invoke('mexerica:skillPackInstall', teamId, id, input, scope),
    mexericaSkillPackUpdates: (teamId: string, id: string, scope?: SkillPackScope) =>
      ipcRenderer.invoke('mexerica:skillPackUpdates', teamId, id, scope),
    mexericaSkillPackUpdate: (
      teamId: string,
      id: string,
      input: {
        names: string[]
        overwriteEdited: string[]
        commits: Record<string, string>
        reviewId: string
      },
      scope?: SkillPackScope,
    ) => ipcRenderer.invoke('mexerica:skillPackUpdate', teamId, id, input, scope),
    mexericaSkillPackRemove: (
      teamId: string,
      id: string,
      names: string[] | undefined,
      scope?: SkillPackScope,
    ) => ipcRenderer.invoke('mexerica:skillPackRemove', teamId, id, names, scope),
    mexericaReactionCapabilities: () => ipcRenderer.invoke('agent:mexericaReactionCapabilities'),
    ...supportPreloadApi,
    mexericaAdmin: (op: AdminOp) => ipcRenderer.invoke('mexerica:admin', op),
    ...enginePreload,
    mexericaAiModels: (userId: string) => ipcRenderer.invoke('agent:mexericaAiModels', userId),
    mexericaConnectComputer: () => ipcRenderer.invoke('agent:mexericaConnectComputer'),
    mexericaBotReactions: () => ipcRenderer.invoke('agent:mexericaBotReactions'),
    mexericaSetBotReactions: (on: boolean) =>
      ipcRenderer.invoke('agent:mexericaSetBotReactions', on),
    mexericaDeviceAppsCapabilities: () =>
      ipcRenderer.invoke('agent:mexericaDeviceAppsCapabilities'),
    mexericaDeviceAppsPersonalComputers: (teamId: string, userId: string) =>
      ipcRenderer.invoke('agent:mexericaDeviceAppsPersonalComputers', teamId, userId),
    mexericaDeviceAppsAccountDevices: (teamId: string, userId: string) =>
      ipcRenderer.invoke('agent:mexericaDeviceAppsAccountDevices', teamId, userId),
    mexericaDeviceAppsSkyberga: (teamId: string, userId: string, deviceId: string) =>
      ipcRenderer.invoke('agent:mexericaDeviceAppsSkyberga', teamId, userId, deviceId),
    mexericaDeviceAppsGrants: (botId?: string) =>
      ipcRenderer.invoke('agent:mexericaDeviceAppsGrants', botId),
    mexericaDeviceAppsSetGrant: (input: unknown) =>
      ipcRenderer.invoke('agent:mexericaDeviceAppsSetGrant', input),
    mexericaDeviceAppsDecide: (cardId: string, decision: string) =>
      ipcRenderer.invoke('agent:mexericaDeviceAppsDecide', cardId, decision),
    mexericaDeviceAppsThisMac: () => ipcRenderer.invoke('agent:mexericaDeviceAppsThisMac'),
    mexericaDeviceAppsRequestAccess: (app: string) =>
      ipcRenderer.invoke('agent:mexericaDeviceAppsRequestAccess', app),
    mexericaDeviceAppsOpenSettings: (app: string) =>
      ipcRenderer.invoke('agent:mexericaDeviceAppsOpenSettings', app),
    ...deviceAppsPreloadApi,
    ...whatsappPreloadApi(),
    ...reservedBotsPreloadApi(),
    ...specialistsPreloadApi(),
    ...sealedPreloadApi,
    ...engineUpdatesPreloadApi,
    ...pluginComponentsPreloadApi,
    ...agentExchangesPreloadApi,
  }
}
