// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { AppError } from '@/lib/errors'

import { isCredentialRejected, isInsufficientScope, Rejected, viewsProjects } from './adapter'
import { invalid, missing, sharedBot, tooMany } from './contract'
import { forgetConnection, remember, resumePoint } from './overview-cursors'
import { markBots } from './private-bots'
import { cachedRead } from './read-cache'
import { allowed, checkGrants } from './service'
import { pluginPermissionError, pluginReauthorizationError } from './verification'

import type { ProjectOverview, ThreadDetail } from './adapter'
import type { Audience, Connection, Scope } from './contract'
import type { Services } from './service'

const MINUTE = 60_000
const LIMITS = {
  list: { count: 6, window: MINUTE },
  thread: { count: 20, window: 10 * MINUTE },
  file: { count: 30, window: MINUTE },
  captains: { count: 6, window: MINUTE },
  // The side chat counts requests to the service, not calls (MEP-625).
  chat: { count: 60, window: MINUTE },
  send: { count: 20, window: MINUTE },
  stop: { count: 12, window: MINUTE },
}
// Filing is the person's own move in the app, never a Bot turn.
const TURN_LIMITS = { list: 3, thread: 6, file: 0, captains: 0, chat: 0, send: 0, stop: 0 }
const TURN_MAX = 2000

// Per replica: a cost guard, never the authorization.
const windows = new Map<string, number[]>()
const turns = new Map<string, Record<keyof typeof LIMITS, number>>()

export function take(
  scope: Scope,
  connection: string,
  kind: keyof typeof LIMITS,
  turnKey?: string,
) {
  const now = Date.now()
  const key = JSON.stringify([scope.userId, connection, kind])
  const recent = (windows.get(key) ?? []).filter((at) => now - at < LIMITS[kind].window)

  if (recent.length >= LIMITS[kind].count) {
    console.warn('[plugins] overview rate limit', connection)
    throw tooMany()
  }
  if (turnKey) {
    const used = turns.get(turnKey) ?? {
      list: 0,
      thread: 0,
      file: 0,
      captains: 0,
      chat: 0,
      send: 0,
      stop: 0,
    }

    if (used[kind] >= TURN_LIMITS[kind]) throw tooMany()
    used[kind]++
    if (!turns.has(turnKey) && turns.size >= TURN_MAX) turns.delete(turns.keys().next().value!)
    turns.set(turnKey, used)
  }
  recent.push(now)
  windows.set(key, recent)
}

/** What a reader may see: the owner from the app, or a Bot the owner allowed, in its private chat. */
async function readable(deps: Services, scope: Scope, id: string, bot?: Audience) {
  const connection = (await allowed(deps, scope)).find((c) => c.id === id)
  const adapter = connection && deps.adapters[connection.target.provider]

  if (!connection || !adapter || !viewsProjects(adapter)) throw missing()
  if (bot) {
    if (!connection.overview?.includes(bot.botId)) throw missing()
    const audience = await deps.audience(bot, bot.botId)

    if (audience !== 'owner') throw sharedBot(audience === 'external')
  }

  return { connection, adapter }
}

export async function call<T>(work: () => Promise<T>, scope?: Pick<Scope, 'teamId'>): Promise<T> {
  try {
    return await work()
  } catch (error) {
    if (error instanceof AppError) throw error
    if (error instanceof Rejected && error.status === 429) throw tooMany()
    if (isCredentialRejected(error)) throw pluginReauthorizationError(scope)
    if (isInsufficientScope(error)) throw pluginPermissionError()
    throw missing()
  }
}

export async function projectOverview(
  deps: Services,
  scope: Scope,
  id: string,
  bot?: Audience & { turnKey: string },
): Promise<{ destination: string; overview: ProjectOverview; readAt?: string; stale?: true }> {
  const { connection, adapter } = await readable(deps, scope, id, bot)
  const read = async () => {
    take(scope, id, 'list', bot?.turnKey)
    if (bot) await markBots(scope, [bot.botId])
    const { token } = await deps.store.credentials(scope, id)

    // Marked before the read: a turn that got data never runs unguarded.
    if (bot) await deps.store.markRead(scope, bot.turnKey, [bot.botId, bot.sessionId])

    return { overview: await call(() => adapter.overview!(connection.target, token), scope) }
  }

  // The person's own page keeps its last read; a Bot always reads afresh, under its turn's guard.
  if (bot) return { destination: connection.id, ...(await read()) }

  return { destination: connection.id, ...(await cachedRead(scope, id, 'overview', read)) }
}

export async function projectThread(
  deps: Services,
  scope: Scope,
  id: string,
  thread: string,
  bot?: Audience & { turnKey: string },
): Promise<{ destination: string; thread: ThreadDetail }> {
  const { connection, adapter } = await readable(deps, scope, id, bot)

  take(scope, id, 'thread', bot?.turnKey)
  if (bot) await markBots(scope, [bot.botId])
  const from = resumePoint(scope, id, thread)
  const { token } = await deps.store.credentials(scope, id)

  if (bot) await deps.store.markRead(scope, bot.turnKey, [bot.botId, bot.sessionId])
  const result = await call(() => adapter.thread!(connection.target, token, thread, from), scope)

  remember(scope, id, thread, result.from)

  return { destination: connection.id, thread: result.detail }
}

/** Connections a Bot may read as a whole project, with a provider that supports it. */
export function overviewTargets(deps: Services, connections: Connection[], botId: string) {
  return connections.filter(
    (c) => c.overview?.includes(botId) && viewsProjects(deps.adapters[c.target.provider]),
  )
}

/** The owner lets Bots read the whole project; separate from sending, never on by default. */
export async function grantOverview(deps: Services, scope: Scope, id: string, bots: string[]) {
  const connection = (await allowed(deps, scope)).find((item) => item.id === id)

  if (!connection) throw missing()
  if (bots.length && !viewsProjects(deps.adapters[connection.target.provider])) throw invalid()
  await checkGrants(deps, scope, Object.fromEntries(bots.map((bot) => [bot, 'status' as const])))
  forgetConnection(scope, connection.id)
  await deps.store.overview(scope, connection.id, bots)
  await markBots(scope, bots)
}

/** Whether a work item is of the project the person's connection points to, before it is filed. */
export async function ownsProjectThread(deps: Services, scope: Scope, id: string, thread: string) {
  const { connection, adapter } = await readable(deps, scope, id)
  const owns = adapter.owns?.bind(adapter)

  if (!owns) return false
  take(scope, id, 'file')
  const { token } = await deps.store.credentials(scope, id)

  return call(() => owns(connection.target, token, thread), scope)
}
