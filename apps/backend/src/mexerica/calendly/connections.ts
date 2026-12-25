// The person's Calendly accounts: connect with a pasted key, name, allow Bots one by one, and
// disconnect. The key is sealed on the way in and never sent back to the app or to a Bot.
import { ObjectId } from 'mongodb'

import { agentConversations } from '@/lib/agent/db'
import { isLiveBotOf } from '@/lib/agent/db/read-state'
import { AppError } from '@/lib/errors'
import { logEvent } from '@/lib/observability'

import { normalizeName } from '../connection-name-text'
import { CONNECTION_EFFECTS } from '../connection-policy'
import { openCalendar } from '../google-calendar/seal'

import { hookState, switchesOf } from './notice-state'
import {
  calendlyConnections,
  calendlyDeliveries,
  calendlyNotices,
  ready,
  tokenContext,
} from './store'

import type { CalendlyFetch } from './api'
import type { CalendlyConnection, CalendlyNoticeSwitches } from './store'
import type { ConnectionEffect } from '../connection-policy'

/** `baseUrl` stands in for the server's public address in tests. */
export type CalendlyDeps = { fetch?: CalendlyFetch; baseUrl?: string | null }
export type Owner = { teamId: string; userId: string; membership: number }

export const MAX_ACCOUNTS = 10
export const DEFAULT_NAME = 'Calendly'
const MAX_BOTS = 100

/** The permissions the app asks the person to tick when creating the key. */
export const CALENDLY_SCOPES = [
  'users:read',
  'event_types:read',
  'scheduled_events:read',
  'scheduled_events:write',
  'scheduling_links:write',
  'webhooks:write',
] as const

export type CalendlyAccountView = {
  id: string
  name: string
  calendlyName: string
  email: string
  tokenTail: string
  status: 'active' | 'reconnect'
  missingScopes: string[]
  orgAdmin: boolean | null
  bots: { botId: string; effects: ConnectionEffect[] }[]
  /** Booking notices; an older server sends none, and the app then hides them. */
  notices: { state: ReturnType<typeof hookState>; switches: CalendlyNoticeSwitches }
  createdAt: string
}

export const accountView = (
  row: CalendlyConnection,
  deps: CalendlyDeps = {},
): CalendlyAccountView => ({
  id: row._id.toHexString(),
  name: row.name,
  calendlyName: row.calendlyName,
  email: row.email,
  tokenTail: row.tokenTail,
  status: row.status,
  missingScopes: row.missingScopes,
  orgAdmin: row.orgAdmin,
  bots: row.bots,
  notices: { state: hookState(row, deps), switches: switchesOf(row) },
  createdAt: row.createdAt.toISOString(),
})

export const notFound = () => new AppError(404, 'calendly_not_found', 'Calendly account not found')

export const reconnect = () =>
  new AppError(409, 'calendly_reconnect', 'Calendly refused this key; paste a new one')

export function accountId(raw: string): ObjectId {
  if (!/^[a-f0-9]{24}$/u.test(raw)) throw notFound()

  return new ObjectId(raw)
}

const nameKey = (name: string) => name.normalize('NFC').toLowerCase()

/** The wanted name when no other account has it, else the first free "<wanted> N" from 2. */
export function freeName(wanted: string, others: readonly string[]): string {
  const taken = new Set(others.map(nameKey))

  if (!taken.has(nameKey(wanted))) return wanted
  for (let n = 2; ; n++) {
    const candidate = `${wanted} ${String(n)}`

    if (!taken.has(nameKey(candidate))) return candidate
  }
}

export async function accountsOf(owner: Owner): Promise<CalendlyConnection[]> {
  await ready()

  return calendlyConnections().find(owner).sort({ createdAt: 1, _id: 1 }).toArray()
}

export async function listAccounts(
  owner: Owner,
  deps: CalendlyDeps = {},
): Promise<CalendlyAccountView[]> {
  return (await accountsOf(owner)).map((row) => accountView(row, deps))
}

/** The account's key, opened only on the server and only for a call to Calendly. */
export const tokenOf = (row: CalendlyConnection) => openCalendar(row.token, tokenContext(row))

const accountFilter = (owner: Owner, id: string) => ({ _id: accountId(id), ...owner })

/** Renames one account; a name another account has gets the next free number. Empty restores it. */
export async function renameAccount(
  owner: Owner,
  id: string,
  name: string | null,
): Promise<CalendlyAccountView> {
  const filter = accountFilter(owner, id)
  const accounts = await accountsOf(owner)

  if (!accounts.some(({ _id }) => _id.equals(filter._id))) throw notFound()
  const wanted = (name ? normalizeName(name) : '') || DEFAULT_NAME
  const others = accounts.filter(({ _id }) => !_id.equals(filter._id)).map((each) => each.name)
  const updated = await calendlyConnections().findOneAndUpdate(
    filter,
    { $set: { name: freeName(wanted, others), updatedAt: new Date() } },
    { returnDocument: 'after' },
  )

  if (!updated) throw notFound()

  return accountView(updated)
}

export async function ownBot(owner: Owner, botId: string): Promise<boolean> {
  const bot = await agentConversations().findOne(
    { sessionId: botId, userId: owner.userId, teamId: owner.teamId },
    { projection: { sessionId: 1, userId: 1, teamId: 1, kind: 1, avatar: 1, archivedAt: 1 } },
  )

  return isLiveBotOf(bot, owner.userId, owner.teamId)
}

/**
 * Sets what one Bot may do on one account, and only that Bot: one atomic write replaces its entry,
 * so changes to other Bots made at the same time are kept. No effect removes the Bot.
 */
export async function setAccountBot(
  owner: Owner,
  id: string,
  botId: string,
  effects: ConnectionEffect[],
): Promise<CalendlyAccountView> {
  const filter = accountFilter(owner, id)
  const chosen = CONNECTION_EFFECTS.filter((effect) => effects.includes(effect))

  await ready()
  if (chosen.length > 0 && !(await ownBot(owner, botId))) {
    throw new AppError(400, 'calendly_bot_invalid', 'Choose your own Bots in this team')
  }
  const others = { $filter: { input: '$bots', cond: { $ne: ['$$this.botId', botId] } } }
  const updated = await calendlyConnections().findOneAndUpdate(
    chosen.length > 0
      ? {
          ...filter,
          $or: [{ [`bots.${String(MAX_BOTS - 1)}`]: { $exists: false } }, { 'bots.botId': botId }],
        }
      : filter,
    [
      {
        $set: {
          bots:
            chosen.length > 0 ? { $concatArrays: [others, [{ botId, effects: chosen }]] } : others,
          updatedAt: '$$NOW',
        },
      },
    ],
    { returnDocument: 'after' },
  )

  if (!updated) throw notFound()

  return accountView(updated)
}

/** Turns each booking notice of one account on or off. */
export async function setNoticeSwitches(
  owner: Owner,
  id: string,
  switches: CalendlyNoticeSwitches,
): Promise<CalendlyConnection> {
  await ready()
  const updated = await calendlyConnections().findOneAndUpdate(
    accountFilter(owner, id),
    { $set: { notices: switches, updatedAt: new Date() } },
    { returnDocument: 'after' },
  )

  if (!updated) throw notFound()

  return updated
}

/** What was kept for the notices of these accounts. */
async function eraseNotices(ids: ObjectId[]): Promise<void> {
  const accountIds = ids.map((id) => id.toHexString())

  await calendlyNotices().deleteMany({ accountId: { $in: accountIds } })
  await calendlyDeliveries().deleteMany({ accountId: { $in: accountIds } })
}

/**
 * Removes one account, its sealed key and its notices at once. A pasted key can only be deleted by
 * the person in Calendly, so the app tells them where.
 */
export async function disconnectAccount(owner: Owner, id: string): Promise<CalendlyConnection> {
  await ready()
  const removed = await calendlyConnections().findOneAndDelete(accountFilter(owner, id))

  if (!removed) throw notFound()
  await eraseNotices([removed._id])
  logEvent('info', 'mexerica.calendly.disconnected', {})

  return removed
}

/** Every account matched, removed with its key: erasure, departures and old entries. */
export async function eraseWhere(filter: {
  teamId?: string
  userId?: string
  membership?: { $ne: number }
}): Promise<void> {
  if (!filter.teamId && !filter.userId) throw new AppError(500, 'internal', 'Unscoped erase')
  await ready()
  const ids = (
    await calendlyConnections()
      .find(filter, { projection: { _id: 1 } })
      .toArray()
  ).map((row) => row._id)

  await calendlyConnections().deleteMany({ _id: { $in: ids } })
  await eraseNotices(ids)
  if (!filter.membership) await calendlyNotices().deleteMany(filter)
}
