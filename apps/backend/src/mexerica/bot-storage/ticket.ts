import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'

import { config } from '@/config'

/**
 * A short signed ticket that lets one request put or get one file's bytes, for minutes. `view`
 * shows an interactive page a Bot made in a browser, instead of downloading it.
 */
export type StorageTicket = { f: string; o: 'put' | 'get' | 'view'; e: number; n: string }

export const TICKET_TTL_MS = 10 * 60 * 1000

function mac(payload: string): Buffer {
  const secret = config.auth.jwtSecret

  if (!secret) throw new Error('MEXERICA_JWT_SECRET is not configured')

  return createHmac('sha256', secret).update(`mexerica-bot-storage:${payload}`).digest()
}

export function signStorageTicket(fileId: string, op: StorageTicket['o'], now = Date.now()) {
  const ticket: StorageTicket = {
    f: fileId,
    o: op,
    e: now + TICKET_TTL_MS,
    n: randomBytes(9).toString('base64url'),
  }
  const payload = Buffer.from(JSON.stringify(ticket)).toString('base64url')

  return {
    ticket: `${payload}.${mac(payload).toString('base64url')}`,
    expiresAt: new Date(ticket.e),
  }
}

/** The ticket, when its signature holds, it is for this operation and it has not expired. */
export function verifyStorageTicket(
  value: string,
  op: StorageTicket['o'],
  now = Date.now(),
): StorageTicket | null {
  const [payload, signature, extra] = value.split('.')

  if (!payload || !signature || extra !== undefined) return null
  const expected = mac(payload)
  const given = Buffer.from(signature, 'base64url')

  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null
  try {
    const ticket = JSON.parse(Buffer.from(payload, 'base64url').toString()) as StorageTicket

    if (ticket.o !== op || typeof ticket.f !== 'string' || typeof ticket.e !== 'number') return null

    return ticket.e > now ? ticket : null
  } catch {
    return null
  }
}

/** A path of this server, as anyone outside it reaches it. */
export function publicUrl(path: string): string {
  const base = config.agent.publicBackendUrl ?? config.auth.publicBaseUrl

  return `${base.replace(/\/$/u, '')}${path}`
}

/** The public link a ticket opens: this server's object route. */
export const objectUrl = (ticket: string) => publicUrl(`/mexerica-storage/objects/${ticket}`)
