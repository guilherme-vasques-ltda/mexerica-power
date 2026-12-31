import assert from 'node:assert/strict'
import { test } from 'node:test'

import { applyMark, inboxCaughtUp, shownItems, unreadCount } from './view.ts'

import type { PersonalInbox } from '../../../shared/mexerica/personal-inbox.ts'

const account: PersonalInbox['accounts'][number] = {
  id: 'a1',
  source: 'asana',
  name: 'ana@example.com',
  person: 'Ana',
  workspace: 'Entregas',
  status: 'active',
  coverage: 'complete',
  checkedAt: '2026-01-01T10:00:00.000Z',
}
const item: PersonalInbox['items'][number] = {
  key: 'a1:1',
  accountId: 'a1',
  source: 'asana',
  reasons: ['assigned'],
  title: 'Conferir o pedido',
  place: 'Compras',
  at: '2026-01-01T10:00:00.000Z',
  version: 1,
  url: 'https://app.asana.com/0/1/1',
  read: false,
}
const inbox = (over: Partial<PersonalInbox> = {}): PersonalInbox => ({
  sources: [],
  accounts: [account],
  items: [],
  ...over,
})

test('caught up only when every account was read in full and nothing waits', () => {
  assert.equal(inboxCaughtUp(undefined), false)
  assert.equal(inboxCaughtUp(null), true)
  assert.equal(inboxCaughtUp(inbox()), true)
  assert.equal(inboxCaughtUp(inbox({ items: [item] })), false)
  for (const each of [
    { ...account, coverage: 'partial' as const },
    { ...account, coverage: 'unavailable' as const },
    { ...account, status: 'reconnect' as const },
  ])
    assert.equal(inboxCaughtUp(inbox({ accounts: [each] })), false)
})

test('a snoozed item is aside until its time', () => {
  const snoozed = inbox({ items: [{ ...item, snoozedUntil: '2026-01-02T00:00:00.000Z' }] })

  assert.equal(shownItems(snoozed, Date.parse('2026-01-01T00:00:00Z')).length, 0)
  assert.equal(shownItems(snoozed, Date.parse('2026-01-03T00:00:00Z')).length, 1)
})

test('marks show at once', () => {
  const start = inbox({ items: [item] })
  const mark = (action: 'read' | 'dismiss') => ({
    accountId: 'a1',
    key: 'a1:1',
    version: 1,
    action,
  })

  assert.equal(unreadCount(start), 1)
  assert.equal(unreadCount(applyMark(start, mark('read'))), 0)
  assert.equal(applyMark(start, mark('dismiss')).items.length, 0)
})
