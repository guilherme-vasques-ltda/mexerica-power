// The challenge records behind the fresh proof of identity (MEP-539, RC1/RC2): what they hold,
// who may answer them, and what is still to prove.
import { createHmac, hkdfSync, timingSafeEqual } from 'node:crypto'

import { config } from '@/config'
import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { sha256Hex } from '@/mexerica/sha256-hex'

import { accountKey, restartEnabled } from './generation'

import type { SocialProvider } from '@/lib/identity/social'
import type { Collection } from 'mongodb'

export const CHALLENGE_TTL_MS = 15 * 60 * 1000
export const RECEIPT_TTL_MS = 5 * 60 * 1000
export const CHALLENGES_PER_HOUR = 3
export const MAX_FAILURES = 5
export const RESTART_EVERY_MS = 24 * 60 * 60 * 1000
export const ACT = 'vault_restart'

export type Method = 'password' | SocialProvider
export type Step = 'password' | 'social' | 'mfa' | 'email_code'

export type ChallengeDoc = {
  _id: string
  kind: 'challenge'
  act: typeof ACT
  userId: string
  sessionId: string
  /** The Vault generation the receipt may end; a restart in between voids it. */
  generation: number
  method: Method
  needsMfa: boolean
  startedAt: Date
  expiresAt: Date
  purgeAt: Date
  failures: number
  /** Hash of the one-time link that opens the provider in the browser. */
  browserToken?: string
  /** Set by the provider's answer: true when it says it signed the person in after `startedAt`. */
  socialFresh?: boolean
  passwordOk?: true
  mfaOk?: true
  emailCodeHash?: string
  emailOk?: true
  /** SHA-256 of the receipt; the receipt itself is never kept. */
  receipt?: string
  receiptExpiresAt?: Date
  used?: true
}

export type RestartRecord = {
  _id: string
  kind: 'restart'
  userId: string
  generation: number
  deviceId: string
  retiredDevices: number
  at: Date
}

export const restarts = (): Collection<ChallengeDoc | RestartRecord> =>
  db().collection('mexerica_vault_restarts')
export const challenges = () => restarts() as unknown as Collection<ChallengeDoc>

type Account = {
  email: string
  passwordHash?: string
  googleID?: string
  appleID?: string
  oidcID?: string
}
const accountFields = { email: 1, passwordHash: 1, googleID: 1, appleID: 1, oidcID: 1 }

export async function account(userId: string): Promise<Account> {
  const _id = accountKey(userId)
  const found =
    _id &&
    (await db()
      .collection<Account & { _id: typeof _id }>('users')
      .findOne({ _id, deletedAt: { $exists: false } }, { projection: accountFields }))

  if (!found) throw new AppError(401, 'unauthorized', 'Account is no longer available')

  return found
}

export const sha256 = (value: string) => sha256Hex(value)

export function requireRestart(sessionId: string | undefined): asserts sessionId is string {
  if (!restartEnabled()) throw new AppError(404, 'not_found', 'Not found')
  if (!sessionId)
    throw new AppError(403, 'vault_session_required', 'Sign in on this device to do this')
}

export const tooSoon = () =>
  new AppError(429, 'vault_restart_limit', 'Your Vault was started again recently; try tomorrow')

/** What is still to prove; empty once the receipt can be issued. */
export function remaining(doc: ChallengeDoc): Step[] {
  const steps: Step[] = []

  if (doc.method === 'password' && !doc.passwordOk) steps.push('password')
  if (doc.method !== 'password') {
    if (doc.socialFresh === undefined) steps.push('social')
    else if (!doc.socialFresh && !doc.needsMfa && !doc.emailOk) steps.push('email_code')
  }
  if (doc.needsMfa && !doc.mfaOk) steps.push('mfa')

  return steps
}

export const invalid = () =>
  new AppError(403, 'vault_restart_challenge_invalid', 'Start confirming who you are again')

/** The challenge as long as it can still be answered: this person, session, unspent and fresh. */
export async function open(userId: string, sessionId: string, challengeId: string) {
  const doc = await challenges().findOne({
    _id: challengeId,
    kind: 'challenge',
    userId,
    sessionId,
    used: { $exists: false },
    receipt: { $exists: false },
    expiresAt: { $gt: new Date() },
    failures: { $lt: MAX_FAILURES },
  })

  if (!doc) throw invalid()

  return doc
}

export const failed = (id: string) => challenges().updateOne({ _id: id }, { $inc: { failures: 1 } })

let codeKey: Buffer | null = null

export function emailCodeHash(challengeId: string, code: string) {
  if (!codeKey) {
    const secret = config.auth.jwtSecret

    if (!secret) throw new AppError(503, 'vault_restart_email_unavailable', 'Contact support')
    codeKey = Buffer.from(hkdfSync('sha256', secret, '', 'mexerica-vault-restart-code-v1', 32))
  }

  return createHmac('sha256', codeKey).update(`${challengeId}:${code}`).digest('hex')
}

export const sameHex = (a: string, b: string) => {
  const left = Buffer.from(a, 'hex')
  const right = Buffer.from(b, 'hex')

  return left.length === right.length && timingSafeEqual(left, right)
}
