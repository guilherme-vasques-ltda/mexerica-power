import assert from 'node:assert/strict'
import { test } from 'node:test'

import { archivedAtLabel, archivedRows, knownSubtotal } from './archivedChatsList.ts'

import type { AgentConversation, AgentConversationsPage } from '../../api'

const DAY = 24 * 60 * 60 * 1000

test('archive time reads relative to now', () => {
  assert.equal(archivedAtLabel(new Date().toISOString()), 'Archived just now')
  assert.equal(archivedAtLabel(new Date(Date.now() - 3 * DAY).toISOString()), 'Archived 3 days ago')
})

test('a missing or unreadable archive time still labels the row', () => {
  assert.equal(archivedAtLabel(undefined), 'Archived')
  assert.equal(archivedAtLabel('not a date'), 'Archived')
})

const owner = { id: 'viewer', name: 'Viewer', email: '', avatarURL: '' }
const chat = (sessionId: string, changes?: Partial<AgentConversation>): AgentConversation => ({
  sessionId,
  owner,
  isOwner: true,
  title: sessionId,
  firstMessage: '',
  messageCount: 0,
  createdAt: new Date().toISOString(),
  lastActiveAt: new Date().toISOString(),
  ...changes,
})
const page = (
  conversations: AgentConversation[],
  archivedStorage?: AgentConversationsPage['archivedStorage'],
): AgentConversationsPage => ({ conversations, archivedStorage, hasMore: false, nextCursor: null })

test('only listed owned items contribute known bytes, once across overlapping pages', () => {
  const bot = chat('bot')
  const rows = archivedRows(
    [
      page([bot, chat('old-server'), chat('shared', { isOwner: false })], {
        bot: { bytes: 23, partial: false },
        other: { bytes: 10_000, partial: false },
        shared: { bytes: 20_000, partial: false },
      }),
      page([bot, chat('partial')], {
        bot: { bytes: 23, partial: false },
        partial: { bytes: 77, partial: true },
      }),
    ],
    'viewer',
  )

  assert.deepEqual(
    rows.map(({ usage }) => usage),
    [{ bytes: 23, partial: false }, undefined, undefined, { bytes: 77, partial: true }],
  )
  assert.equal(knownSubtotal(rows), 100)
})

test('unavailable, malformed and foreign account measurements are not zero', () => {
  const pages = [page([chat('bot')], { bot: { bytes: 0, partial: true } })]
  const empty = [page([chat('bot')], { bot: { bytes: 0, partial: false } })]

  assert.equal(knownSubtotal(archivedRows(pages, 'viewer')), undefined)
  assert.equal(knownSubtotal(archivedRows(empty, 'another-viewer')), undefined)
  assert.equal(knownSubtotal(archivedRows(empty, 'viewer')), 0)
  assert.equal(knownSubtotal(archivedRows([page([chat('bot')])], 'viewer')), undefined)
})
