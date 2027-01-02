import { randomUUID } from 'node:crypto'
import { connect, createServer } from 'node:net'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { Redis } from 'ioredis'

import { config } from '@/config'
import { useObservability } from '@/lib/test/doubles/observability'

// A real Redis through the real client, so the op timeout and the reconnect are
// ioredis' own; CI sets TEST_REDIS_URL.
const url = process.env.TEST_REDIS_URL

const failures: string[] = []

useObservability({
  logEvent: (_level, event) => {
    if (event === 'redis.operation.failed') failures.push(event)
  },
})

const { closeRedis, getRedis } = await import('@/lib/redis')
const { mirrorAgentRunFrame } = await import('./mirror')
const { startAgentRunOwnership } = await import('./ownership')

/** Bytes of commands Redis still gets before the next connection is cut; null: none. */
let cutAfter: number | null = null
/** Redis runs the next commands, but the connection closes before their replies arrive. */
let loseReplies = false

// Stands between the client and Redis so that a connection can be dropped mid-burst.
const proxy = createServer((client) => {
  const target = new URL(url ?? '')
  const server = connect(Number(target.port || 6379), target.hostname)
  let cutting = false

  client.on('data', (data) => {
    if (cutting) return
    cutting = cutAfter !== null
    server.write(cutAfter === null ? data : Buffer.from(data).subarray(0, cutAfter))
    cutAfter = null
  })
  server.on('data', (data) => {
    if (loseReplies) {
      loseReplies = false
      client.destroy()

      return
    }
    client.write(data)
    // The replies to what got through arrive, then the connection closes.
    if (cutting) setTimeout(() => client.destroy(), 50)
  })
  client.on('close', () => server.destroy())
  client.on('error', () => server.destroy())
  server.on('error', () => client.destroy())
})

// The client only finds Redis through a Sentinel: this one names the proxy as the master.
const sentinel = createServer((socket) => {
  socket.on('error', () => socket.destroy())
  socket.on('data', (data) => {
    for (const command of data
      .toString()
      .toLowerCase()
      .split(/(?=\*\d+\r\n)/u)) {
      const port = String((proxy.address() as { port: number }).port)

      if (command.includes('get-master-addr-by-name'))
        socket.write(`*2\r\n$9\r\n127.0.0.1\r\n$${String(port.length)}\r\n${port}\r\n`)
      else if (command.includes('sentinel')) socket.write('*0\r\n')
      else if (command.includes('info')) socket.write('$13\r\nrole:master\r\n\r\n')
      else socket.write('+OK\r\n')
    }
  })
})

const frame = (data: Record<string, unknown>) => `data: ${JSON.stringify(data)}\n\n`
const burst = [
  ...Array.from({ length: 500 }, (_, i) => frame({ type: 'text-delta', i })),
  frame({ type: 'atlas-stream-done' }),
]

/** The stream's frames once it has as many as were mirrored, or what it has after 5s. */
async function stored(userId: string, streamId: string, count = burst.length): Promise<string[]> {
  const deadline = Date.now() + 5_000
  let entries: string[] = []

  while (entries.length < count && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 50))
    const rows = await getRedis().xrange(`atlas:agentrun:${userId}:${streamId}`, '-', '+')

    entries = rows.map(([, fields]) => fields[1] ?? '')
  }

  return entries
}

describe.skipIf(!url)('a burst of mirrored run frames', () => {
  const saved = { ...config.redis }

  beforeAll(async () => {
    await new Promise<void>((resolve) => proxy.listen(0, '127.0.0.1', resolve))
    await new Promise<void>((resolve) => sentinel.listen(0, '127.0.0.1', resolve))
    const { port } = sentinel.address() as { port: number }

    await closeRedis()
    Object.assign(config.redis, {
      enabled: true,
      sentinels: [`127.0.0.1:${String(port)}`],
      db: Number(new URL(url ?? '').pathname.slice(1)) || 0,
    })
    await getRedis().ping()
  })

  afterAll(async () => {
    await closeRedis()
    Object.assign(config.redis, saved)
    proxy.close()
    sentinel.close()
  })

  test('logs at most one failure when the event loop stalls past the op timeout', async () => {
    const userId = `mirror-stall-${randomUUID()}`

    failures.length = 0
    for (const f of burst) mirrorAgentRunFrame(userId, 'session', 'run', f)
    await new Promise((resolve) => setImmediate(resolve))
    const until = Date.now() + config.redis.opTimeoutMs + 100

    while (Date.now() < until);

    expect(await stored(userId, 'run')).toEqual(burst)
    expect(failures.length).toBeLessThanOrEqual(1)
  }, 15_000)

  test('keeps the conversation of each frame sent together', async () => {
    const userId = `mirror-shared-${randomUUID()}`

    mirrorAgentRunFrame(userId, 'first-chat', 'run', burst[0]!)
    mirrorAgentRunFrame(userId, 'second-chat', 'run', burst[1]!)
    await new Promise((resolve) => setImmediate(resolve))
    const rows = await getRedis().xrange(`atlas:agentrun:${userId}:run`, '-', '+')

    expect(rows.map(([, fields]) => fields)).toEqual([
      ['f', burst[0]!, 's', 'first-chat'],
      ['f', burst[1]!, 's', 'second-chat'],
    ])
  })

  test('stores every frame when the connection closes partway through', async () => {
    const userId = `mirror-drop-${randomUUID()}`

    cutAfter = 5_000
    for (const f of burst) mirrorAgentRunFrame(userId, 'session', 'run', f)

    expect(await stored(userId, 'run')).toEqual(burst)
    expect(cutAfter).toBeNull()
  }, 15_000)

  // A resume skips by frame count, so a frame stored twice replays old output (#9520).
  test('stores each frame once when replies are lost and the commands are resent', async () => {
    const userId = `mirror-resend-${randomUUID()}`

    loseReplies = true
    for (const f of burst.slice(0, 400)) mirrorAgentRunFrame(userId, 'session', 'run', f)
    await new Promise((resolve) => setImmediate(resolve))
    for (const f of burst.slice(400)) mirrorAgentRunFrame(userId, 'session', 'run', f)

    expect(await stored(userId, 'run')).toEqual(burst)
    expect(loseReplies).toBeFalse()
  }, 15_000)

  // A resume elsewhere takes a run without an owner as cut short, so its end must be there first.
  test('releasing a run stores its last frames before its owner is gone', async () => {
    const userId = `mirror-release-${randomUUID()}`
    const release = startAgentRunOwnership(userId, 'session', 'run')
    const monitor = new Redis(url ?? '')
    const seen: string[] = []

    await getRedis().ping()
    const watching = await monitor.monitor()

    watching.on('monitor', (_time: string, args: string[]) => {
      if (args.some((arg) => arg.includes(userId))) seen.push(args[0]?.toLowerCase() ?? '')
    })
    mirrorAgentRunFrame(userId, 'session', 'run', burst.at(-1)!)
    release()
    expect((await stored(userId, 'run', 1)).at(-1)).toBe(burst.at(-1)!)
    while (await getRedis().exists(`atlas:agentrun:${userId}:run:owner`)) await Bun.sleep(20)
    await Bun.sleep(50)
    watching.disconnect()
    monitor.disconnect()

    expect(seen.indexOf('xadd')).toBeGreaterThanOrEqual(0)
    expect(seen.indexOf('xadd')).toBeLessThan(seen.indexOf('del'))
  })
})
