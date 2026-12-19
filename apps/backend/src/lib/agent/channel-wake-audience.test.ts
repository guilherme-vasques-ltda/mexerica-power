// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { afterEach, beforeEach, expect, mock, spyOn, test } from 'bun:test'

import { useRedis } from '@/lib/test/doubles/redis'
import { useSessionExecutionState } from '@/lib/test/doubles/session-execution-state'

import * as newest from './channel-newest-post'
import {
  channelNoticeSender,
  QUEUED_NOTICE_STEER,
  steerQueuedNotice,
  steerRunningTurn,
} from './channel-wake'
import * as cursor from './db/channel-cursor'
import * as channelsDb from './db/channels'
import * as shared from './db/shared'
import * as ownerChat from './decision-channel-reply'
import * as pending from './pending-queue'
import * as admission from './run-admission'
import * as store from './run-store'

import type { AgentConversation } from './db'
import type { Mock } from 'bun:test'

const agent = { sessionId: 'bot', userId: 'owner', teamId: 'team' } as AgentConversation
const channel = {
  sessionId: 'group',
  userId: 'owner',
  teamId: 'team',
  kind: 'channel',
  agentSessionIds: ['bot'],
} as AgentConversation
const metadata = channelNoticeSender('team', channel, 'group')
let known: string[] | null
let redis = true
let steer: Mock<(...args: any[]) => any>
let add: Mock<(...args: any[]) => any>
let read: Mock<(...args: any[]) => any>
let mark: Mock<(...args: any[]) => any>
let unsetOwner: Mock<(...args: any[]) => any>
const spies: { mockRestore(): void }[] = []

useRedis({ redisEnabled: () => redis })
useSessionExecutionState({ steerConversationRuntime: async (...args) => steer(...args) })

beforeEach(() => {
  known = []
  redis = true
  steer = mock(async () => true)
  add = mock(async () => {})
  read = mock(async () => ({ messages: [{ index: 1, text: 'still waiting' }], upTo: 1 }))
  mark = mock(async () => {})
  unsetOwner = mock(async () => ({ modifiedCount: 1 }))
  const active = async () => ({
    streamId: 'stream',
    actorUserId: 'owner',
    startedAt: '',
    channelIds: known!,
  })

  spies.push(
    spyOn(store, 'getActiveAgentRunForSession').mockImplementation(active as never),
    spyOn(admission, 'activeRunForSession').mockImplementation(active),
    spyOn(store, 'knownRunChannels').mockImplementation(async () => known),
    spyOn(store, 'addRunChannels').mockImplementation(add),
    spyOn(ownerChat, 'ownerBotChat').mockResolvedValue('owner-dm'),
    spyOn(shared, 'agentConversations').mockReturnValue({
      findOne: async () => channel,
      updateOne: unsetOwner,
    } as never),
    spyOn(channelsDb, 'readChannelMessages').mockImplementation(read),
    spyOn(cursor, 'markChannelRead').mockImplementation(mark),
    spyOn(newest, 'newestPost').mockResolvedValue(undefined),
  )
})
afterEach(() => {
  for (const spy of spies.splice(0).reverse()) spy.mockRestore()
})

for (const existing of [null, [], ['owner-dm']]) {
  test(`a group wake cannot enter private or unknown audience ${JSON.stringify(existing)}`, async () => {
    known = existing
    expect(await steerRunningTurn(agent, channel, metadata)).toBe(false)
    expect(steer).not.toHaveBeenCalled()
    expect(add).not.toHaveBeenCalled()
    expect(read).not.toHaveBeenCalled()
    expect(mark).not.toHaveBeenCalled()
  })
}

test('same-channel steering stays live, including an owner DM', async () => {
  for (const id of ['group', 'owner-dm']) {
    known = [id]
    const source = { ...channel, sessionId: id }

    expect(await steerRunningTurn(agent, source, channelNoticeSender('team', source, id))).toBe(
      true,
    )
  }
  expect(steer).toHaveBeenCalledTimes(2)
  expect(add).toHaveBeenCalledTimes(2)
  // Channel steers revoke direct-owner provenance before delivering to the runtime (MEP-900).
  expect(unsetOwner).toHaveBeenCalledWith(
    { sessionId: 'bot' },
    {
      $unset: {
        'claudeCodePreviewContext.ownerRequestId': '',
        'claudeCodePreviewContext.directTurnNonce': '',
      },
    },
  )
})

test('a different channel queues, even if current DM verification has changed', async () => {
  known = ['another-group']
  spies.push(spyOn(ownerChat, 'ownerBotChat').mockResolvedValue(undefined))
  expect(await steerRunningTurn(agent, channel, metadata)).toBe(false)
})

test('Redis failure refuses without consuming posts; local mode uses the actual local set', async () => {
  const lookup = spyOn(store, 'knownRunChannels').mockRejectedValue(new Error('unavailable'))

  spies.push(lookup)
  expect(await steerRunningTurn(agent, channel, metadata)).toBe(false)
  expect(read).not.toHaveBeenCalled()
  redis = false
  known = ['group']
  expect(await steerRunningTurn(agent, channel, metadata)).toBe(true)
})

test('a refused queued notice is returned to the queue unchanged', async () => {
  const notice = { id: 'notice', renderedText: 'waiting post' }
  const requeue = mock(async () => {})

  spies.push(
    spyOn(pending, 'listPendingUserMessages').mockResolvedValue([notice] as never),
    spyOn(pending, 'takePendingUserMessages').mockResolvedValue([notice] as never),
    spyOn(pending, 'requeuePendingAtHead').mockImplementation(requeue),
  )
  const saved = { ...QUEUED_NOTICE_STEER }

  QUEUED_NOTICE_STEER.attempts = 1
  QUEUED_NOTICE_STEER.delayMs = 0
  try {
    steerQueuedNotice(agent, channel, metadata, 'notice')
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(requeue).toHaveBeenCalledWith('owner', 'bot', [notice])
    expect(mark).not.toHaveBeenCalled()
  } finally {
    Object.assign(QUEUED_NOTICE_STEER, saved)
  }
})

test('a replacement private turn does not receive posts read for the prior group turn', async () => {
  known = ['group']
  read.mockImplementation(async () => {
    spies.push(
      spyOn(admission, 'activeRunForSession').mockResolvedValue({
        streamId: 'next',
        actorUserId: 'owner',
        startedAt: '',
        channelIds: [],
      }),
    )

    return { messages: [{ index: 1, text: 'still waiting' }], upTo: 1 }
  })
  expect(await steerRunningTurn(agent, channel, metadata)).toBe(false)
  expect(steer).not.toHaveBeenCalled()
  expect(mark).not.toHaveBeenCalled()
})

test('a queued notice is requeued even when reading posts throws', async () => {
  known = ['group']
  read.mockRejectedValue(new Error('read unavailable'))
  const notice = { id: 'notice', renderedText: 'waiting post' }
  const requeue = mock(async () => {})

  spies.push(
    spyOn(pending, 'listPendingUserMessages').mockResolvedValue([notice] as never),
    spyOn(pending, 'takePendingUserMessages').mockResolvedValue([notice] as never),
    spyOn(pending, 'requeuePendingAtHead').mockImplementation(requeue),
  )
  const saved = { ...QUEUED_NOTICE_STEER }

  QUEUED_NOTICE_STEER.attempts = 1
  QUEUED_NOTICE_STEER.delayMs = 0
  try {
    steerQueuedNotice(agent, channel, metadata, 'notice')
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(requeue).toHaveBeenCalledWith('owner', 'bot', [notice])
    expect(mark).not.toHaveBeenCalled()
  } finally {
    Object.assign(QUEUED_NOTICE_STEER, saved)
  }
})
