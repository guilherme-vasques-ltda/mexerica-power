// Vault generations (MEP-539, "start the Vault again"): an account that started its Vault again
// keeps every earlier generation, sealed and unread, under an owner key of its own. The current
// generation stays under the person's id, so every Vault query (ours and the ones that came from
// the origin) reaches only it, with no filter to forget; an earlier one is never listed, opened,
// written to or wrapped for again, and nothing here deletes it.
import { ObjectId } from 'mongodb'

import { bool, optional } from '@/config/env'
import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'

import type { AuthVariables } from '@/middleware/auth'
import type { MiddlewareHandler } from 'hono'
import type { ClientSession, Collection } from 'mongodb'

export const restartEnabled = () => bool('MEXERICA_VAULT_RESTART', false)

/** The Vault's collections whose rows belong to a generation. */
export const GENERATION_COLLECTIONS = [
  'vault_devices',
  'vault_items',
  'mexerica_vault_entries',
  'mexerica_vault_files',
  'mexerica_vault_passwords',
  'mexerica_vault_recovery_wraps',
] as const

/** The owner key an earlier generation is kept under: never a person's id, never an ObjectId. */
export const archivedOwner = (userId: string, generation: number) =>
  `${userId}~vault-generation-${String(generation)}`

type AccountVault = {
  _id: ObjectId
  vaultGeneration?: number
  vaultRestartedAt?: Date
  /** Set when a device leaves the account's Vault; never cleared, so an emptied Vault stays used. */
  vaultUsedAt?: Date
}

export const accounts = (): Collection<AccountVault> => db().collection('users')

export const accountKey = (userId: string) =>
  ObjectId.isValid(userId) && userId.length === 24 ? new ObjectId(userId) : null

/** The account's Vault generation: 0 for a Vault never started again. */
export async function vaultGeneration(userId: string, session?: ClientSession) {
  const _id = accountKey(userId)
  const account =
    _id &&
    (await accounts().findOne(
      { _id },
      { session, projection: { vaultGeneration: 1, vaultRestartedAt: 1 } },
    ))

  return { generation: account?.vaultGeneration ?? 0, restartedAt: account?.vaultRestartedAt }
}

/** A Vault started again never takes a device as its first on trust: only the restart does that. */
export async function everRestarted(userId: string) {
  return (await vaultGeneration(userId)).generation > 0
}

/** Records, once, that the account's Vault had a device: written as one leaves, never cleared. */
export async function markVaultUsed(userId: string, session?: ClientSession) {
  const _id = accountKey(userId)

  if (_id)
    await accounts().updateOne(
      { _id, vaultUsedAt: { $exists: false } },
      { $set: { vaultUsedAt: new Date() } },
      { session },
    )
}

/**
 * Whether the account ever had a Vault device: a device row, current or of an earlier generation,
 * the mark a removed one left, or a generation. Only a removal deletes a device row.
 */
export async function vaultEverUsed(userId: string) {
  const _id = accountKey(userId)
  const marked =
    _id &&
    (await accounts().findOne(
      {
        _id,
        $or: [{ vaultUsedAt: { $exists: true } }, { vaultGeneration: { $exists: true } }],
      },
      { projection: { _id: 1 } },
    ))

  if (marked) return true
  const device = await db()
    .collection('vault_devices')
    .findOne({ $or: [{ userId }, { vaultOwner: userId }] }, { projection: { _id: 1 } })

  return !!device
}

type RetiredDevice = { _id: string; userId: string; vaultOwner: string; sessionId?: string }

const devices = (): Collection<RetiredDevice & { state: string }> =>
  db().collection('vault_devices')

/** Whether this session belongs to a retired device and to no device of the current generation. */
export async function retiredSession(userId: string, sessionId: string | undefined) {
  if (!sessionId) return false
  const retired = await devices().findOne(
    { vaultOwner: userId, state: 'retired', sessionId },
    { projection: { _id: 1 } },
  )

  return (
    !!retired &&
    !(await devices().findOne(
      { userId, sessionId, state: { $ne: 'retired' } },
      { projection: { _id: 1 } },
    ))
  )
}

export const restartedElsewhere = () =>
  new AppError(
    403,
    'vault_restarted',
    'Your Vault was started again on another device. This device is no longer in it.',
  )

/** Refuses every Vault write from a session tied to a retired device; reads see only the new Vault. */
export const refuseRetiredWrites: MiddlewareHandler<{ Variables: AuthVariables }> = async (
  c,
  next,
) => {
  if (restartEnabled() && c.req.method !== 'GET' && c.req.method !== 'HEAD') {
    if (await retiredSession(c.get('userId'), c.get('sessionId'))) throw restartedElsewhere()
  }
  await next()
}

export async function setupVaultGenerationIndexes(): Promise<void> {
  await Promise.all(
    GENERATION_COLLECTIONS.map((name) =>
      db()
        .collection(name)
        .createIndex(
          { vaultOwner: 1 },
          { partialFilterExpression: { vaultOwner: { $exists: true } } },
        ),
    ),
  )
}

/**
 * Whether an account with no Vault trace may still have had a Vault before the trace existed: one
 * created before `MEXERICA_VAULT_HISTORY_SINCE` (the day the marks began), or any account when that
 * date is not set. Such an account sets up its first device only with a fresh confirmation (the
 * restart's own flow), never on trust; one created after it is new.
 */
export async function beforeHistory(userId: string) {
  const since = Date.parse(optional('MEXERICA_VAULT_HISTORY_SINCE') ?? '')
  const _id = accountKey(userId)

  if (!_id || Number.isNaN(since)) return true
  const account = await db()
    .collection<{ _id: ObjectId; createdAt?: Date }>('users')
    .findOne({ _id }, { projection: { createdAt: 1 } })

  return !account?.createdAt || account.createdAt.getTime() < since
}
