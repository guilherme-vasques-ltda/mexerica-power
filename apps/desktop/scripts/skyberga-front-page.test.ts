import assert from 'node:assert/strict'
import { test } from 'node:test'

import { frontPageLease } from '../chrome-extension/mexerica/front-page.ts'
import type { FrontPage } from '../chrome-extension/mexerica/front-page.ts'

const original: FrontPage = {
  installation: 'profile-a',
  windowId: 10,
  tabId: 11,
  documentId: 'document-a',
  origin: 'https://example.test',
  native: { pid: 20, started: 'a', windowId: 21, stepTab: 'a' },
}

const changes: [string, FrontPage | null][] = [
  ['profile', { ...original, installation: 'profile-b' }],
  ['browser window', { ...original, windowId: 22 }],
  ['tab', { ...original, tabId: 12 }],
  ['document', { ...original, documentId: 'document-b' }],
  ['site', { ...original, origin: 'https://example.org' }],
  ['process', { ...original, native: { ...original.native, pid: 30 } }],
  ['process restart', { ...original, native: { ...original.native, started: 'b' } }],
  ['native window', { ...original, native: { ...original.native, windowId: 33 } }],
  ['native tab', { ...original, native: { ...original.native, stepTab: 'b' } }],
  ['missing sample', null],
]

for (const [name, changed] of changes) {
  test(`an admitted page cannot act after a change of ${name}`, () => {
    const lease = frontPageLease(original, 10, () => 1)
    const send = () => assert.fail('should not act')

    assert.equal(lease.current(original, true), true)
    assert.deepEqual(lease.once('click', changed, true, send), { dispatched: false })
    assert.deepEqual(lease.once('click', original, true, send), { dispatched: false })
  })
}

test('an expired or revoked lease stays closed without a write to storage', () => {
  let now = 1
  const lease = frontPageLease(original, 10, () => now)
  const other = frontPageLease(original, 10, () => now)

  assert.equal(lease.current(original, false), false)
  assert.equal(lease.current(original, true), false)
  now = 10
  assert.equal(other.current(original, true), false)
  now = 1
  assert.equal(other.current(original, true), false)
})

test('a lost answer cannot send the same step a second time', () => {
  const lease = frontPageLease(original, 10, () => 1)
  let sent = 0

  assert.throws(() =>
    lease.once('click', original, true, () => {
      sent++
      throw new Error('No answer')
    }),
  )
  assert.deepEqual(
    lease.once('click', original, true, () => sent++),
    { dispatched: false },
  )
  assert.equal(sent, 1)
})
