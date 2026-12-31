// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { BrowserWindow } from 'electron'

import { mediaConfirmation, mediaResult, mediaRoute } from '../../shared/mexerica/official-mcp'
import { call } from '../atlas/client'
import { openExternal } from '../main/open-external'

import { boxAccountChannels } from './box-accounts'
import { calendlyChannels } from './calendly'
import { connectCatalogInWindow } from './catalog-in-window'
import { chatSettingsChannels } from './chat-settings'
import { botAccessChannels } from './bot-access'
import { catalogProjectChannels, startCatalogConnection } from './composio-connections'
import { teamConnectionChannels } from './composio-team'
import { answerChatConnect } from './connection-policies'
import { googleCalendarChannels, startGoogleCalendar } from './google-calendar'
import { disconnectCalendarAgent, startCalendarAgent } from './google-calendar-agent'
import { googleCalendarDataChannels } from './google-calendar-data'
import { linearChannels } from './linear'
import { startOfficialMcp } from './official-mcp'
import { officialMcpChannels } from './official-mcp-channels'
import { ottoChannels } from './otto'
import { personalInboxChannels, startPersonalInbox } from './personal-inbox'
import { startTodoist, todoistChannels } from './todoist'

import type { PrivateMedia } from '../../shared/mexerica/official-mcp'
import type { InboxSignInAgain, InboxSource } from '../../shared/mexerica/personal-inbox'
import type { TodoistPurpose } from '../../shared/mexerica/todoist'
import type { ChatConnectAnswer } from '../../src/mexerica/chat-connect/contract'
import type { BotAccessChoice } from '../../shared/mexerica/bot-access'
import type { ConnectorProbe } from '../../src/mexerica/composio/window-bridge'
import type { OfficialMcpSignInTarget } from './official-mcp'
import type { IpcMainInvokeEvent } from 'electron'

/**
 * The Mexerica Plugins card in the chat: connecting in a window over the app, then its answer. It
 * carries a project's binding, the settings card and team connections too, so the app's channel list spreads one entry.
 */
export const chatConnectChannels = {
  ...catalogProjectChannels,
  ...chatSettingsChannels,
  ...teamConnectionChannels,
  ...officialMcpChannels,
  'mexerica:titanosMedia': async (_e: unknown, input: PrivateMedia) => {
    const result = mediaResult(
      await call('POST', mediaRoute(input), input.bytes, {
        noRedirect: true,
        retry: false,
        timeoutMs: 60000,
      }),
      input.step,
    )

    if (input.step === 'prepare' && result.status === 'awaiting_confirmation')
      await openExternal(mediaConfirmation(result.uploadId))

    return result
  },
  'mexerica:officialMcpStart': (
    _e: unknown,
    teamId: string,
    provider: string,
    acceptBroad?: boolean,
    target?: OfficialMcpSignInTarget,
  ) => startOfficialMcp(teamId, provider, acceptBroad, target).then(openExternal),
  ...googleCalendarChannels,
  ...googleCalendarDataChannels,
  ...ottoChannels,
  ...boxAccountChannels,
  ...calendlyChannels,
  ...linearChannels,
  ...todoistChannels,
  ...personalInboxChannels,
  'mexerica:personalInboxStart': (
    _e: unknown,
    teamId: string,
    source: InboxSource,
    again?: InboxSignInAgain,
  ) => startPersonalInbox(teamId, source, again).then(openExternal),
  'mexerica:todoistStart': (
    _e: unknown,
    teamId: string,
    purpose: TodoistPurpose,
    bots?: BotAccessChoice,
  ) => startTodoist(teamId, purpose, bots).then(openExternal),
  'mexerica:googleCalendarStart': (_e: unknown, teamId: string) =>
    startGoogleCalendar(teamId).then(openExternal),
  'mexerica:googleCalendarAgentStart': (_e: unknown, teamId: string, accountId: string) =>
    startCalendarAgent(teamId, accountId).then(openExternal),
  'mexerica:googleCalendarAgentDisconnect': (_e: unknown, teamId: string, accountId: string) =>
    disconnectCalendarAgent(teamId, accountId),
  'atlas:startTeamConnection': (_e: unknown, teamId: string, toolkit: string, reconnect?: string) =>
    startCatalogConnection(teamId, toolkit, reconnect, undefined, 'team').then(openExternal),
  'atlas:connectCatalogInWindow': (
    e: IpcMainInvokeEvent,
    teamId: string,
    toolkit: string,
    reconnect?: string,
    space?: 'team',
  ) =>
    connectCatalogInWindow(
      teamId,
      toolkit,
      async (url, isReturn) => {
        const { openConnectWindow } = await import('./connect-window')

        return openConnectWindow(BrowserWindow.fromWebContents(e.sender), url, isReturn)
      },
      openExternal,
      reconnect,
      space === 'team' ? space : undefined,
    ),
  'atlas:startCatalogKeyConnection': (
    _e: unknown,
    teamId: string,
    toolkit: string,
    again?: string,
    bots?: BotAccessChoice,
  ) =>
    startCatalogConnection(teamId, toolkit, again, 'key', undefined, undefined, bots).then(
      openExternal,
    ),
  ...botAccessChannels,
  'atlas:chatConnectAnswer': (_e: unknown, teamId: string, answer: ChatConnectAnswer) =>
    answerChatConnect(teamId, answer),
  'mexerica:probeConnector': (_e: unknown, args: ConnectorProbe) => {
    const collection = args.provider === 'mcp' ? 'mcp-servers' : 'composio-connections'

    return call(
      'POST',
      `/teams/${encodeURIComponent(args.teamId)}/${collection}/${encodeURIComponent(args.id)}/probe`,
      { sessionId: args.sessionId },
      { retry: false, timeoutMs: 7500, noRedirect: true },
    )
  },
}
