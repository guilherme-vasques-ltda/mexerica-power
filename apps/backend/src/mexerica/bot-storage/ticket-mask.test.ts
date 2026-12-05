import { expect, test } from 'bun:test'

import { sanitizeProperties } from '@/lib/observability-sanitize'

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

test('other paths are left as they are', () => {
  expect(maskStorageTickets('/teams/t-1/agent/chat')).toBe('/teams/t-1/agent/chat')
})
