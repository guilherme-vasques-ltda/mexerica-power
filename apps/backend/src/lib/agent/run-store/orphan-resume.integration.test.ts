import { randomUUID } from 'node:crypto'

import { afterAll, describe, expect, test } from 'bun:test'
import Redis from 'ioredis'

import { config } from '@/config'
import { useRedis } from '@/lib/test/doubles/redis'

// The run's guard, owner and buffer live in a real Redis, as in production; CI sets TEST_REDIS_URL.
const client = process.env.TEST_REDIS_URL ? new Redis(process.env.TEST_REDIS_URL) : null

useRedis({
  redisEnabled: () => Boolean(client),
  withRedis: (async (op: (redis: unknown) => unknown) => (client ? op(client) : null)) as never,
  getRedis: () => client,
})

const { mirrorAgentRunFrame, startAgentRunOwnership, streamAgentRunFromRedis } =
  await import('../run-store')
const { getActiveAgentRunForSession } = await import('./ownership')
const { cancellationKey, ownerKey, RESUME_ATTACH_ORPHAN_PROBES, RESUME_ATTACH_RETRY_MS } =
  await import('./shared')

afterAll(() => client?.disconnect())

const dataPrefix = 'data: '
const frame = (part: Record<string, unknown>) => `${dataPrefix}${JSON.stringify(part)}\n\n`
const dataFrames = (text: string): unknown[] =>
  text
    .split('\n\n')
    .filter((part) => part.startsWith(dataPrefix))
    .map((part) => JSON.parse(part.slice(dataPrefix.length)) as unknown)

const responseReader = (response: Response | null) => response?.body?.getReader()

type ResponseReader = NonNullable<ReturnType<typeof responseReader>>

async function firstDataFrame(reader: ResponseReader) {
  const decoder = new TextDecoder()
  let text = ''

  for (;;) {
    const chunk = await reader.read()

    if (chunk.done) throw new Error('The stream closed before any response data')
    text += decoder.decode(chunk.value, { stream: true })
    if (text.startsWith(dataPrefix) && text.endsWith('\n\n')) return dataFrames(text)
    // Heartbeats do not move the resume cursor.
    if (text.startsWith(':') && text.endsWith('\n\n')) text = ''
  }
}

describe.skipIf(!client)('a send that waits in the session queue', () => {
  test('delivers the queued response once after reconnecting and ignores another conversation', async () => {
    const { buildPendingUserMessage, enqueuePendingUserMessage, pendingKey } =
      await import('../pending-messages')
    const { takePendingUserMessages } = await import('../pending-queue')
    const redisWasEnabled = config.redis.enabled
    const userId = `queued-${randomUUID()}`
    const sessionId = 'session'
    const streamId = randomUUID()
    const anotherStream = randomUUID()
    const item = {
      ...buildPendingUserMessage({
        renderedText: 'Check this order',
        source: 'app',
        actorUserId: userId,
      }),
      chat: {
        streamId,
        message: {
          id: randomUUID(),
          role: 'user' as const,
          parts: [{ type: 'text' as const, text: 'Check this order' }],
        },
        locale: 'en',
        localTools: false,
      },
    }
    const first = { type: 'text-delta', id: 'answer', delta: 'The order ' }
    const last = { type: 'text-delta', id: 'answer', delta: 'is ready.' }
    const done = { type: 'atlas-stream-done' }
    const trace = { userId, sessionId, streamId }
    const queueKey = pendingKey(userId, sessionId)
    let release: (() => void) | undefined
    let firstConnection: ResponseReader | undefined

    config.redis.enabled = true
    try {
      expect(await enqueuePendingUserMessage(userId, sessionId, item)).toBe(true)
      expect(await client?.llen(queueKey)).toBe(1)
      firstConnection = responseReader(await streamAgentRunFromRedis(userId, streamId, 0, trace))
      if (!firstConnection) throw new Error('Expected a response stream while the send was queued')

      // Give the orphan probes time to fail an unregistered stream. The queue must keep this one open.
      await Bun.sleep(RESUME_ATTACH_ORPHAN_PROBES * RESUME_ATTACH_RETRY_MS + 1_000)
      expect(await takePendingUserMessages(userId, sessionId, [item], 'delivered')).toEqual([item])
      expect(await client?.llen(queueKey)).toBe(0)
      release = startAgentRunOwnership(userId, sessionId, streamId, { heartbeatMs: 1e9 })
      mirrorAgentRunFrame(userId, streamId, frame(first))
      expect(await firstDataFrame(firstConnection)).toEqual([first])
      await firstConnection.cancel()

      mirrorAgentRunFrame(
        userId,
        anotherStream,
        frame({ type: 'text-delta', delta: 'Other order' }),
      )
      const resumed = await streamAgentRunFromRedis(userId, streamId, 1, trace)
      const body = resumed?.text()

      mirrorAgentRunFrame(userId, streamId, frame(last))
      mirrorAgentRunFrame(userId, streamId, frame(done))
      expect(resumed?.headers.get('x-atlas-stream-id')).toBe(streamId)
      expect(dataFrames((await body) ?? '')).toEqual([last, done])
    } finally {
      await firstConnection?.cancel()
      release?.()
      config.redis.enabled = redisWasEnabled
    }
  }, 20_000)
})

describe.skipIf(!client)('releasing a run', () => {
  test('removes its owner, cancel request and guard together', async () => {
    const userId = `release-${randomUUID()}`
    const sessionId = 'session'
    const streamId = randomUUID()

    const release = startAgentRunOwnership(userId, sessionId, streamId, { heartbeatMs: 1e9 })

    await new Promise((resolve) => setTimeout(resolve, 100))
    await client?.set(cancellationKey(userId, streamId), '1')
    release()
    await new Promise((resolve) => setTimeout(resolve, 100))

    expect(await client?.exists(ownerKey(userId, streamId))).toBe(0)
    expect(await client?.exists(cancellationKey(userId, streamId))).toBe(0)
    expect(await getActiveAgentRunForSession(userId, sessionId)).toBeNull()
  })

  test('leaves the guard of a newer run in the same session', async () => {
    const userId = `release-newer-${randomUUID()}`
    const sessionId = 'session'
    const older = randomUUID()
    const newer = randomUUID()

    const release = startAgentRunOwnership(userId, sessionId, older, { heartbeatMs: 1e9 })
    const releaseNewer = startAgentRunOwnership(userId, sessionId, newer, { heartbeatMs: 1e9 })

    await new Promise((resolve) => setTimeout(resolve, 100))
    release()
    await new Promise((resolve) => setTimeout(resolve, 100))

    expect(await getActiveAgentRunForSession(userId, sessionId)).toMatchObject({ streamId: newer })
    releaseNewer()
  })
})
