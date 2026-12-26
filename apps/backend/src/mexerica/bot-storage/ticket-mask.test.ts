import { INVALID_SPAN_CONTEXT, trace } from '@opentelemetry/api'
import { expect, test } from 'bun:test'
import { Hono } from 'hono'

import { sanitizeProperties } from '@/lib/observability-sanitize'
import { otelHono } from '@/otel/hono'

import type { Attributes, Span, Tracer } from '@opentelemetry/api'

import { maskStorageTickets } from './ticket-mask'

const ticket = 'eyJmIjoiNjY2In0.c2lnbmF0dXJl'

test('a storage ticket never reaches a log line, in the path or in any other text', () => {
  expect(maskStorageTickets(`/mexerica-storage/objects/${ticket}`)).toBe(
    '/mexerica-storage/objects/[ticket]',
  )
  const logged = sanitizeProperties({
    path: `/mexerica-storage/objects/${ticket}`,
    in_flight: [`GET /mexerica-storage/objects/${ticket} (12 ms)`],
    error: `fetch failed: https://api.example.test/mexerica-storage/objects/${ticket}?x=1`,
  })

  expect(JSON.stringify(logged)).not.toContain(ticket)
  expect(logged.path).toBe('/mexerica-storage/objects/[ticket]')
})

test('a public link never reaches a log line', () => {
  expect(maskStorageTickets(`GET /mexerica-storage/public/${ticket}/files/abc?in=x`)).toBe(
    'GET /mexerica-storage/public/[link]/files/abc?in=x',
  )
})

test('a trace keeps no storage ticket, in the span name or in its path', async () => {
  const seen: { name: string; attributes?: Attributes }[] = []
  const span = {
    setAttribute: () => span,
    setAttributes: () => span,
    addEvent: () => span,
    setStatus: () => span,
    recordException: () => undefined,
    updateName: (name: string) => {
      seen.push({ name })

      return span
    },
    end: () => undefined,
    isRecording: () => true,
    spanContext: () => INVALID_SPAN_CONTEXT,
  } as unknown as Span
  const tracer = {
    startSpan: (name: string, options?: { attributes?: Attributes }) => {
      seen.push({ name, attributes: options?.attributes })

      return span
    },
  } as unknown as Tracer

  trace.disable()
  trace.setGlobalTracerProvider({ getTracer: () => tracer })
  try {
    const app = new Hono()
      .use('*', otelHono())
      .get('/mexerica-storage/objects/:ticket', (c) => c.text('ok'))

    await app.request(`/mexerica-storage/objects/${ticket}`)
  } finally {
    trace.disable()
  }
  expect(seen[0]?.attributes?.['url.path']).toBe('/mexerica-storage/objects/[ticket]')
  expect(JSON.stringify(seen)).not.toContain(ticket)
})

test('an external Bot private address never reaches a log line or a trace', () => {
  const secret = `${'Zk3'.repeat(14)}q`
  const logged = sanitizeProperties({
    path: `/mexerica-bot-bridge/k/${secret}/mcp`,
    in_flight: [`POST /mexerica-bot-bridge/k/${secret}/mcp (8 ms)`],
    error: `fetch failed: https://app.example.test/mexerica-bot-bridge/k/${secret}/mcp`,
  })

  expect(JSON.stringify(logged)).not.toContain(secret)
  expect(logged.path).toBe('/mexerica-bot-bridge/k/[key]/mcp')
})

test('other paths are left as they are', () => {
  expect(maskStorageTickets('/teams/t-1/agent/chat')).toBe('/teams/t-1/agent/chat')
})
