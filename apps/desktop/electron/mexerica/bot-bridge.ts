// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { BrowserWindow } from 'electron'

import { bridgeRequest, botSetupPage } from '../../shared/mexerica/bot-bridge.ts'
import { agentAccount, callJson } from '../agent/http.ts'
import { openExternal } from '../main/open-external.ts'

import { appWindow } from './app-window.ts'

import type { IpcMainInvokeEvent } from 'electron'

export const botBridgeChannels = {
  'mexerica:botBridge': async (
    event: IpcMainInvokeEvent,
    teamId: string,
    op: unknown,
    scope?: { epoch?: number; userId?: string },
  ) => {
    const { path, body } = bridgeRequest(teamId, op)
    const account = await agentAccount()

    if (
      body.kind.startsWith('capy-') &&
      (!appWindow(event) || scope?.epoch !== account.epoch || scope.userId !== account.userId)
    )
      throw new Error('Capy account changed')
    return callJson('POST', path, body, 30_000, account)
  },
  // Only to make setup easier: the provider's own page in a window of the app, nothing driven.
  'mexerica:openBotSetup': async (event: IpcMainInvokeEvent, provider: unknown) => {
    const page = botSetupPage(provider)
    const { openConnectWindow } = await import('./connect-window.ts')
    const outcome = await openConnectWindow(
      BrowserWindow.fromWebContents(event.sender),
      page.url,
      () => false,
      { title: page.title, width: 960 },
    )

    if (outcome && 'browser' in outcome) await openExternal(page.url)
  },
}
