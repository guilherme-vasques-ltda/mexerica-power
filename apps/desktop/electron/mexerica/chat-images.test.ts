import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { mock, test } from 'node:test'

import type { IpcMainInvokeEvent } from 'electron'

const owner = { userId: 'owner-fixture' }
let deletionAllowed = true
const api = {
  list: mock.fn(() => null),
  prepare: mock.fn(() => ({ ok: true, approvalId: 'approval' })),
  listDirect: mock.fn(() => []),
  prepareDirect: mock.fn((_window: number, _scope: unknown, _draft: unknown) => ({
    ok: false,
    reason: 'unavailable',
  })),
  run: mock.fn((_window: number, _approvalId: string) => ({ ok: false, reason: 'cancelled' })),
  cancel: mock.fn<(windowId: number) => void>(),
  read: mock.fn(() => null),
  remove: mock.fn(() => true),
  clear: mock.fn<(owner: unknown, scope: unknown) => void>(),
}
const sender = Object.assign(new EventEmitter(), {
  getType: () => 'window',
  id: 22,
  mainFrame: { url: process.env.VITE_DEV_SERVER_URL ?? 'app://./index.html' },
})

mock.module('electron', {
  namedExports: { BrowserWindow: { fromWebContents: (contents: unknown) => contents === sender } },
})
mock.module('../main/local-runtime/index.ts', { namedExports: { chatImages: api } })
mock.module('../agent/http.ts', { namedExports: { agentAccount: () => Promise.resolve(owner) } })
mock.module('../agent/conversations.ts', {
  namedExports: {
    deleteConversation: () =>
      deletionAllowed ? Promise.resolve() : Promise.reject(new Error('Deletion is unavailable')),
  },
})

const { chatImageChannels: channels, deleteConversationWithImages } =
  await import('./chat-images.ts')
const event = { sender, senderFrame: sender.mainFrame } as unknown as IpcMainInvokeEvent
const scope = { sessionId: 'chat-fixture', teamId: 'team-fixture' }

test('embedded frames cannot list, prepare, execute, read, cancel or delete images', () => {
  const guest = { ...event, senderFrame: { url: sender.mainFrame.url } } as IpcMainInvokeEvent

  assert.equal(channels['mexerica:imageStudioList'](guest, scope), null)
  assert.deepEqual(channels['mexerica:imageStudioPrepare'](guest, scope, {}), {
    ok: false,
    reason: 'unavailable',
  })
  assert.deepEqual(channels['mexerica:imageStudioDirectList'](guest, scope), [])
  assert.deepEqual(channels['mexerica:imageStudioDirectPrepare'](guest, scope, {}), {
    ok: false,
    reason: 'unavailable',
  })
  assert.deepEqual(channels['mexerica:imageStudioRun'](guest, 'approval'), {
    ok: false,
    reason: 'unavailable',
  })
  assert.equal(channels['mexerica:imageStudioRead'](guest, scope, 'file'), null)
  assert.equal(channels['mexerica:imageStudioDelete'](guest, scope, 'file'), false)
  channels['mexerica:imageStudioCancel'](guest, 'approval')
  for (const method of [
    api.list,
    api.prepare,
    api.listDirect,
    api.prepareDirect,
    api.run,
    api.cancel,
    api.read,
    api.remove,
  ])
    assert.equal(method.mock.callCount(), 0)
})

test('the invoking window owns the request and navigation cancels it', () => {
  channels['mexerica:imageStudioPrepare'](event, scope, {})
  channels['mexerica:imageStudioDirectPrepare'](event, scope, {})
  channels['mexerica:imageStudioRun'](event, 'approval')
  sender.emit('will-navigate')
  assert.deepEqual(api.run.mock.calls[0]?.arguments, [sender.id, 'approval'])
  assert.deepEqual(api.prepareDirect.mock.calls[0]?.arguments, [sender.id, scope, {}])
  assert.deepEqual(api.cancel.mock.calls[0]?.arguments, [sender.id])
})

test('only a confirmed conversation deletion also deletes its own local images', async () => {
  deletionAllowed = false
  await assert.rejects(deleteConversationWithImages(scope.sessionId, scope.teamId))
  assert.equal(api.clear.mock.callCount(), 0)
  deletionAllowed = true
  await deleteConversationWithImages(scope.sessionId, scope.teamId)
  assert.deepEqual(api.clear.mock.calls[0]?.arguments, [owner, scope])
})
