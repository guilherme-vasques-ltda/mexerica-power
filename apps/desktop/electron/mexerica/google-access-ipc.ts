import { owner } from '../main/local-ipc-owner.ts'
import { googleAccess } from '../main/local-runtime/index.ts'
import { ipcContext } from '../main/project-workspace-ipc.ts'
import { onPageGone } from '../page-owner.ts'

import { engineWindow } from './app-window.ts'

import type { IpcMainInvokeEvent } from 'electron'

type Action = 'read' | 'declare' | 'revoke'
const piConnection = /^key-[a-z0-9-]{1,64}$/u
const connection = /^engine-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u

function request(action: Action) {
  return async (event: IpcMainInvokeEvent, teamId: string, id: unknown, input?: unknown) => {
    if (!engineWindow(event) || typeof id !== 'string')
      throw new Error('Google access declaration unavailable')
    const pi = piConnection.test(id)

    if (!pi && !connection.test(id)) throw new Error('Google access declaration unavailable')
    let gone = false
    const release = onPageGone(owner(event), () => {
      gone = true
    })

    try {
      const { account, guard } = await ipcContext(event, teamId, () => gone)

      if (!account.userId) throw new Error('Google access declaration unavailable')
      const context = { owner: account.userId, server: account.api, teamId, guard }
      const result = pi
        ? await (
            await import('./pi-connections.ts')
          ).changePiGoogleAccess(event, action, context, id, input)
        : await googleAccess[action](context, id, input)

      guard()

      return result
    } finally {
      release()
    }
  }
}

export const googleAccessChannels = {
  'agent:googleAccessRead': request('read'),
  'agent:googleAccessDeclare': request('declare'),
  'agent:googleAccessRevoke': request('revoke'),
}
