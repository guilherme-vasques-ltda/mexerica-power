import { afterEach, beforeEach, expect, spyOn, test } from 'bun:test'

import * as shared from '@/lib/agent/db/shared'
import { localQueues, pendingKey } from '@/lib/agent/pending-messages'
import * as redis from '@/lib/redis'

import { desktopWorkIsIdle } from './desktop-restart'

const spies: { mockRestore: () => void }[] = []
let sessions: { userId: string; sessionId: string }[]
let waiting: object | null
let busy: string | null
let answers: boolean
let enabled: boolean

beforeEach(() => {
  sessions = [{ userId: 'owner', sessionId: 'one' }]
  waiting = null
  busy = null
  answers = true
  enabled = true
  const cursor = {
    project: () => cursor,
    batchSize: () => cursor,
    async *[Symbol.asyncIterator]() {
      yield* sessions
    },
  }

  spies.push(
    spyOn(shared, 'agentConversations').mockReturnValue({
      findOne: async () => waiting,
      find: () => cursor,
    } as never),
    spyOn(redis, 'redisEnabled').mockImplementation(() => enabled),
    spyOn(redis, 'withRedis').mockImplementation((async (run: (client: unknown) => unknown) => {
      if (!answers) return null
      const replies: [null, number][] = []
      const batch = {
        exists: (...keys: string[]) => {
          replies.push([null, busy && keys.some((key) => key.includes(busy!)) ? 1 : 0])
        },
        exec: async () => replies,
      }

      return run({ pipeline: () => batch })
    }) as never),
  )
})

afterEach(() => {
  localQueues.clear()
  for (const spy of spies.splice(0)) spy.mockRestore()
})

const idle = () => desktopWorkIsIdle('owner', 'mac')

test('a computer with nothing running, queued or waiting is idle', async () => {
  expect(await idle()).toBe(true)
  sessions = []
  expect(await idle()).toBe(true)
})

test('an open approval or an answer not delivered yet is not idle', async () => {
  waiting = { _id: 'conversation' }
  expect(await idle()).toBe(false)
})

test('a turn or a queued message is found however many conversations there are', async () => {
  sessions = Array.from({ length: 1201 }, (_, i) => ({ userId: 'owner', sessionId: `s-${i}-` }))
  expect(await idle()).toBe(true)
  busy = 's-1200-'
  expect(await idle()).toBe(false)
  busy = null
  localQueues.set(pendingKey('owner', 's-3-'), [{} as never])
  expect(await idle()).toBe(false)
})

test('without an answer from Redis it is never called idle', async () => {
  answers = false
  expect(await idle()).toBe(false)
  enabled = false
  expect(await idle()).toBe(false)
})
