import { ipcRenderer } from 'electron'

import type { BoxAccountBind, BoxAccountChange } from '../../shared/mexerica/box-accounts'
import type { CalendlyEffect, CalendlyNoticeSwitches } from '../../shared/mexerica/calendly'
import type {
  GoogleCalendarAccountChange,
  GoogleCalendarEventInput,
  GoogleCalendarEventRef,
} from '../../shared/mexerica/google-calendar'
import type { LinearVerb } from '../../shared/mexerica/linear'
import type {
  LinearTaskConfirmInput,
  LinearTaskPreviewInput,
} from '../../shared/mexerica/linear-task'
import type { OfficialMcpAccessReview, PrivateMedia } from '../../shared/mexerica/official-mcp'
import type { BotAccessChoice } from '../../shared/mexerica/bot-access'
import type {
  TodoistDraftAccess,
  TodoistEffect,
  TodoistProjectChoice,
  TodoistPurpose,
  TodoistResolve,
  TodoistSyncChoice,
} from '../../shared/mexerica/todoist'
import type {
  InboxMark,
  InboxReplyRequest,
  InboxSignInAgain,
  InboxSource,
} from '../../shared/mexerica/personal-inbox'
import type { ConnectorProbe } from '../../src/mexerica/composio/window-bridge'

export const catalogPreloadApi = {
  mexericaProbeConnector: (args: ConnectorProbe) =>
    ipcRenderer.invoke('mexerica:probeConnector', args),
  atlasCatalogCapabilities: () => ipcRenderer.invoke('atlas:catalogCapabilities'),
  atlasCatalogServices: (query: { q?: string; cursor?: string; team?: string; all?: true }) =>
    ipcRenderer.invoke('atlas:catalogServices', query),
  atlasCatalogConnections: (teamId: string) =>
    ipcRenderer.invoke('atlas:catalogConnections', teamId),
  atlasStartCatalogConnection: (
    teamId: string,
    toolkit: string,
    again?: string,
    bots?: BotAccessChoice,
  ) => ipcRenderer.invoke('atlas:startCatalogConnection', teamId, toolkit, again, bots),
  mexericaBotsToConfirm: (teamId: string, id?: string) =>
    ipcRenderer.invoke('mexerica:botsToConfirm', teamId, id),
  mexericaBotAccess: (teamId: string, id: string) =>
    ipcRenderer.invoke('mexerica:botAccess', teamId, id),
  mexericaWriteBotAccess: (teamId: string, id: string, choice: BotAccessChoice, revision: number) =>
    ipcRenderer.invoke('mexerica:writeBotAccess', teamId, id, choice, revision),
  atlasConnectCatalogInWindow: (
    teamId: string,
    toolkit: string,
    reconnect?: string,
    space?: 'team',
  ) => ipcRenderer.invoke('atlas:connectCatalogInWindow', teamId, toolkit, reconnect, space),
  atlasStartCatalogKeyConnection: (
    teamId: string,
    toolkit: string,
    again?: string,
    bots?: BotAccessChoice,
  ) => ipcRenderer.invoke('atlas:startCatalogKeyConnection', teamId, toolkit, again, bots),
  atlasRequestCatalogSetup: (teamId: string, toolkit: string) =>
    ipcRenderer.invoke('atlas:requestCatalogSetup', teamId, toolkit),
  mexericaTitanosMedia: (input: PrivateMedia) => ipcRenderer.invoke('mexerica:titanosMedia', input),
  mexericaOfficialMcpList: (teamId: string) =>
    ipcRenderer.invoke('mexerica:officialMcpList', teamId),
  mexericaStartOfficialMcp: (
    teamId: string,
    provider: string,
    acceptBroad?: boolean,
    target?: { add: true; bots?: BotAccessChoice } | { connection: string; privateMedia?: true },
  ) => ipcRenderer.invoke('mexerica:officialMcpStart', teamId, provider, acceptBroad, target),
  mexericaDisconnectOfficialMcp: (teamId: string, provider: string) =>
    ipcRenderer.invoke('mexerica:officialMcpDisconnect', teamId, provider),
  mexericaDisconnectOfficialMcpAccount: (teamId: string, provider: string, connection: string) =>
    ipcRenderer.invoke('mexerica:officialMcpDisconnectAccount', teamId, provider, connection),
  mexericaRenameOfficialMcp: (
    teamId: string,
    provider: string,
    connection: string,
    name: string | null,
  ) => ipcRenderer.invoke('mexerica:officialMcpRename', teamId, provider, connection, name),
  mexericaSaveOfficialMcpAccessReview: (
    teamId: string,
    provider: string,
    connection: string,
    review: OfficialMcpAccessReview,
  ) => ipcRenderer.invoke('mexerica:officialMcpAccessReview', teamId, provider, connection, review),
  mexericaSetOfficialMcpBot: (
    teamId: string,
    provider: string,
    connection: string,
    botId: string,
    allowed: boolean,
  ) =>
    ipcRenderer.invoke('mexerica:officialMcpSetBot', teamId, provider, connection, botId, allowed),
  mexericaSetOfficialMcpNewBots: (
    teamId: string,
    provider: string,
    connection: string,
    allowed: boolean,
  ) => ipcRenderer.invoke('mexerica:officialMcpSetNewBots', teamId, provider, connection, allowed),
  mexericaGoogleCalendarList: (teamId: string) =>
    ipcRenderer.invoke('mexerica:googleCalendarList', teamId),
  mexericaGoogleCalendarStart: (teamId: string) =>
    ipcRenderer.invoke('mexerica:googleCalendarStart', teamId),
  mexericaGoogleCalendarAgentStart: (teamId: string, accountId: string) =>
    ipcRenderer.invoke('mexerica:googleCalendarAgentStart', teamId, accountId),
  mexericaGoogleCalendarAgentDisconnect: (teamId: string, accountId: string) =>
    ipcRenderer.invoke('mexerica:googleCalendarAgentDisconnect', teamId, accountId),
  mexericaGoogleCalendarDisconnect: (teamId: string, accountId: string) =>
    ipcRenderer.invoke('mexerica:googleCalendarDisconnect', teamId, accountId),
  mexericaGoogleCalendarUpdateAccount: (
    teamId: string,
    accountId: string,
    change: GoogleCalendarAccountChange,
  ) => ipcRenderer.invoke('mexerica:googleCalendarUpdateAccount', teamId, accountId, change),
  mexericaGoogleCalendarCalendars: (teamId: string, accountId: string) =>
    ipcRenderer.invoke('mexerica:googleCalendarCalendars', teamId, accountId),
  mexericaGoogleCalendarEvents: (teamId: string, from: string, to: string) =>
    ipcRenderer.invoke('mexerica:googleCalendarEvents', teamId, from, to),
  mexericaGoogleCalendarCreateEvent: (
    teamId: string,
    ref: GoogleCalendarEventRef,
    input: GoogleCalendarEventInput,
  ) => ipcRenderer.invoke('mexerica:googleCalendarCreateEvent', teamId, ref, input),
  mexericaGoogleCalendarUpdateEvent: (
    teamId: string,
    ref: GoogleCalendarEventRef,
    input: GoogleCalendarEventInput,
  ) => ipcRenderer.invoke('mexerica:googleCalendarUpdateEvent', teamId, ref, input),
  mexericaGoogleCalendarDeleteEvent: (teamId: string, ref: GoogleCalendarEventRef) =>
    ipcRenderer.invoke('mexerica:googleCalendarDeleteEvent', teamId, ref),
  mexericaGoogleCalendarAddFeed: (teamId: string, feed: { name: string; url: string }) =>
    ipcRenderer.invoke('mexerica:googleCalendarAddFeed', teamId, feed),
  mexericaGoogleCalendarRenameFeed: (teamId: string, feedId: string, name: string) =>
    ipcRenderer.invoke('mexerica:googleCalendarRenameFeed', teamId, feedId, name),
  mexericaGoogleCalendarRemoveFeed: (teamId: string, feedId: string) =>
    ipcRenderer.invoke('mexerica:googleCalendarRemoveFeed', teamId, feedId),
  mexericaBoxAccountsList: (teamId: string) =>
    ipcRenderer.invoke('mexerica:boxAccountsList', teamId),
  mexericaBoxAccountBind: (teamId: string, bind: BoxAccountBind) =>
    ipcRenderer.invoke('mexerica:boxAccountBind', teamId, bind),
  mexericaBoxAccountChange: (teamId: string, id: string, change: BoxAccountChange) =>
    ipcRenderer.invoke('mexerica:boxAccountChange', teamId, id, change),
  mexericaBoxAccountRemove: (teamId: string, id: string) =>
    ipcRenderer.invoke('mexerica:boxAccountRemove', teamId, id),
  mexericaOttoList: (teamId: string) => ipcRenderer.invoke('mexerica:ottoList', teamId),
  mexericaOttoConnect: (teamId: string, key: string, name?: string, bots?: BotAccessChoice) =>
    ipcRenderer.invoke('mexerica:ottoConnect', teamId, key, name, bots),
  mexericaOttoSetNewBots: (teamId: string, id: string, allowed: boolean) =>
    ipcRenderer.invoke('mexerica:ottoSetNewBots', teamId, id, allowed),
  mexericaOttoRename: (teamId: string, id: string, name: string) =>
    ipcRenderer.invoke('mexerica:ottoRename', teamId, id, name),
  mexericaOttoRefresh: (teamId: string, id: string) =>
    ipcRenderer.invoke('mexerica:ottoRefresh', teamId, id),
  mexericaOttoSetBot: (teamId: string, id: string, botId: string, allowed: boolean) =>
    ipcRenderer.invoke('mexerica:ottoSetBot', teamId, id, botId, allowed),
  mexericaOttoDisconnect: (teamId: string, id: string) =>
    ipcRenderer.invoke('mexerica:ottoDisconnect', teamId, id),
  mexericaOttoScheduled: (teamId: string) => ipcRenderer.invoke('mexerica:ottoScheduled', teamId),
  mexericaCalendlyList: (teamId: string) => ipcRenderer.invoke('mexerica:calendlyList', teamId),
  mexericaCalendlyConnect: (teamId: string, key: string) =>
    ipcRenderer.invoke('mexerica:calendlyConnect', teamId, key),
  mexericaCalendlyRename: (teamId: string, accountId: string, name: string | null) =>
    ipcRenderer.invoke('mexerica:calendlyRename', teamId, accountId, name),
  mexericaCalendlySetBot: (
    teamId: string,
    accountId: string,
    botId: string,
    effects: CalendlyEffect[],
  ) => ipcRenderer.invoke('mexerica:calendlySetBot', teamId, accountId, botId, effects),
  mexericaCalendlySetNotices: (
    teamId: string,
    accountId: string,
    switches: CalendlyNoticeSwitches,
  ) => ipcRenderer.invoke('mexerica:calendlySetNotices', teamId, accountId, switches),
  mexericaCalendlyDisconnect: (teamId: string, accountId: string) =>
    ipcRenderer.invoke('mexerica:calendlyDisconnect', teamId, accountId),
  mexericaPersonalInboxList: (teamId: string) =>
    ipcRenderer.invoke('mexerica:personalInboxList', teamId),
  mexericaPersonalInboxStart: (teamId: string, source: InboxSource, again?: InboxSignInAgain) =>
    ipcRenderer.invoke('mexerica:personalInboxStart', teamId, source, again),
  mexericaPersonalInboxReply: (teamId: string, accountId: string, reply: InboxReplyRequest) =>
    ipcRenderer.invoke('mexerica:personalInboxReply', teamId, accountId, reply),
  mexericaPersonalInboxCheckReply: (teamId: string, operationId: string) =>
    ipcRenderer.invoke('mexerica:personalInboxCheckReply', teamId, operationId),
  mexericaPersonalInboxResolveReply: (teamId: string, operationId: string, sent: boolean) =>
    ipcRenderer.invoke('mexerica:personalInboxResolveReply', teamId, operationId, sent),
  mexericaPersonalInboxDisconnect: (teamId: string, accountId: string) =>
    ipcRenderer.invoke('mexerica:personalInboxDisconnect', teamId, accountId),
  mexericaPersonalInboxMark: (teamId: string, mark: InboxMark) =>
    ipcRenderer.invoke('mexerica:personalInboxMark', teamId, mark),
  mexericaPersonalInboxFollow: (
    teamId: string,
    accountId: string,
    key: string,
    following: boolean,
  ) => ipcRenderer.invoke('mexerica:personalInboxFollow', teamId, accountId, key, following),
  mexericaPersonalInboxFollowLink: (teamId: string, accountId: string, link: string) =>
    ipcRenderer.invoke('mexerica:personalInboxFollowLink', teamId, accountId, link),
  mexericaPersonalInboxAckGap: (teamId: string, accountId: string, until: string) =>
    ipcRenderer.invoke('mexerica:personalInboxAckGap', teamId, accountId, until),
  mexericaPersonalInboxContext: (teamId: string, accountId: string, key: string) =>
    ipcRenderer.invoke('mexerica:personalInboxContext', teamId, accountId, key),
  mexericaTodoistList: (teamId: string) => ipcRenderer.invoke('mexerica:todoistList', teamId),
  mexericaTodoistStart: (teamId: string, purpose: TodoistPurpose, bots?: BotAccessChoice) =>
    ipcRenderer.invoke('mexerica:todoistStart', teamId, purpose, bots),
  mexericaTodoistSetNewBots: (teamId: string, allowed: boolean) =>
    ipcRenderer.invoke('mexerica:todoistSetNewBots', teamId, allowed),
  mexericaTodoistDisconnect: (teamId: string, purpose: TodoistPurpose) =>
    ipcRenderer.invoke('mexerica:todoistDisconnect', teamId, purpose),
  mexericaTodoistProjects: (teamId: string, purpose: TodoistPurpose) =>
    ipcRenderer.invoke('mexerica:todoistProjects', teamId, purpose),
  mexericaTodoistSaveDraftAccess: (teamId: string, choice: TodoistDraftAccess) =>
    ipcRenderer.invoke('mexerica:todoistSaveDraftAccess', teamId, choice),
  mexericaTodoistSetProjects: (teamId: string, choice: TodoistProjectChoice) =>
    ipcRenderer.invoke('mexerica:todoistSetProjects', teamId, choice),
  mexericaTodoistSetBot: (teamId: string, botId: string, effects: TodoistEffect[]) =>
    ipcRenderer.invoke('mexerica:todoistSetBot', teamId, botId, effects),
  mexericaTodoistPreviewSync: (teamId: string, choice: TodoistSyncChoice) =>
    ipcRenderer.invoke('mexerica:todoistPreviewSync', teamId, choice),
  mexericaTodoistStartSync: (teamId: string, choice: TodoistSyncChoice & { token: string }) =>
    ipcRenderer.invoke('mexerica:todoistStartSync', teamId, choice),
  mexericaTodoistPauseSync: (teamId: string, paused: boolean) =>
    ipcRenderer.invoke('mexerica:todoistPauseSync', teamId, paused),
  mexericaTodoistSyncNow: (teamId: string) => ipcRenderer.invoke('mexerica:todoistSyncNow', teamId),
  mexericaTodoistResolve: (teamId: string, answer: TodoistResolve) =>
    ipcRenderer.invoke('mexerica:todoistResolve', teamId, answer),
  mexericaTodoistStopSync: (teamId: string) =>
    ipcRenderer.invoke('mexerica:todoistStopSync', teamId),
  mexericaLinearList: (teamId: string) => ipcRenderer.invoke('mexerica:linearList', teamId),
  mexericaLinearTaskPreview: (teamId: string, input: LinearTaskPreviewInput) =>
    ipcRenderer.invoke('mexerica:linearTaskPreview', teamId, input),
  mexericaLinearTaskConfirm: (teamId: string, input: LinearTaskConfirmInput) =>
    ipcRenderer.invoke('mexerica:linearTaskConfirm', teamId, input),
  mexericaLinearConnectKey: (teamId: string, key: string) =>
    ipcRenderer.invoke('mexerica:linearConnectKey', teamId, key),
  mexericaLinearRenameKey: (teamId: string, keyId: string, name: string | null) =>
    ipcRenderer.invoke('mexerica:linearRenameKey', teamId, keyId, name),
  mexericaLinearDisconnectKey: (teamId: string, keyId: string) =>
    ipcRenderer.invoke('mexerica:linearDisconnectKey', teamId, keyId),
  mexericaLinearSetBot: (teamId: string, accountId: string, botId: string, verbs: LinearVerb[]) =>
    ipcRenderer.invoke('mexerica:linearSetBot', teamId, accountId, botId, verbs),
  mexericaLinearSetNewBots: (teamId: string, accountId: string, verbs: LinearVerb[]) =>
    ipcRenderer.invoke('mexerica:linearSetNewBots', teamId, accountId, verbs),
}
