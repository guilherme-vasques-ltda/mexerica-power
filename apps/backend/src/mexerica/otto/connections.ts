// A person's Otto accounts in a team (MEP-1289): connect with a key, name, allow Bot by Bot,
// disconnect. The key is sealed at rest and only ever leaves this server towards Otto.
import { ObjectId } from 'mongodb'

import { isLiveBotOf } from '@/lib/agent/db/read-state'
import { agentConversations } from '@/lib/agent/db/shared'
import { AppError } from '@/lib/errors'

import { accountBotsAtConnect, roomForBot } from '../account-bots'
import { confirmNewAccountBots } from '../connection-bot-access'

import { ottoSealer } from './availability'
import { callOtto, OttoError } from './client'
import { ottoConnections, ready, sha256 } from './store'

import type { BotAccessChoice } from '../connection-bot-access'
import type { OttoDeps } from './client'
import type { OttoConnection, OttoNetwork, OttoPage } from './store'

export const MAX_ACCOUNTS = 10
const NAME_MAX = 64
const PRODUCT = 'Otto'

export type Owner = { teamId: string; userId: string; membership: number }

export type OttoAccountView = {
  id: string
  name: string
  status: OttoConnection['status']
  accountName: string | null
  accountEmail: string | null
  networks: OttoNetwork[]
  pages: OttoPage[]
  canPublish: boolean
  botIds: string[]
  newBots: boolean
  createdAt: string
}

export const accountView = (row: OttoConnection): OttoAccountView => ({
  id: row._id.toHexString(),
  name: row.name,
  status: row.status,
  accountName: row.accountName,
  accountEmail: row.accountEmail,
  networks: row.networks,
  pages: row.pages,
  canPublish: row.scopes.includes('publishing:execute'),
  botIds: row.botIds,
  newBots: row.newBots === true,
  createdAt: row.createdAt.toISOString(),
})

const notFound = () => new AppError(404, 'otto_account_not_found', 'This Otto account is gone')

export function connectionId(raw: string): ObjectId {
  if (!ObjectId.isValid(raw) || new ObjectId(raw).toHexString() !== raw) throw notFound()

  return new ObjectId(raw)
}

const text = (value: unknown, max = 200): string | null =>
  typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : null

const record = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}

const idOf = (value: unknown): string | null =>
  typeof value === 'string' || typeof value === 'number' ? text(String(value), 20) : null

const NETWORKS = new Set(['x', 'linkedin', 'threads'])
const STATUSES = new Set(['active', 'expired', 'missing'])

/** Who the key acts as, read from Otto's whoami: the account, its networks and pages. */
export function identityOf(raw: unknown) {
  const who = record(raw)
  const account = record(who.account)
  const accountId = text(account.id, 128)

  if (!accountId) throw new OttoError('otto_unavailable', 'Otto did not say who the key is')
  const networks: OttoNetwork[] = (Array.isArray(who.socialAccounts) ? who.socialAccounts : [])
    .map(record)
    .filter((row) => NETWORKS.has(String(row.network)))
    .map((row) => ({
      network: row.network as OttoNetwork['network'],
      status: (STATUSES.has(String(row.status)) ? row.status : 'missing') as OttoNetwork['status'],
      name: text(row.name, 120),
      handle: text(row.handle, 120),
    }))
  const pages: OttoPage[] = (Array.isArray(who.linkedinPages) ? who.linkedinPages : [])
    .map(record)
    .map((row) => ({
      id: idOf(row.id ?? row.organizationId),
      name: text(row.name, 120),
    }))
    .filter((row): row is OttoPage => Boolean(row.id && /^\d{1,20}$/u.test(row.id) && row.name))
  const scopes = (
    Array.isArray(record(who.credential).scopes) ? (record(who.credential).scopes as unknown[]) : []
  )
    .filter((scope): scope is string => typeof scope === 'string')
    .slice(0, 20)

  return {
    accountId,
    accountName: text(account.name, 120),
    accountEmail: text(account.email, 254),
    networks,
    pages,
    scopes,
  }
}

const own = (owner: Owner) => ({
  teamId: owner.teamId,
  userId: owner.userId,
  membership: owner.membership,
})

export async function listAccounts(owner: Owner): Promise<OttoAccountView[]> {
  await ready()
  const rows = await ottoConnections().find(own(owner)).sort({ createdAt: 1 }).toArray()

  return rows.map(accountView)
}

async function nextName(owner: Owner): Promise<string> {
  const names = new Set(
    (
      await ottoConnections()
        .find(own(owner), { projection: { name: 1 } })
        .toArray()
    ).map((row) => row.name),
  )

  if (!names.has(PRODUCT)) return PRODUCT
  for (let n = 2; ; n += 1) if (!names.has(`${PRODUCT} ${n}`)) return `${PRODUCT} ${n}`
}

const KEY_SHAPE = /^[\x21-\x7e]{16,512}$/u

/**
 * Checks the key with Otto, then keeps it sealed. The same Otto account is refused twice. Who will
 * use it is read against the person's Bots as they are now, before Otto is asked anything.
 */
export async function connectAccount(
  owner: Owner,
  input: { key: string; name?: string | null; bots?: BotAccessChoice },
  deps: OttoDeps = {},
): Promise<OttoAccountView> {
  const key = input.key.trim()

  if (!KEY_SHAPE.test(key)) throw new AppError(400, 'otto_key_invalid', 'This is not an Otto key')
  await ready()
  if ((await ottoConnections().countDocuments(own(owner))) >= MAX_ACCOUNTS) {
    throw new AppError(409, 'otto_account_limit', 'At most 10 Otto accounts')
  }
  const { botAccess } = await confirmNewAccountBots({
    ...owner,
    ...(input.bots ? { botAccess: input.bots } : {}),
  })
  const identity = identityOf(await callOtto(key, 'whoami', {}, deps))

  await ottoConnections().deleteMany({
    teamId: owner.teamId,
    userId: owner.userId,
    membership: { $ne: owner.membership },
  })
  if (!identity.scopes.includes('content:read')) {
    throw new AppError(400, 'otto_key_scope', 'The key needs at least the read permission')
  }
  if (await ottoConnections().countDocuments({ ...own(owner), accountId: identity.accountId })) {
    throw new AppError(409, 'otto_account_exists', 'This Otto account is already connected')
  }
  const now = new Date()
  const name = text(input.name, NAME_MAX) ?? (await nextName(owner))

  try {
    const row: Omit<OttoConnection, '_id'> = {
      ...own(owner),
      name,
      key: ottoSealer.seal(key),
      keyHash: sha256(key),
      ...identity,
      status: 'active',
      ...(await accountBotsAtConnect(owner, botAccess)),
      createdAt: now,
      updatedAt: now,
    }
    const { insertedId } = await ottoConnections().insertOne(row as OttoConnection)

    return accountView({ ...row, _id: insertedId })
  } catch (error) {
    if ((error as { code?: number }).code === 11000) {
      throw new AppError(409, 'otto_account_exists', 'This Otto account is already connected')
    }
    throw error
  }
}

async function update(owner: Owner, id: string, filter: object, change: object) {
  await ready()
  const row = await ottoConnections().findOneAndUpdate(
    { _id: connectionId(id), ...own(owner), ...filter },
    { ...change, $set: { ...(change as { $set?: object }).$set, updatedAt: new Date() } },
    { returnDocument: 'after' },
  )

  if (!row) throw notFound()

  return accountView(row)
}

export const renameAccount = (owner: Owner, id: string, name: string) =>
  update(owner, id, {}, { $set: { name: name.trim().slice(0, NAME_MAX) } })

async function ownBot(owner: Owner, botId: string): Promise<boolean> {
  const bot = await agentConversations().findOne(
    { sessionId: botId, userId: owner.userId, teamId: owner.teamId },
    { projection: { sessionId: 1, userId: 1, teamId: 1, kind: 1, avatar: 1, archivedAt: 1 } },
  )

  return Boolean(bot && isLiveBotOf(bot, owner.userId, owner.teamId))
}

/** Allows or stops one Bot on one account, and only that Bot. */
export async function setAccountBot(owner: Owner, id: string, botId: string, allowed: boolean) {
  if (allowed && !(await ownBot(owner, botId))) {
    throw new AppError(400, 'otto_bot_invalid', 'Choose your own Bots in this team')
  }

  return allowed
    ? update(
        owner,
        id,
        { status: 'active', ...roomForBot('botIds') },
        { $addToSet: { botIds: botId } },
      )
    : update(owner, id, {}, { $pull: { botIds: botId } })
}

/** Whether each Bot the person makes later gets this account; the Bots they have do not change. */
export const setNewBots = (owner: Owner, id: string, allowed: boolean) =>
  allowed
    ? update(owner, id, { status: 'active' }, { $set: { newBots: true } })
    : update(owner, id, {}, { $unset: { newBots: '' } })

/** Reads who the key is again; a refused key marks the account to reconnect. */
export async function refreshAccount(owner: Owner, id: string, deps: OttoDeps = {}) {
  const row = await accountRow(owner, id, { allowReconnect: true })

  try {
    const identity = identityOf(await callOtto(keyOf(row), 'whoami', {}, deps))

    if (identity.accountId !== row.accountId)
      throw new OttoError('otto_key_invalid', 'Other account')

    return await update(owner, id, {}, { $set: { ...identity, status: 'active' } })
  } catch (error) {
    if (error instanceof OttoError && error.code === 'otto_key_invalid') {
      return update(owner, id, {}, { $set: { status: 'reconnect' } })
    }
    throw error
  }
}

/** Forgets the key and the account here. Otto keeps the key until the person deletes it there. */
export async function disconnectAccount(owner: Owner, id: string) {
  await ready()
  const removed = await ottoConnections().findOneAndDelete({ _id: connectionId(id), ...own(owner) })

  if (!removed) throw notFound()

  return { ok: true as const }
}

export async function accountRow(
  owner: Owner,
  id: string,
  options: { allowReconnect?: boolean } = {},
): Promise<OttoConnection> {
  await ready()
  const row = await ottoConnections().findOne({ _id: connectionId(id), ...own(owner) })

  if (!row) throw notFound()
  if (row.status !== 'active' && !options.allowReconnect) {
    throw new AppError(409, 'otto_reconnect', 'The Otto key stopped working')
  }

  return row
}

export const keyOf = (row: OttoConnection) => ottoSealer.open(row.key)

/** Marks an account whose key Otto refused, so the page asks for a new one. */
export async function markReconnect(row: OttoConnection) {
  await ottoConnections().updateOne(
    { _id: row._id },
    { $set: { status: 'reconnect', updatedAt: new Date() } },
  )
}

/** Active accounts this Bot may use. */
export async function accountsForBot(owner: Owner, botId: string): Promise<OttoConnection[]> {
  await ready()

  return ottoConnections()
    .find({ ...own(owner), status: 'active', botIds: botId })
    .sort({ createdAt: 1 })
    .toArray()
}

export async function eraseWhere(filter: { teamId: string } | { userId: string }) {
  await ready()
  await ottoConnections().deleteMany(filter)
}
