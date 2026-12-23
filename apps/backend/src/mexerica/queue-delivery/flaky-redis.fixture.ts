// A real Redis reached through a TCP proxy that can hold replies back, cut the connection once a
// command went through, or stop answering, so ioredis meets each failure as it does in production.
import { connect, createServer } from 'node:net'
import Redis from 'ioredis'

import type { AddressInfo, Socket } from 'node:net'

type Fault = 'none' | 'slow' | 'cut' | 'down'

export async function flakyRedis(url: string, opTimeoutMs = 150) {
  const target = new URL(url)
  const direct = new Redis(url)
  const state = { fault: 'none' as Fault, matches: '', slowMs: 0, hits: 0 }
  const sockets = new Set<Socket>()

  const server = createServer((client) => {
    const upstream = connect(Number(target.port || 6379), target.hostname)
    let holdReplies = 0
    let cutReplies = false

    sockets.add(client)
    client.on('data', (chunk) => {
      if (state.fault === 'down') {
        client.destroy()

        return
      }
      const hit = state.fault !== 'none' && chunk.toString().includes(state.matches)

      if (hit) state.hits++
      if (hit && state.fault === 'slow') holdReplies = state.slowMs
      if (hit && state.fault === 'cut') {
        // Once: the command reaches Redis and its reply never comes back.
        cutReplies = true
        state.fault = 'none'
      }
      upstream.write(chunk)
    })
    upstream.on('data', (chunk) => {
      if (cutReplies) client.destroy()
      else if (holdReplies) setTimeout(() => client.writable && client.write(chunk), holdReplies)
      else client.write(chunk)
    })
    const end = () => {
      sockets.delete(client)
      client.destroy()
      upstream.destroy()
    }

    for (const socket of [client, upstream]) socket.on('error', end).on('close', end)
  })

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const client = new Redis({
    host: '127.0.0.1',
    port: (server.address() as AddressInfo).port,
    db: Number(target.pathname.slice(1) || 0),
    // As lib/redis.ts configures it.
    maxRetriesPerRequest: 1,
    retryStrategy: () => 20,
    protocol: 2,
  })

  client.on('error', () => {})
  await client.ping()

  return {
    /** Straight to Redis, to look at what is really stored. */
    direct,
    hits: () => state.hits,
    fail: (fault: Exclude<Fault, 'none'>, matches = '', slowMs = 0) => {
      Object.assign(state, { fault, matches, slowMs, hits: 0 })
      if (fault === 'down') for (const socket of sockets) socket.destroy()
    },
    /** Redis answers again, on a new connection. */
    recover: () => {
      state.fault = 'none'
      for (const socket of sockets) socket.destroy()
    },
    /** As lib/redis.ts does: null on an error or once the reply is late, with the command still running. */
    withRedis: async <T>(op: (client: Redis) => Promise<T>): Promise<T | null> => {
      const running = op(client)

      running.catch(() => {})

      return await Promise.race([
        running.catch(() => null),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), opTimeoutMs)),
      ])
    },
    close: () => {
      client.disconnect()
      direct.disconnect()
      for (const socket of sockets) socket.destroy()
      server.close()
    },
  }
}
