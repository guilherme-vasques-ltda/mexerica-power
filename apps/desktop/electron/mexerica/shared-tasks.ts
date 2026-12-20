import { accountSignal, signedIn, stillCurrent } from '../account-request.ts'
import { broadcast } from '../agent/notify.ts'
import { authSession } from '../auth-session.ts'
import { CLIENT_VERSION_HEADER, CLIENT_VERSION_VALUE } from '../client-version.ts'

import { appWindow } from './app-window.ts'

import type {
  TaskOperation,
  TaskResult,
  TaskScope,
} from '../../src/mexerica/shared-tasks/contract.ts'
import type { IpcMainInvokeEvent } from 'electron'

const objectId = /^[a-f0-9]{24}$/u

export function sharedTaskRequestPath(op: TaskOperation) {
  switch (op.kind) {
    case 'capability':
    case 'recipients':
      return `/${op.kind}`
    case 'list':
    case 'create':
      return ''
    case 'detail':
    case 'change':
    case 'seen':
      if (typeof op.id !== 'string' || !objectId.test(op.id)) break

      return op.kind === 'detail' ? `/${op.id}` : `/${op.id}/${op.kind}`
  }

  throw new Error('Invalid shared task request')
}

authSession.subscribe((account) => broadcast('shared-tasks:scope', account.epoch))

async function requestSharedTasks(scope: TaskScope, op: TaskOperation): Promise<TaskResult> {
  try {
    const account = await signedIn()

    if (
      scope.epoch !== account.epoch ||
      scope.userId !== account.userId ||
      typeof scope.teamId !== 'string' ||
      !objectId.test(scope.teamId)
    )
      return { ok: false, status: 401 }
    const route = `/teams/${scope.teamId}/mexerica-shared-tasks${sharedTaskRequestPath(op)}`
    const body = 'body' in op ? JSON.stringify(op.body) : undefined
    const response = await fetch(`${account.api}${route}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        authorization: `Bearer ${account.token}`,
        [CLIENT_VERSION_HEADER]: CLIENT_VERSION_VALUE,
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      redirect: 'error',
      cache: 'no-store',
      body,
      signal: accountSignal(account, 12_000),
    })

    stillCurrent(account)
    if (!response.ok) return { ok: false, status: response.status }
    const value: unknown = await response.json()

    stillCurrent(account)

    return { ok: true, value }
  } catch {
    return { ok: false, status: 0 }
  }
}

export const sharedTaskChannels = {
  'shared-tasks:get-scope': (event: IpcMainInvokeEvent) =>
    appWindow(event) ? authSession.context().epoch : null,
  'shared-tasks:request': (event: IpcMainInvokeEvent, scope: TaskScope, op: TaskOperation) =>
    appWindow(event) ? requestSharedTasks(scope, op) : { ok: false, status: 401 },
}
