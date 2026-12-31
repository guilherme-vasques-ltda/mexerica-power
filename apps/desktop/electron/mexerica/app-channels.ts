// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { shell } from 'electron'

import { showOnScreenChannels } from '../main/mexerica/show-on-screen/bridge.ts'
import { openExternal } from '../main/open-external'
import { projectMemoryChannels } from '../project-memory/service'

import { agentExchangeChannels } from './agent-exchanges'
import { agentCredentialChannels } from './agent-credentials/channels'
import { approvalDefaultChannels } from './approval-default'
import { areaPreferenceChannels } from './area-preferences'
import { attachmentUploadChannels } from './attachment-upload'
import { bergaChannels } from './berga'
import { botBridgeChannels } from './bot-bridge'
import { botDataChannels } from './bot-data/channels'
import { botStorageChannels } from './bot-storage'
import { pagesChannels } from './pages'
import { checkpointChannels } from './checkpoints/channels'
import { chatConnectChannels } from './chat-connect-channels'
import { clockChannels } from './clock-format'
import * as catalog from './composio-connections'
import { readConnectionNames, renameConnection } from './connection-names'
import { appWindow } from './app-window'
import {
  readDefaultModelCatalog,
  readTeamDefaultModel,
  saveTeamDefaultModel,
} from './team-default-model'
import { readConnectionPolicies, writeConnectionPolicy } from './connection-policies'
import { deliverablesExportChannels } from './deliverables-export'
import { engineUpdatesChannels } from './engine-updates-electron'
import { equivalentModelChannels } from './equivalent-models'
import { modelCatalogChannels } from './model-catalog'
import { autoCompactionChannels } from './auto-compaction'
import { chatSummaryChannels } from './chat-summary'
import { quickQuestionChannels } from './quick-question'
import { replySuggestionChannels } from './reply-suggestions'
import { usageSpikeChannels } from './usage-spike'
import { responseStyleChannels } from './response-style'
import { botInterviewChannels } from './bot-interview'
import { teamNoticeChannels } from './team-notice'
import { instructionReviewChannels } from './instruction-review'
import { instructionCompareChannels } from './instruction-compare'
import { instructionVersionsChannels } from './instruction-versions'
import { readGithubAccountRules, writeGithubAccountRules } from './github-account-rules'
import { readGmailAccounts, writeGmailAccount } from './gmail-accounts'
import { gmailReviewChannels } from './gmail-reviews'
import {
  accountSocialLinks,
  connectAccountSocialLink,
  connectGoogle,
  disconnectGoogle,
  googleLinkStatus,
  removeAccountSocialLink,
} from './google-link'
import { homeChannels } from './home'
import { legalConsentChannels } from './legal-consent'
import { mailChannels } from './mail'
import { startMailSignIn } from './mail-sign-in'
import { mcpExtrasChannels } from './mcp-extras'
import { mcpIconChannels } from './mcp-icons'
import { memoryCenterChannels } from './memory-center'
import { memoryMethodChannels } from './memory-methods'
import { metaPdfChannels } from './meta-pdf-channels.ts'
import { botInitiativeChannels } from './bot-initiative'
import { noticeSilenceChannels } from './notice-silence'
import { keptChatsChannels } from './kept-chats/channels'
import { returnReminderChannels } from './return-reminder/channels'
import { offlineOutboxChannels } from './offline-outbox-channels'
import { personalNotesChannels } from './personal-notes'
import { personalPeopleChannels } from './personal-people'
import { personalTasksChannels } from './personal-tasks'
import { pluginComponentChannels } from './plugin-components-electron'
import { pluginChannels } from './plugins'
import { privateRoomChannels } from './private-room-channels'
import { projectChannels } from './projects'
import { responsesAttachmentChannels } from './responses-attachment-channels'
import { terminalBrowserChannels } from './terminal-browser-channels'
import { terminalKeyChannels } from './terminal-key-channels'
import { vaultEntryChannels } from './vault-entries/channels'
import { vaultFileChannels } from './vault-entries/file-channels'
import { vaultPasswordChannels } from './vault-password/channels'
import { vaultRestartChannels } from './vault-restart'
import { vaultTotpChannels } from './vault-totp/channels'
import { vaultTrustChannels } from './vault-trust-channels'
import { connectedAppsChannels } from './connected-apps'
import { mcpCallAuditChannels } from './mcp-call-audit'
import { publicBotsChannels } from './public-bots'
import { markUnreadChannels } from './mark-unread'
import { compactChannels } from './compact'
import { rewindChannels } from './rewind'
import { searchChannels } from './search'
import { selectedVideoHistoryChannels } from './video-attachments/history'
import { voiceChannels } from './voice-realtime'
import { taskCompletionChannels } from './task-completion'

import type { SignInInput } from '../../shared/mexerica/mail-contract'
import type {
  ConnectionNameTarget,
  ConnectionRenameChange,
} from '../../src/mexerica/connection-names'
import type { BotAccessChoice } from '../../shared/mexerica/bot-access'
import type { ConnectionPolicyChange } from '../../src/mexerica/connection-policy-contract'
import type { ModelScope, TeamDefaultModel } from '../../shared/mexerica/team-default-model'
import type { GmailChange } from '../../src/mexerica/gmail-contract'
import type { IpcMainInvokeEvent } from 'electron'

/** The app-level IPC channels Mexerica adds to the Desktop main process. */
export const mexericaAppChannels = {
  ...clockChannels,
  ...approvalDefaultChannels,
  ...agentCredentialChannels,
  ...equivalentModelChannels,
  ...modelCatalogChannels,
  ...autoCompactionChannels,
  ...chatSummaryChannels,
  ...quickQuestionChannels,
  ...replySuggestionChannels,
  ...usageSpikeChannels,
  ...responseStyleChannels,
  ...agentExchangeChannels,
  ...teamNoticeChannels,
  ...instructionReviewChannels,
  ...botInterviewChannels,
  ...instructionCompareChannels,
  ...instructionVersionsChannels,
  ...memoryCenterChannels,
  ...memoryMethodChannels,
  ...projectMemoryChannels,
  ...voiceChannels,
  ...showOnScreenChannels,
  ...botStorageChannels,
  ...pagesChannels,
  ...botDataChannels,
  ...bergaChannels,
  ...pluginChannels,
  ...mailChannels,
  'mexerica:mailSignIn': (_event: unknown, userId: string, teamId: string, input: SignInInput) =>
    startMailSignIn(userId, teamId, input).then(openExternal),
  ...botBridgeChannels,
  ...homeChannels,
  ...legalConsentChannels,
  ...mcpIconChannels,
  ...projectChannels,
  ...deliverablesExportChannels,
  ...personalTasksChannels,
  ...personalPeopleChannels,
  ...personalNotesChannels,
  ...areaPreferenceChannels,
  ...botInitiativeChannels,
  ...noticeSilenceChannels,
  ...taskCompletionChannels,
  ...searchChannels,
  ...mcpCallAuditChannels,
  ...publicBotsChannels,
  ...connectedAppsChannels,
  ...compactChannels,
  ...rewindChannels,
  ...markUnreadChannels,
  ...privateRoomChannels,
  ...vaultEntryChannels(),
  ...vaultRestartChannels(),
  ...vaultPasswordChannels(),
  ...vaultFileChannels(),
  ...vaultTotpChannels(),
  ...vaultTrustChannels,
  ...engineUpdatesChannels,
  ...pluginComponentChannels,
  ...terminalBrowserChannels,
  ...terminalKeyChannels,
  'atlas:gmailAccounts': (_e: unknown, teamId: string, botId?: string) =>
    readGmailAccounts(teamId, botId),
  'atlas:writeGmailAccount': (_e: unknown, teamId: string, change: GmailChange) =>
    writeGmailAccount(teamId, change),
  'atlas:catalogCapabilities': () => catalog.readCatalogCapabilities(),
  'atlas:catalogServices': (
    _e: unknown,
    query: { q?: string; cursor?: string; team?: string; all?: true },
  ) => catalog.listCatalogServices(query),
  'atlas:catalogConnections': (_e: unknown, teamId: string) =>
    catalog.listCatalogConnections(teamId),
  'atlas:startCatalogConnection': (
    _e: unknown,
    teamId: string,
    toolkit: string,
    again?: string,
    bots?: BotAccessChoice,
  ) =>
    catalog
      .startCatalogConnection(teamId, toolkit, again, undefined, undefined, undefined, bots)
      .then(openExternal),
  ...chatConnectChannels,
  ...gmailReviewChannels,
  ...mcpExtrasChannels,
  ...attachmentUploadChannels,
  ...checkpointChannels,
  ...responsesAttachmentChannels,
  ...selectedVideoHistoryChannels,
  ...metaPdfChannels,
  ...offlineOutboxChannels,
  ...keptChatsChannels,
  ...returnReminderChannels,
  'atlas:googleLinkStatus': () => googleLinkStatus(),
  'atlas:connectGoogle': () => connectGoogle(),
  'atlas:disconnectGoogle': () => disconnectGoogle(),
  'mexerica:accountSocialLinks': () => accountSocialLinks(),
  'mexerica:connectAccountSocialLink': (_e: unknown, provider: string) =>
    connectAccountSocialLink(provider),
  'mexerica:removeAccountSocialLink': (_e: unknown, provider: string) =>
    removeAccountSocialLink(provider),
  'atlas:catalogConnectionAsNew': (_e: unknown, state: string) =>
    catalog.completeCatalogConnectionAsNew(state),
  'atlas:waitingCatalogConnections': (_e: unknown, teamId: string) =>
    catalog.waitingCatalogConnections(teamId),
  'atlas:forgetCatalogConnection': (_e: unknown, state: string) =>
    catalog.forgetCatalogConnection(state),
  'atlas:removeCatalogConnection': (_e: unknown, teamId: string, id: string) =>
    catalog.removeCatalogConnection(teamId, id),
  'atlas:connectionNames': (_e: unknown, target: ConnectionNameTarget) =>
    readConnectionNames(target),
  'atlas:renameConnection': (
    _e: unknown,
    target: ConnectionNameTarget,
    change: ConnectionRenameChange,
  ) => renameConnection(target, change),
  'atlas:githubAccountRules': (_e: unknown, teamId: string) => readGithubAccountRules(teamId),
  'atlas:writeGithubAccountRules': (_e: unknown, teamId: string, input: unknown) =>
    writeGithubAccountRules(teamId, input),
  'mexerica:teamDefaultModel': (event: IpcMainInvokeEvent, scope: ModelScope) =>
    appWindow(event) ? readTeamDefaultModel(scope) : { state: 'ended' },
  'mexerica:defaultModelCatalog': (
    event: IpcMainInvokeEvent,
    scope: ModelScope,
    runtimeId: string,
  ) => (appWindow(event) ? readDefaultModelCatalog(scope, runtimeId) : { state: 'ended' }),
  'mexerica:saveTeamDefaultModel': (
    event: IpcMainInvokeEvent,
    scope: ModelScope,
    value: TeamDefaultModel | null,
  ) => (appWindow(event) ? saveTeamDefaultModel(scope, value) : { state: 'ended' }),
  'atlas:connectionPolicies': (_e: unknown, teamId: string, botId: string) =>
    readConnectionPolicies(teamId, botId),
  'atlas:writeConnectionPolicy': (_e: unknown, teamId: string, change: ConnectionPolicyChange) =>
    writeConnectionPolicy(teamId, change),
  'mexerica:flushStorage': (event: IpcMainInvokeEvent) => {
    if (appWindow(event)) event.sender.session.flushStorageData()
  },
  'app:openScreenRecordingSettings': () =>
    process.platform === 'darwin'
      ? shell.openExternal(
          'x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture',
        )
      : Promise.resolve(),
}
