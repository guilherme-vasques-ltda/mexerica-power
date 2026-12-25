// Original clean-room tests for Mexerica (MEP-898).
import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  clearPendingMessageReveal,
  getPendingMessageReveal,
  requestMessageReveal,
  revealAgentConversationMessage,
} from './messageNavigation.ts'

test('routes channel hits directly to openChannelAtPost', () => {
  const jumped: [string, string][] = []

  requestMessageReveal(
    {
      sessionId: 'chan-1',
      messageId: 'post-9',
      messageIndex: 42,
      conversationKind: 'channel',
    },
    (channelId, postId) => jumped.push([channelId, postId]),
  )

  assert.deepEqual(jumped, [['chan-1', 'post-9']])
  assert.equal(getPendingMessageReveal(), null)
})

test('locates an already loaded message in an agent conversation without paging', async () => {
  clearPendingMessageReveal()
  const target = {
    sessionId: 'sess-1',
    messageId: 'm-35',
    messageIndex: 35,
    conversationKind: 'agent' as const,
  }
  let loads = 0

  requestMessageReveal(target)
  assert.deepEqual(getPendingMessageReveal(), target)

  const outcome = await revealAgentConversationMessage({
    target,
    getActiveTab: () => ({ id: 'tab-1', sessionId: 'sess-1', historyBaseIndex: 20 }),
    loadEarlierMessages: async () => {
      loads += 1
    },
    locateMessage: (id) => id === 'm-35',
  })

  assert.equal(outcome, 'located')
  assert.equal(loads, 0)
  clearPendingMessageReveal()
})

test('pages backwards up to maxPages when messageIndex is earlier than historyBaseIndex, and aborts on session switch', async () => {
  const target = {
    sessionId: 'sess-2',
    messageId: 'm-5',
    messageIndex: 5,
    conversationKind: 'agent' as const,
  }
  let baseIndex = 60
  let loads = 0

  const outcome = await revealAgentConversationMessage({
    target,
    getActiveTab: () => ({ id: 'tab-2', sessionId: 'sess-2', historyBaseIndex: baseIndex }),
    loadEarlierMessages: async () => {
      loads += 1
      baseIndex = Math.max(0, baseIndex - 20)
    },
    locateMessage: () => baseIndex <= 5,
    maxPages: 5,
  })

  assert.equal(outcome, 'located')
  assert.equal(loads, 3)

  let switchedLoads = 0
  const aborted = await revealAgentConversationMessage({
    target,
    getActiveTab: () => ({ id: 'tab-other', sessionId: 'sess-other', historyBaseIndex: 100 }),
    loadEarlierMessages: async () => {
      switchedLoads += 1
    },
    locateMessage: () => false,
  })

  assert.equal(aborted, 'aborted')
  assert.equal(switchedLoads, 0)
})

test('one jump reads all the pages it needs, though the panel shows each one a moment later', async () => {
  const tab = { id: 'tab-3', sessionId: 'sess-3', historyBaseIndex: 120, loadingEarlier: false }
  let loads = 0

  const outcome = await revealAgentConversationMessage({
    target: { sessionId: 'sess-3', messageId: 'm-5', messageIndex: 5, conversationKind: 'agent' },
    getActiveTab: () => ({ ...tab }),
    loadEarlierMessages: async () => {
      loads += 1
      tab.loadingEarlier = true
      setTimeout(() => {
        tab.historyBaseIndex -= 30
        tab.loadingEarlier = false
      }, 5)
    },
    locateMessage: () => tab.historyBaseIndex <= 5,
  })

  assert.equal(outcome, 'located')
  assert.equal(loads, 4)
})
