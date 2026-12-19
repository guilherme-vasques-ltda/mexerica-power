// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  findNextPendingChatRow,
  planNextPendingConversation,
  registerNextPendingConversation,
  runSendAndNext,
} from './nextPendingConversation.ts'

import type { Item, Section } from '../../components/sidebar/types'

function row(key: string, overrides: Partial<Item> = {}): Item {
  return {
    key: `agent-session:${key}`,
    label: key,
    ...overrides,
  }
}

const neverCollapsed = () => false

test('findNextPendingChatRow moves forward to the next attention row after active', () => {
  const sections: Section[] = [
    {
      title: 'Agents',
      items: [
        row('a', { dot: 'unread' }),
        row('b', { active: true, dot: 'unread' }),
        row('c'),
        row('d', { dot: 'unread' }),
      ],
    },
  ]

  assert.equal(
    findNextPendingChatRow(sections, neverCollapsed, (item) => item.dot != null)?.key,
    'agent-session:d',
  )
})

test('findNextPendingChatRow wraps around and skips the active row', () => {
  const sections: Section[] = [
    {
      title: 'Agents',
      items: [row('a', { dot: 'unread' }), row('b'), row('c', { active: true, dot: 'unread' })],
    },
  ]

  assert.equal(
    findNextPendingChatRow(sections, neverCollapsed, (item) => item.dot != null)?.key,
    'agent-session:a',
  )
})

test('findNextPendingChatRow returns undefined when only active or none need attention', () => {
  const onlyActive: Section[] = [
    {
      title: 'Agents',
      items: [row('a'), row('b', { active: true, dot: 'unread' }), row('c')],
    },
  ]
  const none: Section[] = [
    {
      title: 'Agents',
      items: [row('a', { active: true }), row('b')],
    },
  ]

  assert.equal(
    findNextPendingChatRow(onlyActive, neverCollapsed, (item) => item.dot != null),
    undefined,
  )
  assert.equal(
    findNextPendingChatRow(none, neverCollapsed, (item) => item.dot != null),
    undefined,
  )
})

test('findNextPendingChatRow skips collapsed sections', () => {
  const sections: Section[] = [
    { title: 'Collapsed', items: [row('hidden', { dot: 'unread' })] },
    { title: 'Open', items: [row('active', { active: true }), row('visible', { dot: 'unread' })] },
  ]

  assert.equal(
    findNextPendingChatRow(
      sections,
      (section) => section.title === 'Collapsed',
      (item) => item.dot != null,
    )?.key,
    'agent-session:visible',
  )
})

test('registerNextPendingConversation registers, unregisters, and guards stale cleanup', () => {
  const navA = () => {}
  const navB = () => {}
  const unregisterA = registerNextPendingConversation(() => navA, true)

  assert.equal(planNextPendingConversation(), navA)

  const unregisterB = registerNextPendingConversation(() => navB, true)

  assert.equal(planNextPendingConversation(), navB)

  // Stale unregister from A must not clear B.
  unregisterA()
  assert.equal(planNextPendingConversation(), navB)

  unregisterB()
  assert.equal(planNextPendingConversation(), undefined)
})

const flushAsync = () => new Promise<void>((resolve) => setImmediate(resolve))

test('runSendAndNext navigates only when submit is accepted and handles rejection safely', async () => {
  let navigated = 0
  const unregister = registerNextPendingConversation(
    () => () => {
      navigated += 1
    },
    true,
  )

  try {
    runSendAndNext(() => false)
    assert.equal(navigated, 0)

    runSendAndNext(() => true)
    assert.equal(navigated, 1)

    runSendAndNext(() => Promise.resolve(false))
    await flushAsync()
    assert.equal(navigated, 1)

    runSendAndNext(() => Promise.resolve(true))
    await flushAsync()
    assert.equal(navigated, 2)

    // Rejected async send must not navigate or trigger unhandled rejection.
    runSendAndNext(() => Promise.reject(new Error('network')))
    await flushAsync()
    assert.equal(navigated, 2)
  } finally {
    unregister()
  }
})

test('runSendAndNext skips late navigation if active chat changed while async send was pending', async () => {
  let activeKey = 'agent-session:a'
  let navigated = 0
  let resolveSend!: (sent: boolean) => void
  const unregister = registerNextPendingConversation(
    () => () => {
      navigated += 1
    },
    true,
    () => activeKey,
  )

  try {
    runSendAndNext(
      () =>
        new Promise<boolean>((resolve) => {
          resolveSend = resolve
        }),
    )
    activeKey = 'agent-session:other'
    resolveSend(true)
    await flushAsync()
    assert.equal(navigated, 0)
  } finally {
    unregister()
  }
})
