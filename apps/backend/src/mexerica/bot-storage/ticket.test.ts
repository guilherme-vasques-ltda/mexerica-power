import { expect, test } from 'bun:test'

import { signStorageTicket, TICKET_TTL_MS, verifyStorageTicket } from './ticket'

test('a ticket opens only its own file, for its own operation, for minutes', () => {
  const at = Date.now()
  const { ticket, expiresAt } = signStorageTicket('file-1', 'put', at)

  expect(expiresAt.getTime()).toBe(at + TICKET_TTL_MS)
  expect(verifyStorageTicket(ticket, 'put', at)?.f).toBe('file-1')
  expect(verifyStorageTicket(ticket, 'get', at)).toBeNull()
  expect(verifyStorageTicket(ticket, 'put', at + TICKET_TTL_MS)).toBeNull()
})

test('a changed or malformed ticket is refused', () => {
  const { ticket } = signStorageTicket('file-1', 'get')
  const [payload, signature] = ticket.split('.')
  const forged = Buffer.from(
    JSON.stringify({ f: 'file-2', o: 'get', e: Date.now() + 60_000, n: 'x' }),
  )

  expect(verifyStorageTicket(`${forged.toString('base64url')}.${signature}`, 'get')).toBeNull()
  expect(verifyStorageTicket(`${payload}.`, 'get')).toBeNull()
  expect(verifyStorageTicket(`${ticket}.x`, 'get')).toBeNull()
  expect(verifyStorageTicket('nonsense', 'get')).toBeNull()
})
