import { ObjectId } from 'mongodb'

import { agentConversations } from '@/lib/agent/db'
import { AppError } from '@/lib/errors'

import { ACCOUNT_BOT, takesAccountsOf } from '../account-bot'
import { roomForBot } from '../account-bots'
import { normalizeName } from '../connection-name-text'

import { accountsOf, otherNames } from './accounts'
import {
  callbackUri,
  availableProvider,
  privateMediaEnabled,
  providerAvailable,
} from './availability'
import { closeConnection, connectionView, discardPending } from './grants'
import { currentEntry } from './membership'
import { freeName } from './names'
import { OFFICIAL_MCP_PROVIDER_IDS, isClassified, officialMcpProvider } from './providers'
import { officialMcpConnections, officialMcpPending, ready } from './store'

import type { FlowDeps, OfficialMcpConnectionView } from './grants'
import type { OfficialMcpProvider, OfficialMcpProviderId } from './providers'
import type { OfficialMcpConnection } from './store'

type Person = { teamId: string; userId: string }
export type Account = Person & { provider: string; connection: string }

export const notFound = () => new AppError(404, 'official_mcp_not_found', 'Connection not found')

export function knownProvider(id: string): OfficialMcpProvider {
  const provider = officialMcpProvider(id)

  if (!provider) throw notFound()

  return provider
}

const accountId = (value: string): ObjectId => {
  if (!/^[a-f0-9]{24}$/u.test(value)) throw notFound()

  return new ObjectId(value)
}

/** The filter of one account of the person, by its id; any other person's or provider's misses. */
export const accountFilter = (input: Account, provider: OfficialMcpProvider) => ({
  _id: accountId(input.connection),
  teamId: input.teamId,
  userId: input.userId,
  provider: provider.id,
})

/**
 * The catalog for one person: every provider, whether it can be used, and their accounts. One with
 * no classified tool, or that waits for the server to name it, is left out unless the person has an
 * account to manage. The oldest account is also sent as `connection` for apps that know one per provider.
 */
export async function listForPerson(input: Person) {
  await ready()
  const membership = await currentEntry(input.teamId, input.userId)
  const connections =
    membership === null
      ? []
      : await officialMcpConnections()
          .find({
            teamId: input.teamId,
            userId: input.userId,
            membership,
            status: { $ne: 'closing' },
          })
          .sort({ createdAt: 1, _id: 1 })
          .toArray()

  return OFFICIAL_MCP_PROVIDER_IDS.flatMap((id) => {
    const provider = officialMcpProvider(id)!
    const accounts = connections.filter((row) => row.provider === id).map(connectionView)

    const offered = providerAvailable(provider)

    if (accounts.length === 0 && (!isClassified(provider) || (provider.namedOnly && !offered)))
      return []

    return [
      {
        id,
        name: provider.name,
        available: offered,
        ...(offered && !provider.loopback && { redirectUri: callbackUri(provider) ?? undefined }),
        broadOnly: provider.broadOnly,
        /** A new account asks which Bots use it. */
        botAccess: true as const,
        botAccessReview: true as const,
        ...(provider.loopback ? { desktopOnly: true } : {}),
        ...(id === 'titanos' && privateMediaEnabled() && offered ? { privateMedia: true } : {}),
        ...(accounts[0] ? { connection: accounts[0] } : {}),
        connections: accounts,
      },
    ]
  })
}

async function close(filter: Record<string, unknown>, deps: FlowDeps) {
  const closed = await closeConnection({ ...filter, status: { $ne: 'closing' } }, deps.fetch)

  if (!closed.found) throw notFound()

  return { revoked: closed.revoked }
}

/**
 * Disconnects the oldest account, the one an app that knows one account per provider shows: at
 * once (the proxy stops on the status), then revokes at the provider. Other accounts stay.
 */
export async function disconnect(
  input: Person & { provider: string },
  deps: FlowDeps = {},
): Promise<{ revoked: boolean }> {
  const provider = knownProvider(input.provider)

  await ready()
  for (const pending of await officialMcpPending()
    .find({ teamId: input.teamId, userId: input.userId, provider: provider.id })
    .toArray())
    await discardPending(pending, deps.fetch)
  const oldest = (await accountsOf({ ...input, provider: provider.id }))[0]

  if (!oldest) throw notFound()

  return close({ _id: oldest._id }, deps)
}

/** Disconnects one account of the person; the others keep working. */
export async function disconnectAccount(
  input: Account,
  deps: FlowDeps = {},
): Promise<{ revoked: boolean }> {
  const provider = knownProvider(input.provider)
  const filter = accountFilter(input, provider)

  await ready()
  for (const pending of await officialMcpPending()
    .find({
      teamId: input.teamId,
      userId: input.userId,
      provider: provider.id,
      'target.connectionId': input.connection,
    })
    .toArray())
    await discardPending(pending, deps.fetch)

  return close(filter, deps)
}

/** Renames one account; a name another account has gets the next free number. Null restores it. */
export async function renameAccount(
  input: Account & { name: string | null },
): Promise<OfficialMcpConnectionView> {
  const provider = knownProvider(input.provider)
  const filter = accountFilter(input, provider)
  const wanted = input.name === null ? provider.name : normalizeName(input.name)

  await ready()
  const accounts = await accountsOf({ ...input, provider: provider.id })

  if (!accounts.some(({ _id }) => _id.equals(filter._id))) throw notFound()
  const updated = await officialMcpConnections().findOneAndUpdate(
    { ...filter, status: { $ne: 'closing' } },
    { $set: { name: freeName(wanted, otherNames(accounts, filter._id)), updatedAt: new Date() } },
    { returnDocument: 'after' },
  )

  if (!updated) throw notFound()

  return connectionView(updated)
}

/** Whether every id is a live Bot of the person in this team. */
export async function ownBots(input: Person, botIds: string[]): Promise<boolean> {
  if (botIds.length === 0) return true
  const bots = await agentConversations()
    .find(
      { sessionId: { $in: botIds }, userId: input.userId, teamId: input.teamId },
      { projection: ACCOUNT_BOT },
    )
    .toArray()

  return botIds.every((id) =>
    bots.some((bot) => bot.sessionId === id && takesAccountsOf(bot, input.userId, input.teamId)),
  )
}

export const badBot = () =>
  new AppError(400, 'official_mcp_bot_invalid', 'Choose your own Bots in this team')

/**
 * Allows or stops one Bot on one account, and only that Bot: concurrent changes to other Bots
 * are kept, and an account signed in again (a new id) is never changed from an older screen.
 */
export async function setAccountBot(
  input: Account & { botId: string; allowed: boolean },
): Promise<OfficialMcpConnectionView> {
  const provider = input.allowed ? availableProvider(input.provider) : knownProvider(input.provider)
  const filter = accountFilter(input, provider)

  await ready()
  if (input.allowed && !(await ownBots(input, [input.botId]))) throw badBot()
  const updated = await officialMcpConnections().findOneAndUpdate(
    input.allowed
      ? { ...filter, status: 'active', ...roomForBot('botIds') }
      : { ...filter, status: { $ne: 'closing' } },
    {
      ...(input.allowed
        ? { $addToSet: { botIds: input.botId } }
        : { $pull: { botIds: input.botId } }),
      $set: { updatedAt: new Date() },
    },
    { returnDocument: 'after' },
  )

  if (!updated) throw notFound()

  return connectionView(updated)
}

/** Whether each Bot the person makes later gets this account; the Bots they have do not change. */
export async function setAccountNewBots(
  input: Account & { allowed: boolean },
): Promise<OfficialMcpConnectionView> {
  const provider = input.allowed ? availableProvider(input.provider) : knownProvider(input.provider)

  await ready()
  const updated = await officialMcpConnections().findOneAndUpdate(
    { ...accountFilter(input, provider), status: input.allowed ? 'active' : { $ne: 'closing' } },
    input.allowed
      ? { $set: { newBots: true, updatedAt: new Date() } }
      : { $set: { updatedAt: new Date() }, $unset: { newBots: '' } },
    { returnDocument: 'after' },
  )

  if (!updated) throw notFound()

  return connectionView(updated)
}

/**
 * The person's own live Bots allowed on the oldest account, replacing its list: the call of apps
 * that know one account per provider.
 */
export async function setBots(
  input: Person & { provider: string; botIds: string[] },
): Promise<OfficialMcpConnectionView> {
  const provider = availableProvider(input.provider)
  const wanted = [...new Set(input.botIds)]

  await ready()
  if (!(await ownBots(input, wanted))) throw badBot()
  const oldest = (await accountsOf({ ...input, provider: provider.id }))[0]
  const updated = oldest
    ? await officialMcpConnections().findOneAndUpdate(
        { _id: oldest._id, status: 'active' },
        { $set: { botIds: wanted, updatedAt: new Date() } },
        { returnDocument: 'after' },
      )
    : null

  if (!updated) throw notFound()

  return connectionView(updated)
}

/** Every connection and sign-in matched: revoked where possible, then removed. */
export async function eraseWhere(
  filter: { teamId?: string; userId?: string; membership?: { $ne: number } },
  deps: FlowDeps = {},
): Promise<void> {
  await ready()
  for (const pending of await officialMcpPending().find(filter).toArray())
    await discardPending(pending, deps.fetch)
  for (const row of await officialMcpConnections().find(filter).toArray())
    await closeConnection({ _id: row._id }, deps.fetch)
}
