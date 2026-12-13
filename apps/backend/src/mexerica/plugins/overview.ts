// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { AppError } from '@/lib/errors'

import { Rejected } from './adapter'
import { missing, sharedBot, tooMany } from './contract'
import { remember, resumePoint } from './overview-cursors'
import { markBots } from './private-bots'
import { allowed } from './service'

import type { ProjectOverview, ThreadDetail } from './adapter'
import type { Audience, Connection, Scope } from './contract'
import type { Services } from './service'

const MINUTE = 60_000
const LIMITS = {
  list: { count: 6, window: MINUTE },
  thread: { count: 20, window: 10 * MINUTE },
}
const TURN_LIMITS = { list: 3, thread: 6 }
const TURN_MAX = 2000

// Per replica: a cost guard, never the authorization.
const windows = new Map<string, number[]>()
const turns = new Map<string, { list: number; thread: number }>()

function take(scope: Scope, connection: string, kind: keyof typeof LIMITS, turnKey?: string) {
  const now = Date.now()
  const key = JSON.stringify([scope.userId, connection, kind])
  const recent = (windows.get(key) ?? []).filter((at) => now - at < LIMITS[kind].window)

  if (recent.length >= LIMITS[kind].count) {
    console.warn('[plugins] overview rate limit', connection)
    throw tooMany()
  }
  if (turnKey) {
    const used = turns.get(turnKey) ?? { list: 0, thread: 0 }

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

  if (!connection || !adapter?.overview || !adapter.thread) throw missing()
  if (bot) {
    if (!connection.overview?.includes(bot.botId)) throw missing()
    const audience = await deps.audience(bot, bot.botId)

    if (audience !== 'owner') throw sharedBot(audience === 'external')
  }

  return { connection, adapter }
}

async function call<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work()
  } catch (error) {
    if (error instanceof AppError) throw error
    if (error instanceof Rejected && error.status === 429) throw tooMany()
    throw missing()
  }
}

export async function projectOverview(
  deps: Services,
  scope: Scope,
  id: string,
  bot?: Audience & { turnKey: string },
): Promise<{ destination: string; overview: ProjectOverview }> {
  const { connection, adapter } = await readable(deps, scope, id, bot)

  take(scope, id, 'list', bot?.turnKey)
  if (bot) await markBots(scope, [bot.botId])
  const { token } = await deps.store.credentials(scope, id)
  const overview = await call(() => adapter.overview!(connection.target, token))

  if (bot) await deps.store.markRead(scope, bot.turnKey)

  return { destination: connection.id, overview }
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
  const result = await call(() => adapter.thread!(connection.target, token, thread, from))

  remember(scope, id, thread, result.from)
  if (bot) await deps.store.markRead(scope, bot.turnKey)

  return { destination: connection.id, thread: result.detail }
}

/** Connections a Bot may read as a whole project, with a provider that supports it. */
export function overviewTargets(deps: Services, connections: Connection[], botId: string) {
  return connections.filter(
    (c) => c.overview?.includes(botId) && deps.adapters[c.target.provider].overview,
  )
}
