// Every change is confirmed by the operator's passkey for that one change: the challenge is tied to
// the action, its target, what it carries, the operator's session and address, lasts two minutes and
// is spent on the first answer, right or wrong.
import { createHash, randomBytes } from 'node:crypto'

import { ObjectId } from 'mongodb'

import { db } from '@/lib/db'

import { addressHash } from './address'
import { operatorChallenge, verifyOperatorPasskey } from './login'

import type { verifyAuthenticationResponse } from '@/lib/identity/webauthn'

export const CONFIRMATION_TTL_MS = 2 * 60_000
export const PERSON_ACTIONS = [
  'block',
  'unblock',
  'delete',
  'suspend-pages',
  'restore-pages',
  'restore-reported-pages',
] as const
export type PersonAction = (typeof PERSON_ACTIONS)[number]

export type Asker = { userId: string; sessionId: string; clientIp?: string }

type Confirmation = {
  _id: ObjectId
  ticketHash: string
  action: string
  targetId: string
  /** What the change carries, hashed with the ticket, which is not stored: never the text itself. */
  contentHash?: string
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

const contentHash = (ticket: string, content: string) => hash(`${ticket}:${content}`)

/** Asks for the passkey for one change. With `content`, the change must carry exactly that. */
export async function askChange(
  asker: Asker,
  change: { action: string; targetId: string; content?: string },
  now = new Date(),
): Promise<{ ticket: string; options: unknown } | null> {
  const options = await operatorChallenge(asker.userId, now)

  if (!options) return null
  await ensureIndexes()
  const ticket = randomBytes(32).toString('base64url')

  await confirmations().insertOne({
    _id: new ObjectId(),
    ticketHash: hash(ticket),
    action: change.action,
    targetId: change.targetId,
    ...(change.content === undefined ? {} : { contentHash: contentHash(ticket, change.content) }),
    operatorUserId: asker.userId,
    sessionId: asker.sessionId,
    addressHash: addressHash(ticket, asker.clientIp),
    challenge: options.challenge,
    expiresAt: new Date(now.getTime() + CONFIRMATION_TTL_MS),
  })

  return { ticket, options }
}

/**
 * Spends a confirmation. Each caller names the only actions it runs, so one asked for elsewhere is
 * never taken for its own, and the content it is about to use.
 */
export async function takeChange<Action extends string>(
  asker: Asker,
  answer: { ticket: unknown; response: unknown; origin: string },
  expected: { actions: readonly Action[]; content?: string },
  now = new Date(),
  verify?: typeof verifyAuthenticationResponse,
): Promise<{ action: Action; targetId: string } | null> {
  const { ticket } = answer

  if (typeof ticket !== 'string' || !TICKET.test(ticket)) return null
  const asked = await confirmations().findOneAndUpdate(
    {
      ticketHash: hash(ticket),
      operatorUserId: asker.userId,
      sessionId: asker.sessionId,
      addressHash: addressHash(ticket, asker.clientIp),
      action: { $in: [...expected.actions] },
      usedAt: { $exists: false },
      expiresAt: { $gt: now },
    },
    { $set: { usedAt: now } },
  )
  const action = expected.actions.find((known) => known === asked?.action)
  const content = expected.content === undefined ? undefined : contentHash(ticket, expected.content)

  if (!asked || !action || asked.contentHash !== content) return null
  const verified = await verifyOperatorPasskey(
    {
      userId: asker.userId,
      challenge: asked.challenge,
      response: answer.response,
      origin: answer.origin,
    },
    now,
    verify,
  )

  return verified ? { action, targetId: asked.targetId } : null
}

export const askConfirmation = (
  asker: Asker,
  action: PersonAction,
  targetId: string,
  now = new Date(),
) => askChange(asker, { action, targetId }, now)

/** The change that was confirmed, as it was asked for: the answer cannot name another. */
export const takeConfirmation = (
  asker: Asker,
  ticket: unknown,
  response: unknown,
  origin: string,
  now = new Date(),
  verify?: typeof verifyAuthenticationResponse,
) => takeChange(asker, { ticket, response, origin }, { actions: PERSON_ACTIONS }, now, verify)
