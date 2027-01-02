import { randomUUID } from 'node:crypto'

import { afterAll, describe, expect, test } from 'bun:test'
import Redis from 'ioredis'

import { sessionsByConversation } from '@/lib/claude-code-preview/agent-chat-registry'
import { useRedis } from '@/lib/test/doubles/redis'

import { newOutput } from './received-output'
import { heardOrSavedMeta, noteSaved } from './saved-output'
import { savingOutput } from './saving-output'

import type { TeamSession } from '@/lib/claude-code-preview/team-openab-runtime'

// The script runs in a real Redis, as in production; CI sets TEST_REDIS_URL.
const client = process.env.TEST_REDIS_URL ? new Redis(process.env.TEST_REDIS_URL) : null

useRedis({
  redisEnabled: () => Boolean(client),
  withRedis: (async (op: (c: unknown) => unknown) => (client ? op(client) : null)) as never,
})

const from = (n: number, run = 'a') => ({ 'ai.mexerica/outputReceived': { run, n } })

describe.skipIf(!client)('the place up to where answers are stored', () => {
  afterAll(async () => {
    sessionsByConversation.clear()
    await client?.quit()
  })

  test('a server that lost a silent turn does not ask again for what others stored since', async () => {
    const sess = `sess_${randomUUID()}`

    sessionsByConversation.set('team:chat', { openabSessionId: sess } as TeamSession)
    newOutput({ sessionId: sess, _meta: { 'ai.mexerica/output': { run: 'a', n: 65 } } })
    // Another server ran and stored the turns in between.
    await noteSaved(sess, { run: 'a', n: 86 })
    // The turn here ends with the connection, before its Agent said anything.
    await savingOutput('team', 'chat', () => Promise.resolve())

    expect(await heardOrSavedMeta(sess)).toEqual(from(86))
  })

  test('two servers saving at once leave the later place, and a new numbering replaces it', async () => {
    const sess = `sess_${randomUUID()}`

    await Promise.all([9, 100, 20, 99].map((n) => noteSaved(sess, { run: 'a', n })))
    expect(await heardOrSavedMeta(sess)).toEqual(from(100))
    await noteSaved(sess, { run: 'b', n: 2 })
    expect(await heardOrSavedMeta(sess)).toEqual(from(2, 'b'))
  })
})
