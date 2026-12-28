import { AppError } from '@/lib/errors'

import { confirmNewAccountBots } from '../connection-bot-access'

import { closeConnection, connectionView } from './grants'
import { notMember, stillMember } from './membership'
import { freeName } from './names'
import { MAX_ACCOUNTS, officialMcpConnections } from './store'

import type { BotAccessChoice } from '../connection-bot-access'
import type { FlowDeps } from './grants'
import type { OfficialMcpProvider, OfficialMcpProviderId } from './providers'
import type { OfficialMcpConnection, OfficialMcpPending } from './store'
import type { ObjectId } from 'mongodb'

/** The person's accounts of one provider that are not being disconnected, oldest first. */
export const accountsOf = (input: {
  teamId: string
  userId: string
  provider: OfficialMcpProviderId
}) =>
  officialMcpConnections()
    .find({
      teamId: input.teamId,
      userId: input.userId,
      provider: input.provider,
      status: { $ne: 'closing' },
    })
    .sort({ createdAt: 1, _id: 1 })
    .toArray()

/** The names the person's other accounts of the provider hold. */
export const otherNames = (accounts: OfficialMcpConnection[], except?: ObjectId) =>
  accounts.filter(({ _id }) => !except?.equals(_id)).map((row) => connectionView(row).name)

export const tooMany = () =>
  new AppError(
    409,
    'official_mcp_too_many',
    `Connect at most ${String(MAX_ACCOUNTS)} accounts of one service`,
  )

/**
 * The account a finished sign-in takes the place of: the one named, none when adding, and for an
 * app that knows one account per provider, the oldest that needs signing in again.
 */
export function replacedBy(
  target: OfficialMcpPending['target'],
  accounts: OfficialMcpConnection[],
): OfficialMcpConnection | null {
  if (target?.kind === 'add') return null
  if (target?.kind === 'replace') {
    return accounts.find(({ _id }) => _id.toHexString() === target.connectionId) ?? null
  }

  return accounts.find(({ status }) => status === 'reconnect') ?? null
}

type Owner = { teamId: string; userId: string; provider: OfficialMcpProvider }

/**
 * Before a sign-in: the account to sign in again is the person's, or there is room for one more.
 * Returns who will use a new account, checked against their Bots as they are now.
 */
export async function checkStart(
  input: Owner & { botAccess?: BotAccessChoice },
  target: OfficialMcpPending['target'],
) {
  const accounts = await accountsOf({ ...input, provider: input.provider.id })

  if (target?.kind === 'replace') {
    if (!accounts.some(({ _id }) => _id.toHexString() === target.connectionId)) {
      throw new AppError(404, 'official_mcp_not_found', 'Connection not found')
    }
  } else if (!replacedBy(target, accounts) && accounts.length >= MAX_ACCOUNTS) throw tooMany()
  const again = replacedBy(target, accounts)?._id.toHexString()

  return confirmNewAccountBots({ ...input, ...(again ? { reconnect: again } : {}) })
}

/**
 * Where a finished sign-in goes: the account it takes the place of, if any, and its name (the
 * replaced account's, or the provider's, numbered when taken). Null when there is no room.
 */
export async function placeSignIn(
  input: Owner,
  target: OfficialMcpPending['target'],
  account?: string,
) {
  const accounts = await accountsOf({ ...input, provider: input.provider.id })
  const same =
    input.provider.id === 'googlesheets' && account
      ? accounts.find((row) => row.account === account)
      : undefined
  const replaced = same ?? replacedBy(target, accounts)

  if (!replaced && accounts.length >= MAX_ACCOUNTS) return null

  return {
    replaced,
    name: replaced
      ? connectionView(replaced).name
      : freeName(input.provider.name, otherNames(accounts)),
  }
}

/** A departure that ran while this was written did not see it: close it here. */
export async function settled(connection: OfficialMcpConnection, deps: FlowDeps) {
  if (await stillMember(connection)) return connectionView(connection)
  await closeConnection({ _id: connection._id }, deps.fetch)
  throw notMember()
}
