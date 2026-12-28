// Signing in to the management area: the account's address and a code sent only for this area,
// then one of the account's passkeys, checked for this area's address alone. Every failure looks
// the same from outside, so the sign-in does not tell who is an operator.
import { createHash, randomBytes } from 'node:crypto'

import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { db } from '@/lib/db'
import { consumeEmailOtp, GESTAO_OTP_SCOPE, requestEmailOtp } from '@/lib/email-otp'
import { users } from '@/lib/identity/shared'
import {
  generateAuthenticationOptions,
  verifyAuthenticationResponse,
} from '@/lib/identity/webauthn'
import { logEvent } from '@/lib/observability'

import { findActiveOperator } from './operators'
import { startGestaoSession } from './sessions'

import type { StoredPasskey } from '@/lib/identity/mfa-passkeys'
import type { AuthenticationResponseJSON } from '@simplewebauthn/server'

export const CODE_TTL_MS = 10 * 60_000
export const LOGIN_TTL_MS = 5 * 60_000
const TOKEN = /^[A-Za-z0-9_-]{43}$/

type PendingLogin = {
  _id: ObjectId
  tokenHash: string
  userId: string
  challenge: string
  createdAt: Date
  expiresAt: Date
  usedAt?: Date
}

export const gestaoLogins = () => db().collection<PendingLogin>('mexerica_gestao_logins')

const hash = (token: string) => createHash('sha256').update(token).digest('hex')

let indexes: Promise<unknown> | undefined

function ensureIndexes(): Promise<unknown> {
  indexes ??= Promise.all([
    gestaoLogins().createIndex({ tokenHash: 1 }, { unique: true }),
    gestaoLogins().createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
  ]).catch((error: unknown) => {
    indexes = undefined
    throw error
  })

  return indexes
}

type Account = {
  _id: ObjectId
  email?: string
  language?: string
  mfa?: { passkeys?: StoredPasskey[] }
}

/** A live account with a live grant, found by its exact address or id; otherwise null. */
async function operatorAccount(by: { email: string } | { id: string }, now: Date) {
  const filter =
    'email' in by
      ? { email: by.email.trim().toLowerCase() }
      : ObjectId.isValid(by.id)
        ? { _id: new ObjectId(by.id) }
        : null

  if (!filter || ('email' in filter && (!filter.email || filter.email.length > 254))) return null
  const account = await users().findOne<Account>(
    { ...filter, deletedAt: { $exists: false } },
    { projection: { email: 1, language: 1, 'mfa.passkeys': 1 } },
  )

  if (!account) return null
  if (
    config.mexericaModeration.operator &&
    config.mexericaModeration.operator !== account._id.toHexString()
  )
    return null
  const operator = await findActiveOperator(account._id.toHexString(), now)

  return operator ? { account, operator } : null
}

const CODE_TEXT: Record<string, (code: string) => { subject: string; text: string }> = {
  pt: (code) => ({
    subject: `${code} é o seu código da gestão do Mexerica`,
    text: `Seu código para entrar na gestão do Mexerica é ${code}. Ele vale por 10 minutos.\n\nSe não foi você, ignore este e-mail.`,
  }),
  es: (code) => ({
    subject: `${code} es tu código de la gestión de Mexerica`,
    text: `Tu código para entrar en la gestión de Mexerica es ${code}. Vale por 10 minutos.\n\nSi no fuiste tú, ignora este correo.`,
  }),
  en: (code) => ({
    subject: `${code} is your Mexerica management code`,
    text: `Your code to sign in to Mexerica management is ${code}. It expires in 10 minutes.\n\nIf this wasn't you, ignore this email.`,
  }),
}

const codeText = (language: string | undefined) =>
  CODE_TEXT[(language ?? '').slice(0, 2)] ?? CODE_TEXT.en!

/**
 * Sends a management code when the address belongs to a live account with a live grant. Never
 * throws and never says which: the caller answers the same either way, before this finishes.
 */
export async function requestGestaoCode(
  email: string,
  clientIp: string | undefined,
  now = new Date(),
  send: typeof requestEmailOtp = requestEmailOtp,
): Promise<'sent' | 'skipped'> {
  try {
    const found = await operatorAccount({ email }, now)

    if (!found?.account.email) return 'skipped'
    await send(
      found.account.email,
      clientIp,
      {},
      {
        id: GESTAO_OTP_SCOPE,
        expiresAt: new Date(now.getTime() + CODE_TTL_MS),
        message: codeText(found.account.language),
      },
    )

    return 'sent'
  } catch (error) {
    // Cooldown, quota, delivery: all the same to the caller, and no address in the log.
    logEvent('warn', 'gestao.login.code_not_sent', {
      reason: error instanceof Error ? error.name : 'unknown',
    })

    return 'skipped'
  }
}

const challengeFor = (passkeys: StoredPasskey[]) =>
  generateAuthenticationOptions({
    rpID: config.webauthn.rpId,
    allowCredentials: passkeys.map((p) => ({ id: p.id, transports: p.transports as never })),
    userVerification: 'required',
  })

/** A passkey challenge for a live operator already signed in; null when there is no passkey. */
export async function operatorChallenge(userId: string, now = new Date()) {
  const found = await operatorAccount({ id: userId }, now)
  const passkeys = found?.account.mfa?.passkeys ?? []

  return passkeys.length ? challengeFor(passkeys) : null
}

/** The code was right for a live operator with a passkey: a pending login and its passkey challenge. */
export async function verifyGestaoCode(
  email: string,
  code: string,
  now = new Date(),
): Promise<{ login: string; options: unknown } | null> {
  try {
    await consumeEmailOtp(email, code, GESTAO_OTP_SCOPE)
  } catch {
    return null
  }
  const found = await operatorAccount({ email }, now)
  const passkeys = found?.account.mfa?.passkeys ?? []

  if (!found || !passkeys.length) return null
  await ensureIndexes()
  const options = await challengeFor(passkeys)
  const login = randomBytes(32).toString('base64url')

  await gestaoLogins().insertOne({
    _id: new ObjectId(),
    tokenHash: hash(login),
    userId: found.account._id.toHexString(),
    challenge: options.challenge,
    createdAt: now,
    expiresAt: new Date(now.getTime() + LOGIN_TTL_MS),
  })

  return { login, options }
}

type Verify = typeof verifyAuthenticationResponse

/**
 * The passkey's answer to a pending login. The login is spent on the first try, right or wrong;
 * the key must be the account's, signed for the management area's address with the person
 * verified, and its counter must move forward. Only then is a session started.
 */
export async function finishGestaoPasskey(
  loginToken: unknown,
  response: unknown,
  origin: string,
  now = new Date(),
  verify: Verify = verifyAuthenticationResponse,
  clientIp?: string,
): Promise<{ token: string; expiresAt: Date } | null> {
  if (typeof loginToken !== 'string' || !TOKEN.test(loginToken)) return null
  const pending = await gestaoLogins().findOneAndUpdate(
    { tokenHash: hash(loginToken), usedAt: { $exists: false }, expiresAt: { $gt: now } },
    { $set: { usedAt: now } },
  )

  if (!pending) return null
  const { userId, challenge } = pending

  if (!(await verifyOperatorPasskey({ userId, challenge, response, origin }, now, verify)))
    return null

  return startGestaoSession(userId, now, now, clientIp)
}

/** Whether a live operator's own passkey signed this challenge for this address, just now. */
export async function verifyOperatorPasskey(
  given: { userId: string; challenge: string; response: unknown; origin: string },
  now: Date,
  verify: Verify = verifyAuthenticationResponse,
): Promise<boolean> {
  const found = await operatorAccount({ id: given.userId }, now)
  const answer = given.response as AuthenticationResponseJSON | null
  const passkey = found?.account.mfa?.passkeys?.find((p) => p.id === answer?.id)

  if (!found || !passkey || !answer || typeof answer !== 'object') return false
  const verified = await verify({
    response: answer,
    expectedChallenge: given.challenge,
    expectedOrigin: [given.origin],
    expectedRPID: config.webauthn.rpId,
    credential: {
      id: passkey.id,
      publicKey: Buffer.from(passkey.publicKey, 'base64url'),
      counter: passkey.counter,
      transports: passkey.transports,
    },
    requireUserVerification: true,
  }).catch(() => null)

  if (!verified?.verified || !verified.authenticationInfo.userVerified) return false
  const next = verified.authenticationInfo.newCounter

  if ((passkey.counter > 0 || next > 0) && next <= passkey.counter) return false
  // Only the counter this answer was checked against may move: a parallel answer loses.
  const moved = await users().updateOne(
    {
      _id: found.account._id,
      'mfa.passkeys': { $elemMatch: { id: passkey.id, counter: passkey.counter } },
    },
    { $set: { 'mfa.passkeys.$.counter': next } },
  )

  return moved.modifiedCount === 1 || next === passkey.counter
}
