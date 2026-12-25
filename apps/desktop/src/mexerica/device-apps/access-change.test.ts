import assert from 'node:assert/strict'
import { test } from 'node:test'

import { accessChange, applyAccess, savedAccess } from './access-change.ts'

import type { DeviceAppGrant } from './contract.ts'

const bots = ['a', 'b', 'c', 'd'].map((sessionId) => ({ sessionId, title: sessionId }))
const grants: DeviceAppGrant[] = [
  { botId: 'b', deviceId: 'mac', app: 'calendar', access: 'read' },
  { botId: 'c', deviceId: 'mac', app: 'calendar', access: 'readWrite' },
]
const current = (botId: string) => savedAccess(grants, botId, 'mac', 'calendar')
const ids = (list: { sessionId: string }[]) => list.map(({ sessionId }) => sessionId).join('')

test('saved access is exact to the Bot, the computer and the app', () => {
  assert.equal(current('b'), 'read')
  assert.equal(current('a'), 'none')
  assert.equal(savedAccess(grants, 'b', 'other', 'calendar'), 'none')
  assert.equal(savedAccess(grants, 'b', undefined, 'calendar'), 'none')
  assert.equal(savedAccess(grants, 'b', 'mac', 'notes'), 'none')
})

test('the summary splits who gains, who loses and who stays, among the chosen Bots only', () => {
  const change = accessChange(bots, new Set(['a', 'b', 'c']), current, 'read')

  assert.deepEqual([ids(change.more), ids(change.less), ids(change.same)], ['a', 'c', 'b'])
  const none = accessChange(bots, new Set(['a', 'c', 'gone']), current, 'none')

  assert.deepEqual([ids(none.more), ids(none.less), ids(none.same)], ['', 'c', 'a'])
})

test('one refused Bot does not stop the others, and is the one returned', async () => {
  const saved: string[] = []
  let open = 0
  const failed = await applyAccess(bots, async (botId) => {
    open += 1
    assert.equal(open, 1, 'one at a time')
    await Promise.resolve()
    open -= 1
    if (botId === 'b') throw new Error('fictitious refusal')
    saved.push(botId)
  })

  assert.deepEqual(saved, ['a', 'c', 'd'])
  assert.equal(ids(failed), 'b')
})
