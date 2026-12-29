// The person's Todoist authorizations in one team: what the app sees of them, what each Bot may do
// and where, and ending them. Tokens never leave this server.
import { AppError } from '@/lib/errors'
import { logEvent } from '@/lib/observability'

import { roomForBot } from '../account-bots'
import { ownAccountBot } from '../account-bot'
import { CONNECTION_EFFECTS } from '../connection-policy'
import { sha256 } from '../google-calendar/store'

import { isTodoistId, listProjects, openToOthers } from './api'
import { DELETE_SCOPE, refreshTokens, revokeToken, WRITE_SCOPE } from './oauth'
import { ready, todoistConnections, todoistPending, todoistSyncs } from './store'
import { ended, grantOf, notConnected, withToken } from './tokens'

import type { TodoistBotGrant, TodoistConnection, TodoistGrant, TodoistPurpose } from './store'
import type { TodoistDeps } from './tokens'
import type { ConnectionEffect } from '../connection-policy'

export type Owner = { teamId: string; userId: string; membership: number }

export const MAX_PROJECTS = 300

export type TodoistAccountView = {
  email: string
  name: string
  status: 'active' | 'reconnect'
  /** The person chose read-only access on Todoist's screen: nothing can be written. */
  readOnly: boolean
  bots: TodoistBotGrant[]
  newBots: boolean
  allProjects: boolean
  projectIds: string[]
  createdAt: string
  accountKey: string
  accessRevision: string
  canDelete: boolean
}

export const canWrite = (row: Pick<TodoistConnection, 'scopes'>) => row.scopes.includes(WRITE_SCOPE)
export const canDelete = (row: Pick<TodoistConnection, 'scopes'>) =>
  row.scopes.includes(DELETE_SCOPE)

// Pin the provider identity without exposing it. Reauthorizing the same account keeps its key.
const accountKey = (row: TodoistConnection) => sha256(JSON.stringify([row._id, row.subject]))

export const accessRevision = (row: TodoistConnection) =>
  sha256(
    JSON.stringify([
      accountKey(row),
      row.email,
      row.status,
      row.scopes,
      row.bots,
      row.newBots === true,
      row.allProjects,
      row.projectIds,
    ]),
  )

export const accountView = (row: TodoistConnection): TodoistAccountView => ({
  email: row.email,
  name: row.name,
  status: row.status,
  readOnly: !canWrite(row),
  bots: row.bots,
  newBots: row.newBots === true,
  allProjects: row.allProjects,
  projectIds: row.projectIds,
  createdAt: row.createdAt.toISOString(),
  accountKey: accountKey(row),
  accessRevision: accessRevision(row),
  canDelete: canDelete(row),
})

export async function connectionOf(
  owner: Owner,
  purpose: TodoistPurpose,
): Promise<TodoistConnection | null> {
  await ready()

  return todoistConnections().findOne({ ...owner, purpose })
}

export async function connected(owner: Owner, purpose: TodoistPurpose): Promise<TodoistConnection> {
  const row = await connectionOf(owner, purpose)

  if (!row) throw notConnected()

  return row
}

export type TodoistProjectView = {
  id: string
  name: string
  parentId?: string
  shared: boolean
  inbox: boolean
}

/** The person's open projects, for them to choose from in the app. */
export async function projectsOf(
  owner: Owner,
  purpose: TodoistPurpose,
  deps: TodoistDeps,
): Promise<TodoistProjectView[]> {
  const row = await connected(owner, purpose)
  const projects = await withToken(row, deps, (token) => listProjects({ token, fetch: deps.fetch }))

  return projects
    .filter((project) => purpose !== 'bots' || !project.is_frozen)
    .map((project) => ({
      ...(project.parent_id && { parentId: project.parent_id }),
      id: project.id,
      name: project.name,
      shared: openToOthers(project),
      inbox: project.inbox_project === true,
    }))
}

/** The projects any Bot of the person may reach; a new connection starts with none. */
export async function setProjects(
  owner: Owner,
  choice: { allProjects: boolean; projectIds: string[] },
): Promise<TodoistAccountView> {
  const projectIds = [...new Set(choice.projectIds)]

  if (projectIds.length > MAX_PROJECTS || !projectIds.every(isTodoistId)) {
    throw new AppError(400, 'invalid_request', 'Choose projects from the list')
  }
  await ready()
  const updated = await todoistConnections().findOneAndUpdate(
    { ...owner, purpose: 'bots' },
    { $set: { allProjects: choice.allProjects, projectIds, updatedAt: new Date() } },
    { returnDocument: 'after' },
  )

  if (!updated) throw notConnected()

  return accountView(updated)
}

/**
 * Sets what one Bot may do, and only that Bot: one atomic write replaces its entry, so changes to
 * other Bots made at the same time are kept. No effect removes the Bot.
 */
export async function setBot(
  owner: Owner,
  botId: string,
  effects: ConnectionEffect[],
): Promise<TodoistAccountView> {
  const chosen = CONNECTION_EFFECTS.filter((effect) => effects.includes(effect))
  const filter = { ...owner, purpose: 'bots' as const }

  await ready()
  if (chosen.length > 0 && !(await ownAccountBot(owner, botId))) {
    throw new AppError(400, 'todoist_bot_invalid', 'Choose your own Bots in this team')
  }
  const others = { $filter: { input: '$bots', cond: { $ne: ['$$this.botId', botId] } } }
  const updated = await todoistConnections().findOneAndUpdate(
    chosen.length > 0
      ? {
          ...filter,
          $or: [roomForBot('bots'), { 'bots.botId': botId }],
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

  if (!updated) throw notConnected()

  return accountView(updated)
}

/** Whether each Bot the person makes later gets this account; the Bots they have do not change. */
export async function setNewBots(owner: Owner, allowed: boolean): Promise<TodoistAccountView> {
  await ready()
  const updatedAt = new Date()
  const updated = await todoistConnections().findOneAndUpdate(
    { ...owner, purpose: 'bots', ...(allowed ? { status: 'active' as const } : {}) },
    allowed
      ? { $set: { newBots: true, updatedAt } }
      : { $set: { updatedAt }, $unset: { newBots: '' } },
    { returnDocument: 'after' },
  )

  if (!updated) throw notConnected()

  return accountView(updated)
}

/**
 * Asks Todoist to end the authorization: the access token, then the refresh token, which outlives
 * it. Only a refused renewal proves the second one ended; should it still renew, what came is
 * revoked too and the answer is false, so the person is told to remove Mexerica in Todoist.
 */
export async function revokeGrant(grant: TodoistGrant, deps: TodoistDeps): Promise<boolean> {
  const { client, accessToken, refreshToken, expiresAt } = grant
  const now = deps.now?.() ?? Date.now()
  const revoke = (token: string, kind: 'access_token' | 'refresh_token') =>
    revokeToken(client, token, kind, deps.fetch)
  const lapsed = expiresAt !== null && expiresAt <= now
  const stopped = (await revoke(accessToken, 'access_token')) || lapsed

  if (!refreshToken) return stopped
  await revoke(refreshToken, 'refresh_token')
  try {
    const renewed = await refreshTokens(client, refreshToken, deps.fetch, now)

    await revoke(renewed.accessToken, 'access_token')
    if (renewed.refreshToken) await revoke(renewed.refreshToken, 'refresh_token')

    return false
  } catch (error) {
    return stopped && ended(error)
  }
}

async function revokeRow(row: TodoistConnection, deps: TodoistDeps): Promise<boolean> {
  if (row.status !== 'active' || !row.grant) return true
  try {
    return await revokeGrant(grantOf(row), deps)
  } catch {
    return false
  }
}

/**
 * Ends one authorization: removed here first, so nothing uses it from then on, then revoked at
 * Todoist. Ending the sync's also ends the sync itself. No task is touched on either side.
 */
export async function disconnect(
  owner: Owner,
  purpose: TodoistPurpose,
  deps: TodoistDeps = {},
): Promise<{ revoked: boolean }> {
  await ready()
  if (purpose === 'sync') await todoistSyncs().deleteMany(owner)
  const removed = await todoistConnections().findOneAndDelete({ ...owner, purpose })

  if (!removed) throw notConnected()
  logEvent('info', 'mexerica.todoist.disconnected', { purpose })

  return { revoked: await revokeRow(removed, deps) }
}

/** Everything matched, removed and revoked: erasure, departures and old entries in a team. */
export async function eraseWhere(
  filter: { teamId?: string; userId?: string; membership?: { $ne: number } },
  deps: TodoistDeps = {},
): Promise<void> {
  if (!filter.teamId && !filter.userId) throw new AppError(500, 'internal', 'Unscoped erase')
  await ready()
  await todoistPending().deleteMany(filter)
  await todoistSyncs().deleteMany(filter)
  for (;;) {
    const removed = await todoistConnections().findOneAndDelete(filter)

    if (!removed) return
    await revokeRow(removed, deps)
  }
}
