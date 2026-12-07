import { ObjectId } from 'mongodb'

import { db } from '@/lib/db'
import { users } from '@/lib/identity/shared'

/**
 * A person's right to IA do Mexerica, one document per account. Nothing grants it yet: it is the
 * place a paid plan (or an admin) writes when it does; until then, only the server's list allows.
 */
export type MexericaAiAccess = {
  /** The account's user id. */
  _id: string
  /** What granted it, e.g. a plan or a person's decision. */
  source: string
  grantedAt: Date
  /** When it ends; none is until revoked. */
  until?: Date
}

export const mexericaAiAccessGrants = () => db().collection<MexericaAiAccess>('mexerica_ai_access')

/**
 * Whether the account proved it owns its email. Every way to sign up does that before the account
 * exists (a verified Google, Apple or OIDC email, or an emailed code) and then records where it came
 * from; an account made another way, such as by the operator's bootstrap, has neither mark.
 */
export async function emailVerified(userId: string): Promise<boolean> {
  if (!ObjectId.isValid(userId)) return false
  const user = await users().findOne(
    { _id: new ObjectId(userId), deletedAt: { $exists: false } },
    { projection: { _id: 0, signupSource: 1, googleID: 1, appleID: 1, oidcID: 1 } },
  )

  return Boolean(user && (user.signupSource || user.googleID || user.appleID || user.oidcID))
}

/** Whether the account holds a right to IA do Mexerica that has not ended. */
export async function hasMexericaAiAccess(userId: string, now = new Date()): Promise<boolean> {
  const grant = await mexericaAiAccessGrants().findOne(
    { _id: userId, $or: [{ until: { $exists: false } }, { until: { $gt: now } }] },
    { projection: { _id: 1 } },
  )

  return grant !== null
}

/**
 * Who may use IA do Mexerica: a confirmed email, and either a place on the server's list or a
 * right of the account's own. Nobody else, so there is no free use.
 */
export function mexericaAiAllowed(allowedUsers: readonly string[]) {
  return async (userId: string) =>
    (allowedUsers.includes(userId) || (await hasMexericaAiAccess(userId))) &&
    (await emailVerified(userId))
}
