// The authorization a person gave Sign in with Apple, kept so deleting the account can end it at
// Apple (App Review Guideline 5.1.1(v)). Only the sealed refresh token of the latest sign-in is
// kept, and only on a server that erases deleted accounts in full. The authorization code is never
// kept: Apple takes it once, within five minutes. An account that has not signed in with Apple
// since has no token: it is deleted all the same, and the person ends the authorization in their
// Apple Account settings (TN3194).
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { decryptLinearSecret, encryptLinearSecret } from '@/lib/byos/secrets'
import { db } from '@/lib/db'
import { users } from '@/lib/identity/shared'
import { logError } from '@/lib/observability'

import type { EncryptedSecret } from '@/lib/byos/secrets'

const REVOKE_URL = 'https://appleid.apple.com/auth/revoke'
const UNOWNED_MS = 24 * 60 * 60 * 1000

type AppleGrant = {
  /** Apple's id for the person in this app. */
  _id: string
  secret: EncryptedSecret
  updatedAt: Date
  userId?: string
  /** Only while no account owns it: a sign-in that was never finished. */
  expiresAt?: Date
}

export type AppleClient = { clientId: string; secret: string }

export const appleGrants = () => db().collection<AppleGrant>('mexerica_apple_grants')

let indexes: Promise<unknown> | undefined

function ready() {
  indexes ??= appleGrants()
    .createIndexes([
      { key: { expiresAt: 1 }, expireAfterSeconds: 0, name: 'apple_grant_unowned_ttl' },
      { key: { userId: 1 }, name: 'apple_grant_user' },
    ])
    .catch((error: unknown) => {
      indexes = undefined
      throw error
    })

  return indexes
}

/** Never fails the sign-in: a grant that could not be kept is logged. */
export async function keepAppleGrant(
  sub: string,
  refreshToken: unknown,
  on = config.mexericaAccountErasure.mode === 'erase',
) {
  if (!on || typeof refreshToken !== 'string' || !refreshToken) return
  try {
    await ready()
    const now = new Date()

    await appleGrants().updateOne(
      { _id: sub },
      {
        $set: { secret: encryptLinearSecret(refreshToken), updatedAt: now },
        $setOnInsert: { expiresAt: new Date(now.getTime() + UNOWNED_MS) },
      },
      { upsert: true },
    )
  } catch (error) {
    logError('apple_grant.keep_failed', error)
  }
}

/** The account that signed in, or was connected, with this Apple identity. */
export async function ownAppleGrant(sub: string, userId: string) {
  await appleGrants()
    .updateOne({ _id: sub }, { $set: { userId }, $unset: { expiresAt: '' } })
    .catch((error: unknown) => {
      logError('apple_grant.own_failed', error)
    })
}

/** The account signs in with Apple and this server holds no token to end that with. */
export async function appleEndsByHand(userId: string): Promise<boolean> {
  const user = await users().findOne({ _id: new ObjectId(userId) }, { projection: { appleID: 1 } })

  return Boolean(user?.appleID) && !(await appleGrants().countDocuments({ userId }))
}

/**
 * Ends the account's authorization at Apple, then forgets the token. Throws while Apple has not
 * confirmed, so the erasure waits and asks again; Apple also confirms one that had already ended.
 */
export async function eraseAppleGrants(userId: string, client: () => Promise<AppleClient>) {
  for (const { _id, secret } of await appleGrants().find({ userId }).toArray()) {
    const settings = await client()
    const response = await fetch(REVOKE_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: settings.clientId,
        client_secret: settings.secret,
        token: decryptLinearSecret(secret),
        token_type_hint: 'refresh_token',
      }),
      signal: AbortSignal.timeout(10_000),
    })

    if (!response.ok) throw new Error(`Apple revoke answered ${String(response.status)}`)
    await appleGrants().deleteOne({ _id, userId, 'secret.ciphertext': secret.ciphertext })
  }
}
