// The credential of one bot turn woken by WhatsApp: the turn's MCP accepts it only while the
// wake's lease is still held, and only for this bot, attempt of the number, batch of contacts and
// the runtime the turn was sent to.
// It is signed with a key derived from the session key, so nothing is stored for it.
import { createHmac, timingSafeEqual } from 'node:crypto'

import type { SessionSealKeys } from './session-crypto'

export type TurnClaims = {
  botId: string
  teamId: string
  ownerId: string
  generation: number
  leaseId: string
  contactIds: string[]
  /** The bot's runtime the turn runs on; the turn ends once the bot is no longer on it. */
  runtimeId: string
  expiresAt: number
}

const PREFIX = 'mxwt1'

type SealKey = SessionSealKeys['current']

const turnKey = (sealKey: SealKey) =>
  createHmac('sha256', sealKey.key).update('mexerica-whatsapp-turn-credential-v1').digest()

const mac = (key: SealKey, body: string) =>
  createHmac('sha256', turnKey(key)).update(`${PREFIX}.${body}`).digest()

export function mintTurnCredential(keys: SessionSealKeys, claims: TurnClaims): string {
  const body = Buffer.from(JSON.stringify(claims)).toString('base64url')

  return `${PREFIX}.${body}.${mac(keys.current, body).toString('base64url')}`
}

const isClaims = (value: unknown): value is TurnClaims => {
  const c = value as Partial<TurnClaims> | null

  return (
    typeof c?.botId === 'string' &&
    typeof c.teamId === 'string' &&
    typeof c.ownerId === 'string' &&
    Number.isSafeInteger(c.generation) &&
    typeof c.leaseId === 'string' &&
    Array.isArray(c.contactIds) &&
    c.contactIds.length > 0 &&
    c.contactIds.every((id) => typeof id === 'string') &&
    typeof c.runtimeId === 'string' &&
    c.runtimeId.length > 0 &&
    Number.isFinite(c.expiresAt)
  )
}

/** The claims of a credential this server signed that has not expired, or null. */
export function readTurnCredential(
  keys: SessionSealKeys,
  credential: string,
  now: Date,
): TurnClaims | null {
  const [prefix, body, signature, extra] = credential.split('.')

  if (prefix !== PREFIX || !body || !signature || extra !== undefined) return null
  const given = Buffer.from(signature, 'base64url')
  const signed = [keys.current, keys.previous]
    .filter((key): key is SealKey => Boolean(key))
    .some((key) => {
      const expected = mac(key, body)

      return expected.length === given.length && timingSafeEqual(expected, given)
    })

  if (!signed) return null
  let claims: unknown

  try {
    claims = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'))
  } catch {
    return null
  }

  return isClaims(claims) && claims.expiresAt > now.getTime() ? claims : null
}
