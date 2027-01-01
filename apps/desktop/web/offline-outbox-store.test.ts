import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'

import { eraseOutbox, outboxStore } from './offline-outbox-store.ts'

import type { KeptSend } from '../electron/mexerica/offline-outbox.ts'

// Entries are the object's own keys, as in a browser.
class Storage {
  getItem(key: string) {
    return Object.hasOwn(this, key) ? (this as unknown as Record<string, string>)[key]! : null
  }
  setItem(key: string, value: string) {
    Object.assign(this, { [key]: value })
  }
  removeItem(key: string) {
    Reflect.deleteProperty(this, key)
  }
}
const scope = { userId: 'ana', hub: 'hub', teamId: 'team', sessionId: 'chat' }
const send = (id: string, text = 'hello'): KeptSend => ({
  id,
  state: 'offline',
  createdAt: Date.now(),
  message: { id, role: 'user', parts: [{ type: 'text', text }] },
  request: {},
  first: false,
  files: [],
})
const store = outboxStore()

beforeEach(() => {
  Object.assign(globalThis, { localStorage: new Storage() })
})

test('messages stay in order, once each, for the account that wrote them', async () => {
  await store.enqueue(scope, send('one'))
  await Promise.all([store.enqueue(scope, send('two')), store.enqueue(scope, send('one'))])
  assert.deepEqual(
    (await store.list(scope)).map(({ id }) => id),
    ['one', 'two'],
  )
  assert.deepEqual(await store.all({ hub: 'hub', userId: 'bia' }), [])
  assert.equal((await store.all(scope))[0]!.scope.sessionId, 'chat')
  await store.remove(scope, 'one')
  assert.equal(await store.update(scope, 'one', { state: 'failed' }), false)
  assert.equal(await store.update(scope, 'two', { state: 'unconfirmed' }), true)
  assert.equal((await store.list(scope))[0]!.state, 'unconfirmed')
})

test('a conversation with too much waiting refuses the next message', async () => {
  for (let index = 0; index < 20; index++) await store.enqueue(scope, send(String(index)))
  await assert.rejects(store.enqueue(scope, send('more')))
  await assert.rejects(store.enqueue({ ...scope, sessionId: 'b' }, send('big', 'x'.repeat(3e6))))
})

test('signing out erases the messages and nothing else', async () => {
  localStorage.setItem('other', 'kept')
  await store.enqueue(scope, send('one'))
  await store.enqueue({ ...scope, userId: 'bia' }, send('two'))
  await store.eraseExcept(({ userId }) => userId === 'ana')
  assert.deepEqual(await store.ids(), ['one'])
  eraseOutbox()
  assert.deepEqual(Object.keys(localStorage), ['other'])
})
