// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ipcRenderer } from 'electron'

import { deviceAppsPreloadApi } from './device-apps-preload'
import { enginePreload } from './engine-preload'
import { engineUpdatesPreloadApi } from './engine-updates-preload'
import { homePreloadApi } from './home-preload'
import { memoryPreloadApi } from './memory-preload'
import { pluginsPreloadApi } from './plugins-preload'
import { sealedPreloadApi } from './sealed-preload'
import { projectsPreloadApi } from './projects-preload'
import { storagePreloadApi } from './storage-preload'

import type { AdminOp } from '../../src/mexerica/admin/contract'
import type { BergaOperation } from '../../src/mexerica/berga/contract'
import type { BotTools } from '../../src/mexerica/bot-tools/client'
import type { ChatConnectAnswer } from '../../src/mexerica/chat-connect/contract'
import type { ChatSettingsDecision } from '../../src/mexerica/chat-settings/contract'
import type { CatalogProject } from '../../src/mexerica/composio/contract'
import type {
  ConnectionNameTarget,
  ConnectionRenameChange,
} from '../../src/mexerica/connection-names'
import type { ConnectionPolicyChange } from '../../src/mexerica/connection-policy-contract'
import type { GmailChange } from '../../src/mexerica/gmail-contract'
import type { AttachmentUpload } from '../../src/mexerica/files/attachment-upload'
import type { OutboxCommand, OutboxLocation } from '../../src/mexerica/files/offline-outbox'
import type { SkillPackScope } from '../../src/mexerica/skill-packs/contract'
import type { PlanArgs } from '../../src/mexerica/task-plan/contract'
import type { WhatsappOp } from '../../src/mexerica/whatsapp/client'

type Subscribe = (channel: string, cb: (payload: unknown) => void) => () => void
/** The bridge calls Mexerica adds to the Desktop window API (see src/mexerica/window-api.ts). */
export function mexericaPreloadApi(subscribeDeepLink: Subscribe) {
  return {
    ...memoryPreloadApi,
    mexericaAttachmentScope: (userId: string) =>
      ipcRenderer.invoke('mexerica:attachmentScope', userId),
    mexericaOfflineOutbox: (location: OutboxLocation, command: OutboxCommand, scope: string) =>
      ipcRenderer.invoke('mexerica:offlineOutbox', location, command, scope),
    mexericaUploadAttachment: (request: AttachmentUpload) =>
      ipcRenderer.invoke('mexerica:uploadAttachment', request),
    mexericaCancelAttachment: (id: string) => ipcRenderer.invoke('mexerica:cancelAttachment', id),
    onMexericaAttachmentProgress: (cb: (payload: unknown) => void) => {
      const listener = (_: unknown, payload: unknown) => cb(payload)

      ipcRenderer.on('mexerica:attachmentProgress', listener)

      return () => ipcRenderer.removeListener('mexerica:attachmentProgress', listener)
    },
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
    atlasCatalogCapabilities: () => ipcRenderer.invoke('atlas:catalogCapabilities'),
    atlasCatalogServices: (query: { q?: string; cursor?: string; team?: string }) =>
      ipcRenderer.invoke('atlas:catalogServices', query),
    atlasCatalogConnections: (teamId: string) =>
      ipcRenderer.invoke('atlas:catalogConnections', teamId),
    atlasStartCatalogConnection: (teamId: string, toolkit: string, again?: string) =>
      ipcRenderer.invoke('atlas:startCatalogConnection', teamId, toolkit, again),
    atlasConnectCatalogInWindow: (teamId: string, toolkit: string) =>
      ipcRenderer.invoke('atlas:connectCatalogInWindow', teamId, toolkit),
    atlasStartCatalogKeyConnection: (teamId: string, toolkit: string, again?: string) =>
      ipcRenderer.invoke('atlas:startCatalogKeyConnection', teamId, toolkit, again),
    atlasRequestCatalogSetup: (teamId: string, toolkit: string) =>
      ipcRenderer.invoke('atlas:requestCatalogSetup', teamId, toolkit),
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
    atlasConnectionNames: (target: ConnectionNameTarget) =>
      ipcRenderer.invoke('atlas:connectionNames', target),
    atlasRenameConnection: (target: ConnectionNameTarget, change: ConnectionRenameChange) =>
      ipcRenderer.invoke('atlas:renameConnection', target, change),
    mexericaVoiceCapabilities: () => ipcRenderer.invoke('mexerica:voiceCapabilities'),
    mexericaVoiceKeys: () => ipcRenderer.invoke('mexerica:voiceKeys'),
    mexericaSaveVoiceKey: (provider: string, key: string) =>
      ipcRenderer.invoke('mexerica:saveVoiceKey', provider, key),
    mexericaTestVoiceKey: (provider: string) =>
      ipcRenderer.invoke('mexerica:testVoiceKey', provider),
    mexericaRemoveVoiceKey: (provider: string) =>
      ipcRenderer.invoke('mexerica:removeVoiceKey', provider),
    mexericaTranscriptionCapabilities: () =>
      ipcRenderer.invoke('mexerica:transcriptionCapabilities'),
    mexericaTranscriptionKeys: () => ipcRenderer.invoke('mexerica:transcriptionKeys'),
    mexericaSaveTranscriptionKey: (key: string) =>
      ipcRenderer.invoke('mexerica:saveTranscriptionKey', key),
    mexericaTestTranscriptionKey: () => ipcRenderer.invoke('mexerica:testTranscriptionKey'),
    mexericaRemoveTranscriptionKey: () => ipcRenderer.invoke('mexerica:removeTranscriptionKey'),
    mexericaTranscriptionUsage: () => ipcRenderer.invoke('mexerica:transcriptionUsage'),
    mexericaSpeak: (
      requestId: string,
      provider: string,
      text: string,
      choice?: { model: string | null; voice: string },
    ) => ipcRenderer.invoke('mexerica:speak', requestId, provider, text, choice),
    mexericaSpeechVoices: () => ipcRenderer.invoke('mexerica:speechVoices'),
    mexericaSaveSpeechVoice: (provider: string, choice: { model: string | null; voice: string }) =>
      ipcRenderer.invoke('mexerica:saveSpeechVoice', provider, choice),
    mexericaTranscribe: (
      account: string,
      provider: string,
      file: { filename: string; bytes: Uint8Array; contentType?: string },
      prompt?: string,
    ) => ipcRenderer.invoke('mexerica:transcribe', account, provider, file, prompt),
    mexericaTranscribeOnServer: (
      account: string,
      teamId: string,
      file: { filename: string; bytes: Uint8Array; contentType?: string },
      prompt?: string,
    ) => ipcRenderer.invoke('mexerica:transcribeOnServer', account, teamId, file, prompt),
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
    ) =>
      ipcRenderer.invoke('mexerica:liveCallPreview', requestId, provider, voice, language, model),
    mexericaStopLiveCallPreview: (requestId: string) =>
      ipcRenderer.invoke('mexerica:stopLiveCallPreview', requestId),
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
    mexericaBerga: (teamId: string, op: BergaOperation) =>
      ipcRenderer.invoke('mexerica:berga', teamId, op),
    ...homePreloadApi,
    ...projectsPreloadApi,
    mexericaTaskPlan: (...args: PlanArgs) => ipcRenderer.invoke('agent:mexericaTaskPlan', ...args),
    mexericaQueueCapabilities: () => ipcRenderer.invoke('agent:mexericaQueueCapabilities'),
    mexericaReorderQueue: (sessionId: string, ids: string[], teamId?: string) =>
      ipcRenderer.invoke('agent:mexericaReorderQueue', sessionId, ids, teamId),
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
    mexericaAdmin: (op: AdminOp) => ipcRenderer.invoke('mexerica:admin', op),
    ...enginePreload,
    mexericaAiModels: (userId: string) => ipcRenderer.invoke('agent:mexericaAiModels', userId),
    mexericaConnectComputer: () => ipcRenderer.invoke('agent:mexericaConnectComputer'),
    mexericaBotReactions: () => ipcRenderer.invoke('agent:mexericaBotReactions'),
    mexericaSetBotReactions: (on: boolean) =>
      ipcRenderer.invoke('agent:mexericaSetBotReactions', on),
    mexericaDeviceAppsCapabilities: () =>
      ipcRenderer.invoke('agent:mexericaDeviceAppsCapabilities'),
    mexericaDeviceAppsGrants: (botId: string) =>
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
    ...sealedPreloadApi,
    ...engineUpdatesPreloadApi,
  }
}

function whatsappPreloadApi() {
  return {
    mexericaWhatsappCapabilities: () => ipcRenderer.invoke('mexerica:whatsappCapabilities'),
    mexericaWhatsapp: (teamId: string, botId: string, op: WhatsappOp) =>
      ipcRenderer.invoke('mexerica:whatsapp', teamId, botId, op),
    mexericaWhatsappPairStart: (teamId: string, botId: string) =>
      ipcRenderer.invoke('mexerica:whatsappPairStart', teamId, botId),
    mexericaWhatsappPairStop: (botId: string) =>
      ipcRenderer.invoke('mexerica:whatsappPairStop', botId),
    mexericaBotToolsOffer: () => ipcRenderer.invoke('mexerica:botToolsOffer'),
    mexericaBotTools: (botId: string) => ipcRenderer.invoke('mexerica:botTools', botId),
    mexericaSaveBotTools: (botId: string, tools: BotTools) =>
      ipcRenderer.invoke('mexerica:saveBotTools', botId, tools),
    onMexericaWhatsappPairing: (cb: (message: unknown) => void) => {
      const handler = (_e: unknown, message: unknown) => cb(message)

      ipcRenderer.on('mexerica:whatsappPairing', handler)

      return () => {
        ipcRenderer.removeListener('mexerica:whatsappPairing', handler)
      }
    },
  }
}
