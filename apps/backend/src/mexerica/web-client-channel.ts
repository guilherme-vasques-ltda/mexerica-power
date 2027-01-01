// The visitor's address, signed by the web page's server for the API: the design of
// gestao/channel.ts, with a key of its own. The API believes it only with that signature.
import { randomBytes, timingSafeEqual } from 'node:crypto'

import { CHANNEL_WINDOW_MS, NonceMemory, signChannel } from '@/mexerica/gestao/channel'

import type { Context, MiddlewareHandler } from 'hono'

export const WEB_CLIENT_HEADER = 'x-mexerica-web-client'
/** Marks a refusal as this check's, so the page's server does not read it as a sign-out. */
export const WEB_CLIENT_REFUSED = 'x-mexerica-web-refused'

/** Where a visitor is, as the web page's server saw it. Empty means it could not tell. */
export type Visitor = { ip: string; city: string; country: string }

type Signed = Visitor & { time: string; nonce: string }

/** `target` is the path and query of the request the signature goes with. */
const textOf = (method: string, target: string, s: Signed) =>
  JSON.stringify(['web-client-v1', method, target, s.time, s.nonce, s.ip, s.city, s.country])

export function signVisitor(
  key: string,
  method: string,
  target: string,
  visitor: Visitor,
  now = Date.now(),
): string {
  const signed = { ...visitor, time: String(now), nonce: randomBytes(18).toString('base64url') }
  const signature = signChannel(Buffer.from(key), textOf(method, target, signed))

  return `${Buffer.from(JSON.stringify(signed)).toString('base64url')}.${signature}`
}

export function openVisitor(
  key: string,
  method: string,
  target: string,
  header: string,
  nonces: NonceMemory,
  now = Date.now(),
): Visitor | null {
  const [body = '', signature = ''] = header.split('.')
  let signed: Partial<Signed>

  try {
    signed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as Partial<Signed>
  } catch {
    return null
  }
  const { ip, city, country, time, nonce } = signed

  if (![ip, city, country, time, nonce].every((field) => typeof field === 'string')) return null
  if (!/^[0-9a-f]{64}$/u.test(signature)) return null
  const expected = signChannel(Buffer.from(key), textOf(method, target, signed as Signed))

  if (!timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(signature, 'hex'))) return null
  const age = Math.abs(now - Number(time))

  if (Number.isNaN(age) || age > CHANNEL_WINDOW_MS) return null
  if (!nonces.take(nonce!, now)) return null

  return { ip: ip!, city: city!, country: country! }
}

const visitors = new WeakMap<Context, Visitor>()

export const signedVisitor = (c: Context) => visitors.get(c)

/**
 * With no key set the header means nothing, as before there was a web client. With one, a header
 * that does not check out is refused rather than ignored.
 */
export function webClientAddress(key: () => string | undefined): MiddlewareHandler {
  // Room for every request of two windows: a full memory refuses.
  const nonces = new NonceMemory(500_000)

  return async (c, next) => {
    const secret = key()
    const header = c.req.header(WEB_CLIENT_HEADER)

    if (secret && header !== undefined) {
      const url = new URL(c.req.url)
      const visitor = openVisitor(
        secret,
        c.req.method,
        `${url.pathname}${url.search}`,
        header,
        nonces,
      )

      // Not 401: the app reads that as a session that ended, and the fault is a key or a clock.
      if (!visitor) {
        c.header(WEB_CLIENT_REFUSED, '1')

        return c.json(
          { error: { code: 'invalid_web_client', message: 'This request was not accepted' } },
          403,
        )
      }
      visitors.set(c, visitor)
    }

    return next()
  }
}
