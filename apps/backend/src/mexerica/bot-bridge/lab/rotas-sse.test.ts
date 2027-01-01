import { expect, test } from 'bun:test'

import { createOriginalMcp } from '../mcp'

import { mcpMessageFromHttp } from '@/lib/mcp/http-response'

const CONTENT_TYPE = 'text/event-stream'
const resource = 'mexerica://test/queue'
const credential = 'fixture-sse'.padEnd(43, '0')

type Listener = ReadableStreamDefaultController<Uint8Array>
type Pending = { request_id: string; text: string; enqueuedAt: number }
type Capabilities = { resources?: { subscribe?: boolean } }

function harness() {
  const listeners = new Set<Listener>()
  const waiting: Pending[] = []
  const delays: number[] = []
  let now = 0
  let sequence = 0
  let connections = 0
  let queries = 0
  let paused = false
  let revoked = false

  const mcp = createOriginalMcp((key) => {
    if (key !== credential || revoked) return

    return {
      pull: () => null,
      reply: () => 'rejected',
      checkIn() {
        queries++
        const first = paused ? undefined : waiting.shift()

        if (first) delays.push(now - first.enqueuedAt)

        return { waiting: first ? [{ request_id: first.request_id, text: first.text }] : [] }
      },
    }
  })

  const checkIn = async (key = credential) => {
    const response = await mcp(
      new Request('https://bridge.test/mcp', {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'tools/call',
          params: { name: 'check_in' },
        }),
      }),
    )

    return {
      status: response.status,
      body: response.ok ? await response.json() : null,
    }
  }

  function subscribe(key: string, capabilities: Capabilities) {
    if (key !== credential || revoked) return new Response(null, { status: 401 })
    if (!capabilities.resources?.subscribe) return new Response(null, { status: 406 })
    if (paused) return new Response(null, { status: 409 })
    let listener: Listener

    connections++

    return new Response(
      new ReadableStream<Uint8Array>({
        start(controller) {
          listener = controller
          listeners.add(controller)
        },
        cancel() {
          listeners.delete(listener)
        },
      }),
      { headers: { 'Content-Type': CONTENT_TYPE } },
    )
  }

  function signal(id: number) {
    const notice = {
      jsonrpc: '2.0',
      method: 'notifications/resources/updated',
      params: { uri: resource },
    }
    const frame = new TextEncoder().encode(`id: ${String(id)}\ndata: ${JSON.stringify(notice)}\n\n`)

    for (const listener of listeners) listener.enqueue(frame)
  }

  function disconnect() {
    for (const listener of listeners) listener.close()
    listeners.clear()
  }

  return {
    negotiate: (requested: Capabilities): Capabilities =>
      requested.resources?.subscribe ? { resources: { subscribe: true } } : {},
    subscribe,
    checkIn,
    at: (time: number) => {
      now = time
    },
    stats: () => ({ connections, queries, delays }),
    publish(request_id: string, text: string) {
      if (paused || revoked) return
      waiting.push({ request_id, text, enqueuedAt: now })
      signal(++sequence)
    },
    repeatLast: () => signal(sequence),
    disconnect,
    pause() {
      paused = true
      waiting.length = 0
      disconnect()
    },
    resume() {
      paused = false
    },
    revoke() {
      revoked = true
      waiting.length = 0
      disconnect()
    },
  }
}

test('SSE signals two listeners, a duplicate is ignored, and reconnect fetches missed work', async () => {
  const bridge = harness()
  const capabilities = bridge.negotiate({ resources: { subscribe: true } })
  const opened = () => {
    const response = bridge.subscribe(credential, capabilities)

    expect(response.headers.get('Content-Type')).toBe(CONTENT_TYPE)

    return response.body!.getReader()
  }
  const a = opened()
  const b = opened()
  const subscriber = (reader: typeof a) => {
    const handled = new Set<string>()

    return async () => {
      const frame = new TextDecoder().decode((await reader.read()).value)
      const id = /^id: (\d+)$/mu.exec(frame)?.[1]

      expect(id).toBeDefined()
      expect(mcpMessageFromHttp(CONTENT_TYPE, frame)).toEqual({
        jsonrpc: '2.0',
        method: 'notifications/resources/updated',
        params: { uri: resource },
      })
      expect(frame).not.toContain('Synthetic question')
      if (!id || handled.has(id)) return 'duplicate'
      handled.add(id)

      return bridge.checkIn()
    }
  }
  const onA = subscriber(a)
  const onB = subscriber(b)

  expect(bridge.subscribe(credential, bridge.negotiate({})).status).toBe(406)
  expect(bridge.subscribe('different', capabilities).status).toBe(401)
  expect((await bridge.checkIn('different')).status).toBe(401)
  bridge.at(1_000)
  bridge.publish('first', 'Synthetic question one')
  bridge.at(1_200)
  expect(await onA()).toMatchObject({
    status: 200,
    body: { result: { structuredContent: { waiting: [{ request_id: 'first' }] } } },
  })
  expect(await onB()).toMatchObject({
    status: 200,
    body: { result: { structuredContent: { waiting: [] } } },
  })
  bridge.repeatLast()
  expect(await onA()).toBe('duplicate')
  expect(await onB()).toBe('duplicate')

  bridge.at(2_000)
  bridge.disconnect()
  expect((await a.read()).done).toBe(true)
  expect((await b.read()).done).toBe(true)
  bridge.at(3_000)
  bridge.publish('missed', 'Synthetic question two')
  bridge.at(5_100)
  const reconnected = opened()

  expect(await bridge.checkIn()).toMatchObject({
    status: 200,
    body: { result: { structuredContent: { waiting: [{ request_id: 'missed' }] } } },
  })
  bridge.at(10_000)
  const windows = [
    [0, 2_000],
    [0, 2_000],
    [5_100, 10_000],
  ] as const
  const pollingQueries = windows.flatMap(([start, end]) =>
    Array.from({ length: 10 }, (_, tick) => tick * 1_000).filter(
      (tick) => tick >= start && tick < end,
    ),
  ).length
  const measured = bridge.stats()

  expect(measured).toEqual({ connections: 3, queries: 3, delays: [200, 2_100] })
  expect(pollingQueries - measured.queries).toBe(5)

  bridge.pause()
  expect((await reconnected.read()).done).toBe(true)
  expect(bridge.subscribe(credential, capabilities).status).toBe(409)
  bridge.publish('while-paused', 'Synthetic question three')
  bridge.resume()
  expect(await bridge.checkIn()).toMatchObject({
    status: 200,
    body: { result: { structuredContent: { waiting: [] } } },
  })
  const active = opened()

  bridge.revoke()
  expect((await active.read()).done).toBe(true)
  expect(bridge.subscribe(credential, capabilities).status).toBe(401)
  expect((await bridge.checkIn()).status).toBe(401)
})
