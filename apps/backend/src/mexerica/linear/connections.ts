// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The person's Linear accounts: connect with a pasted key, name, read across the three sources
// (personal key, personal OAuth, team workspace) and disconnect. The key is sealed on the way in
// and never sent back to the app or to a Bot.
import { ObjectId } from 'mongodb'

import { agentConversations } from '@/lib/agent/db/shared'
import { canUseBinding } from '@/lib/byos/access'
import { AppError } from '@/lib/errors'
import { logEvent } from '@/lib/observability'
import { listPersonalCredentials } from '@/lib/personal-credentials'
import { teamByosBindings } from '@/models'

import { normalizeName } from '../connection-name-text'
import { freeName } from '../official-mcp/names'

import { linearGrants, linearItemLinks, linearKeys, linearToolUsage, ready } from './store'
import { LINEAR_VERBS } from './types'

import type { LinearFetch } from './api'
import type { LinearGrant, LinearKeyConnection } from './store'
import type { LinearAccountView, LinearVerb } from './types'
import type { NuphosTeamRole } from '@/lib/identity'
import type { LinearWorkspaceBinding, PersonalCredential } from '@/models'

export type LinearDeps = { fetch?: LinearFetch }
export type Owner = {
  teamId: string
  userId: string
  membership: number
  teamRole?: NuphosTeamRole
}

export const MAX_ACCOUNTS = 10
export const DEFAULT_NAME = 'Linear'
export const DEFAULT_BOT = '*'

export type LinearOAuthSummary = {
  id: string
  login: string
  workspaceName: string | null
  teamId: string | null
  connectedAt: string
  status: 'connected' | 'reconnect_required'
}

export type ViewGrants = {
  bots: LinearAccountView['bots']
  newBots: LinearVerb[]
}

export const notFound = () => new AppError(404, 'linear_not_found', 'Linear account not found')

export const reconnect = () =>
  new AppError(409, 'linear_reconnect', 'Connect this Linear account again to keep using it')

export const rateLimited = (retryAfter: number | null) =>
  new AppError(429, 'linear_rate_limited', 'Linear asked to slow down; try later', { retryAfter })

export const failed = () => new AppError(502, 'linear_failed', 'Linear did not answer')

export const newBotsDefault = (): LinearVerb[] => [...LINEAR_VERBS]

export const defaultGrantView = (): ViewGrants => ({ bots: [], newBots: newBotsDefault() })

/** A migrated Bot without its own choice appears closed, including on accounts connected later. */
export function grantViewOf(
  rows: readonly Pick<LinearGrant, 'account' | 'botId' | 'verbs'>[],
  account: string,
  migrated: readonly string[] = [],
): ViewGrants {
  const mine = rows.filter((row) => row.account === account)
  const choices = new Map<string, LinearVerb[]>(migrated.map((id) => [id, []]))

  for (const row of mine) {
    if (row.botId !== DEFAULT_BOT) choices.set(row.botId, [...row.verbs])
  }
  const bots = [...choices]
    .map(([botId, verbs]) => ({ botId, verbs }))
    .sort((a, b) => a.botId.localeCompare(b.botId))
  const fallback = mine.find((row) => row.botId === DEFAULT_BOT)

  return { bots, newBots: fallback ? [...fallback.verbs] : newBotsDefault() }
}

export const keyView = (
  row: LinearKeyConnection,
  grants: ViewGrants = defaultGrantView(),
): LinearAccountView => ({
  id: `key:${row._id.toHexString()}`,
  source: 'key',
  name: row.name,
  linearUser: row.linearName || null,
  organization: { name: row.organizationName, urlKey: row.organizationUrlKey },
  tokenTail: row.tokenTail,
  status: row.status,
  canManage: true,
  bots: grants.bots,
  newBots: grants.newBots,
  createdAt: row.createdAt.toISOString(),
})

export const oauthSummaryOf = (credential: PersonalCredential): LinearOAuthSummary => ({
  id: credential._id.toHexString(),
  login: credential.login,
  workspaceName: credential.workspaceName ?? null,
  teamId: credential.teamId ?? null,
  connectedAt: credential.createdAt.toISOString(),
  status: credential.reconnectRequiredAt ? 'reconnect_required' : 'connected',
})

export const oauthView = (
  credential: LinearOAuthSummary,
  grants: ViewGrants = defaultGrantView(),
): LinearAccountView => ({
  id: `oauth:${credential.id}`,
  source: 'oauth',
  name: credential.workspaceName ?? DEFAULT_NAME,
  linearUser: credential.login || null,
  organization: credential.workspaceName ? { name: credential.workspaceName, urlKey: null } : null,
  tokenTail: null,
  status: credential.status === 'reconnect_required' ? 'reconnect' : 'active',
  canManage: true,
  bots: grants.bots,
  newBots: grants.newBots,
  createdAt: credential.connectedAt,
})

export const workspaceView = (
  binding: LinearWorkspaceBinding,
  owner: Owner,
  grants: ViewGrants = defaultGrantView(),
): LinearAccountView => ({
  id: `workspace:${binding.id.toHexString()}`,
  source: 'workspace',
  name: binding.label,
  linearUser: binding.accountName ?? null,
  organization: { name: binding.workspaceName, urlKey: binding.organizationUrlKey ?? null },
  tokenTail: null,
  status: 'active',
  canManage: owner.teamRole === 'ADMINISTRATOR',
  bots: grants.bots,
  newBots: grants.newBots,
  createdAt: binding.createdAt.toISOString(),
})

const decode = (raw: string) => {
  try {
    return decodeURIComponent(raw)
  } catch {
    return raw
  }
}

/** A key account id: the contract's `key:<hex24>`, or the bare hex24 on the keys routes. */
export function keyId(raw: string): ObjectId {
  const value = decode(raw)
  const id = value.startsWith('key:') ? value.slice('key:'.length) : value

  if (!/^[a-f0-9]{24}$/iu.test(id)) throw notFound()

  return new ObjectId(id)
}

export async function accountsOf(owner: Owner): Promise<LinearKeyConnection[]> {
  await ready()

  return linearKeys()
    .find({ teamId: owner.teamId, userId: owner.userId, membership: owner.membership })
    .sort({ createdAt: 1, _id: 1 })
    .toArray()
}

/** The same effective grants for the account screen, task destinations and tool calls. */
export async function grantsOfUser(
  { teamId, userId }: Pick<Owner, 'teamId' | 'userId'>,
  { account, botIds }: { account?: string; botIds?: string[] } = {},
) {
  await ready()
  const [rows, migrated] = await Promise.all([
    linearGrants()
      .find({ teamId, userId, ...(account ? { account } : {}) })
      .toArray(),
    agentConversations().distinct('sessionId', {
      teamId,
      userId,
      migratedBot: true,
      ...(botIds ? { sessionId: { $in: botIds } } : {}),
    }),
  ])

  return (id: string) => grantViewOf(rows, id, migrated)
}

export async function grantsForAccount(owner: Pick<Owner, 'teamId' | 'userId'>, account: string) {
  const grants = await grantsOfUser(owner, { account })

  return grants(account)
}

async function teamWorkspaces(owner: Owner): Promise<LinearWorkspaceBinding[]> {
  if (!ObjectId.isValid(owner.teamId)) return []
  const doc = await teamByosBindings().findOne(
    { _id: new ObjectId(owner.teamId) },
    { projection: { linearWorkspaces: 1 } },
  )

  return (doc?.linearWorkspaces ?? [])
    .filter((binding) => canUseBinding(binding.access, owner.userId, owner.teamRole))
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
}

/** Every Linear account available to the person in this team, from all three sources. */
export async function listAccounts(owner: Owner): Promise<LinearAccountView[]> {
  const rows = await accountsOf(owner)
  const grants = await grantsOfUser(owner)
  const keys = rows.map((row) => keyView(row, grants(`key:${row._id.toHexString()}`)))
  const oauth = (await listPersonalCredentials(owner.userId))
    .filter(
      (credential) =>
        credential.provider === 'linear' &&
        (!credential.teamId || credential.teamId === owner.teamId),
    )
    .sort((a, b) => a.connectedAt.localeCompare(b.connectedAt) || a.id.localeCompare(b.id))
    .map((credential) => oauthView(credential, grants(`oauth:${credential.id}`)))
  const workspaces = (await teamWorkspaces(owner)).map((binding) =>
    workspaceView(binding, owner, grants(`workspace:${binding.id.toHexString()}`)),
  )

  return [...keys, ...oauth, ...workspaces]
}

const accountFilter = (owner: Owner, id: string) => ({
  _id: keyId(id),
  teamId: owner.teamId,
  userId: owner.userId,
  membership: owner.membership,
})

/** Renames one key account; a name another account has gets the next free number. */
export async function renameAccount(
  owner: Owner,
  id: string,
  name: string | null,
): Promise<LinearAccountView> {
  const filter = accountFilter(owner, id)
  const accounts = await accountsOf(owner)

  if (!accounts.some(({ _id }) => _id.equals(filter._id))) throw notFound()
  const wanted = (name ? normalizeName(name) : '') || DEFAULT_NAME
  const others = accounts.filter(({ _id }) => !_id.equals(filter._id)).map((each) => each.name)
  const updated = await linearKeys().findOneAndUpdate(
    filter,
    { $set: { name: freeName(wanted, others), updatedAt: new Date() } },
    { returnDocument: 'after' },
  )

  if (!updated) throw notFound()
  const account = `key:${updated._id.toHexString()}`

  return keyView(updated, await grantsForAccount(owner, account))
}

/** Removes one key account, its sealed key and its Bot permissions at once. The key stays in Linear. */
export async function disconnectAccount(owner: Owner, id: string): Promise<void> {
  await ready()
  const removed = await linearKeys().findOneAndDelete(accountFilter(owner, id))

  if (!removed) throw notFound()
  await linearGrants().deleteMany({
    teamId: owner.teamId,
    userId: owner.userId,
    account: `key:${removed._id.toHexString()}`,
  })
  logEvent('info', 'mexerica.linear.disconnected', {})
}

/** Every key account, grant and sealed key matched: erasure and departures. */
export async function eraseWhere(filter: {
  teamId?: string
  userId?: string
  membership?: { $ne: number }
}): Promise<void> {
  if (!filter.teamId && !filter.userId) throw new AppError(500, 'internal', 'Unscoped erase')
  await ready()
  await Promise.all([
    linearKeys().deleteMany(filter),
    linearGrants().deleteMany(filter),
    linearItemLinks().deleteMany(filter),
    linearToolUsage().deleteMany(filter),
  ])
}
