// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { shell } from 'electron'
import { openExternal } from '../main/open-external'
import { projectMemoryChannels } from '../project-memory/service'
import { approvalDefaultChannels } from './approval-default'
import { areaPreferenceChannels } from './area-preferences'
import { attachmentUploadChannels } from './attachment-upload'
import { bergaChannels } from './berga'
import { teamChannels } from './channels'
import { botBridgeChannels } from './bot-bridge'
import { botStorageChannels } from './bot-storage'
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
import { engineUpdatesChannels } from './engine-updates-electron'
import { modelCatalogChannels } from './model-catalog'
import { usageSpikeChannels } from './usage-spike'
import { teamNoticeChannels } from './team-notice'
import { readGithubAccountRules, writeGithubAccountRules } from './github-account-rules'
import { readGmailAccounts, writeGmailAccount } from './gmail-accounts'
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
import { keptChatsChannels } from './kept-chats/channels'
import { offlineOutboxChannels } from './offline-outbox-channels'
import { personalNotesChannels } from './personal-notes'
import { personalPeopleChannels } from './personal-people'
import { personalTasksChannels } from './personal-tasks'
import { projectChannels } from './projects'
import { terminalKeyChannels } from './terminal-key-channels'
import { voiceChannels } from './voice-realtime'
import { taskCompletionChannels } from './task-completion'
import { memoryCenterChannels } from './memory-center'
import { memoryMethodChannels } from './memory-methods'
import { mcpExtrasChannels } from './mcp-extras'
import { gmailReviewChannels } from './gmail-reviews'
import { chatSummaryChannels } from './chat-summary'
import { returnReminderChannels } from './return-reminder/channels'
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

/** The app-level IPC channels the web page needs as soon as it starts. */
export const mexericaCoreAppChannels = {
  ...clockChannels,
  ...approvalDefaultChannels,
  ...modelCatalogChannels,
  ...usageSpikeChannels,
  ...teamNoticeChannels,
  ...projectMemoryChannels,
  ...voiceChannels,
  ...botStorageChannels,
  ...bergaChannels,
  ...mailChannels,
  'mexerica:mailSignIn': (_event: unknown, userId: string, teamId: string, input: SignInInput) =>
    startMailSignIn(userId, teamId, input).then(openExternal),
  ...botBridgeChannels,
  ...homeChannels,
  ...teamChannels,
  ...legalConsentChannels,
  ...projectChannels,
  ...personalTasksChannels,
  ...personalPeopleChannels,
  ...personalNotesChannels,
  ...areaPreferenceChannels,
  ...taskCompletionChannels,
  ...engineUpdatesChannels,
  ...terminalKeyChannels,
  // What an open conversation asks for: the page opens the last one with the first screen.
  ...memoryCenterChannels,
  ...memoryMethodChannels,
  ...mcpExtrasChannels,
  ...gmailReviewChannels,
  ...chatSummaryChannels,
  ...returnReminderChannels,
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
  ...attachmentUploadChannels,
  ...offlineOutboxChannels,
  ...keptChatsChannels,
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
