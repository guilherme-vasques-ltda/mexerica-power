// Every change to a person's account is confirmed by the operator's passkey for that one change:
// the challenge is tied to the action, the person, the operator's session and address, lasts two
// minutes and is spent on the first answer, right or wrong.
import { createHash, randomBytes } from 'node:crypto'

import { ObjectId } from 'mongodb'

import { db } from '@/lib/db'

import { operatorChallenge, verifyOperatorPasskey } from './login'

import type { verifyAuthenticationResponse } from '@/lib/identity/webauthn'

export const CONFIRMATION_TTL_MS = 2 * 60_000
export const PERSON_ACTIONS = ['block', 'unblock', 'delete'] as const
export type PersonAction = (typeof PERSON_ACTIONS)[number]

export type Asker = { userId: string; sessionId: string; clientIp?: string }

type Confirmation = {
  _id: ObjectId
  ticketHash: string
  action: PersonAction
  targetId: string
  operatorUserId: string
  sessionId: string
  addressHash: string
  challenge: string
  expiresAt: Date
  usedAt?: Date
}

const TICKET = /^[A-Za-z0-9_-]{43}$/

export const confirmations = () => db().collection<Confirmation>('mexerica_gestao_confirmations')

const hash = (text: string) => createHash('sha256').update(text).digest('hex')
/** Salted by the session, so the row does not say which address it was. */
const addressOf = (asker: Asker) => hash(`${asker.sessionId}:${asker.clientIp ?? ''}`)

let indexes: Promise<unknown> | undefined

function ensureIndexes(): Promise<unknown> {
  indexes ??= Promise.all([
    confirmations().createIndex({ ticketHash: 1 }, { unique: true }),
    confirmations().createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
  ]).catch((error: unknown) => {
    indexes = undefined
    throw error
  })

  return indexes
}

export async function askConfirmation(
  asker: Asker,
  action: PersonAction,
  targetId: string,
  now = new Date(),
): Promise<{ ticket: string; options: unknown } | null> {
  const options = await operatorChallenge(asker.userId, now)

  if (!options) return null
  await ensureIndexes()
  const ticket = randomBytes(32).toString('base64url')

  await confirmations().insertOne({
    _id: new ObjectId(),
    ticketHash: hash(ticket),
    action,
    targetId,
    operatorUserId: asker.userId,
    sessionId: asker.sessionId,
    addressHash: addressOf(asker),
    challenge: options.challenge,
    expiresAt: new Date(now.getTime() + CONFIRMATION_TTL_MS),
  })

  return { ticket, options }
}

/** The change that was confirmed, as it was asked for: the answer cannot name another. */
export async function takeConfirmation(
  asker: Asker,
  ticket: unknown,
  response: unknown,
  origin: string,
  now = new Date(),
  verify?: typeof verifyAuthenticationResponse,
): Promise<{ action: PersonAction; targetId: string } | null> {
  if (typeof ticket !== 'string' || !TICKET.test(ticket)) return null
  const asked = await confirmations().findOneAndUpdate(
    {
      ticketHash: hash(ticket),
      operatorUserId: asker.userId,
      sessionId: asker.sessionId,
      addressHash: addressOf(asker),
      usedAt: { $exists: false },
      expiresAt: { $gt: now },
    },
    { $set: { usedAt: now } },
  )

  if (!asked) return null
  const verified = await verifyOperatorPasskey(
    { userId: asker.userId, challenge: asked.challenge, response, origin },
    now,
    verify,
  )

  return verified ? { action: asked.action, targetId: asked.targetId } : null
}
