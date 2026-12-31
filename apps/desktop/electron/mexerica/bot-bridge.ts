// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { BrowserWindow } from 'electron'

import { bridgeRequest, botSetupPage } from '../../shared/mexerica/bot-bridge.ts'
import { agentAccount, callJson } from '../agent/http.ts'
import { openExternal } from '../main/open-external.ts'

import { appWindow } from './app-window.ts'

import type { IpcMainInvokeEvent } from 'electron'

/**
 * A file that changed is answered as a value: an error's text may be printed, and this one
 * carries the file's name.
 */
function changedFile(error: unknown) {
  const { code, details } = error as { code?: unknown; details?: { file?: unknown } }

  if (code === 'capy_file_changed' && details?.file) return { changed: details.file }
  throw error
}

export const botBridgeChannels = {
  'mexerica:botBridge': async (
    event: IpcMainInvokeEvent,
    teamId: string,
    op: unknown,
    scope?: { epoch?: number; userId?: string },
  ) => {
    const { path, body } = bridgeRequest(teamId, op)
    const account = await agentAccount()

    const personal = body.kind.startsWith('capy-') || scope !== undefined
    const window = personal ? appWindow(event) : null

    if (
      personal &&
      (!window ||
        typeof scope?.epoch !== 'number' ||
        typeof scope.userId !== 'string' ||
        typeof account.userId !== 'string' ||
        scope.epoch !== account.epoch ||
        scope.userId !== account.userId)
    )
      throw new Error('Capy account changed')
    const response = await callJson(
      'POST',
      path,
      body,
      // Saving a file waits for the server to fetch it.
      body.kind === 'capy-save-file' ? 150_000 : 30_000,
      account,
    ).catch(changedFile)

    if (personal && appWindow(event) !== window) throw new Error('Capy window changed')

    return response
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
