import { metaImages } from '../main/local-runtime/index.ts'
import { ipcContext } from '../main/project-workspace-ipc.ts'
import { onPageGone } from '../page-owner.ts'

import { engineWindow } from './app-window.ts'

import type { IpcMainInvokeEvent } from 'electron'

type Action = 'read' | 'connect' | 'revoke'
const unavailable = { status: 'unavailable' } as const

function request(action: Action) {
  return async (event: IpcMainInvokeEvent, teamId: unknown, input?: unknown) => {
    if (!engineWindow(event) || typeof teamId !== 'string') return unavailable
    const page = new AbortController()
    const release = onPageGone(event.sender, () => page.abort())

    try {
      const { account, guard } = await ipcContext(event, teamId, () => page.signal.aborted)

      if (!account.userId) return unavailable
      const context = {
        owner: account.userId,
        server: account.api,
        teamId,
        signal: AbortSignal.any([account.signal, page.signal]),
        guard,
      }
      const result = await metaImages[action](context, input)

      guard()

      return result
    } catch {
      return unavailable
    } finally {
      release()
    }
  }
}

export const metaImageChannels = {
  'mexerica:imageStudioMetaRead': request('read'),
  'mexerica:imageStudioMetaConnect': request('connect'),
  'mexerica:imageStudioMetaRevoke': request('revoke'),
}
