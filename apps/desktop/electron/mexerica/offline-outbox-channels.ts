import { join } from 'node:path'

import { app, safeStorage } from 'electron'

import { signedIn, stillCurrent } from '../account-request'
import { call } from '../atlas/client'

import { attachmentScope } from './draft-scope'
import { offlineOutbox } from './offline-outbox'

import type {
  OutboxCommand,
  OutboxLocation,
  OutboxReply,
} from '../../src/mexerica/files/offline-outbox'

const bounded = (value: unknown) =>
  typeof value === 'string' && /^[a-zA-Z0-9_-]{1,160}$/u.test(value)

function store() {
  if (
    !safeStorage.isEncryptionAvailable() ||
    (process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text')
  )
    throw new Error('Secure local storage is unavailable')

  return offlineOutbox(join(app.getPath('userData'), 'offline-outbox-v1'), {
    seal: (value) => safeStorage.encryptString(value),
    open: (bytes) => safeStorage.decryptString(bytes),
  })
}

export const offlineOutboxChannels = {
  'mexerica:offlineOutbox': async (
    _: unknown,
    location: OutboxLocation,
    command: OutboxCommand,
    expectedScope: string,
  ): Promise<OutboxReply> => {
    const account = await signedIn()

    if (
      !account.userId ||
      account.userId !== location.userId ||
      attachmentScope(account) !== expectedScope ||
      !bounded(location.teamId) ||
      !bounded(location.sessionId)
    )
      throw new Error('Offline draft scope is unavailable')
    const queue = store()
    const scope = {
      hub: account.api,
      userId: account.userId,
      teamId: location.teamId,
      sessionId: location.sessionId,
    }

    if (command.type === 'enqueue') {
      if (typeof command.text !== 'string') throw new Error('Message cannot be queued')
      await queue.enqueue(scope, command.text)
    }
    if (command.type === 'discard' && bounded(command.id)) await queue.remove(scope, command.id)
    if (command.type === 'reconcile' && bounded(command.id)) {
      const path = `/agent/conversations/${encodeURIComponent(location.sessionId)}`
      const team = `teamId=${encodeURIComponent(location.teamId)}`
      const options = { account, retry: false, noRedirect: true, timeoutMs: 5000 }
      const [page, pending] = await Promise.all([
        call<{ messages: { id?: string; role?: string }[] }>(
          'GET',
          `${path}?${team}&tail=100`,
          undefined,
          options,
        ).catch(() => null),
        call<{ messages: { id?: string; mine?: boolean }[] }>(
          'GET',
          `${path}/queue?${team}`,
          undefined,
          options,
        ).catch(() => null),
      ])

      if (
        page?.messages.some(({ id, role }) => id === command.id && role === 'user') ||
        pending?.messages.some(({ id, mine }) => id === command.id && mine === true)
      )
        await queue.remove(scope, command.id)
    }
    const item =
      command.type === 'claim' && bounded(command.id) ? await queue.claim(scope, command.id) : null
    const items = await queue.list(scope)

    stillCurrent(account)

    return { items, ...(item ? { claimed: { item, scope: attachmentScope(account) } } : {}) }
  },
}
