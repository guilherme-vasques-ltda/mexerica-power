// What the Agent's screen may offer its owner: the way to Pi, the way back, or neither.
import { config } from '@/config'
import { isLiveBotOf } from '@/lib/agent/db/read-state'
import { agentConversations } from '@/lib/agent/db/shared'
import { localRuntimeId, parseLocalRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { listRuntimeInstances } from '@/lib/claude-code-preview/runtime-catalog'
import { AppError } from '@/lib/errors'

import { engineDefaultModel, requireEmbedded, requireLiveTarget } from './choice'
import { engineTopics, picked, piTopics } from './pi-move'
import { piMoveOn } from './removal'
import { ENGINE } from './report'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { RuntimeInstance } from '@/lib/claude-code-preview/runtime-instances'

export type PiMoveOffer =
  | {
      to: 'pi'
      fromRuntimeId: string
      runtimeId: string
      /** The Agent's AI is connected with a key of the person's own. */
      ownKey: boolean
      /** That key also pays for the search a person confirms in the chat, which Pi does not have. */
      publicSearch?: true
      /** Pi can take it now; false for a key that has to be copied there first. */
      ready: boolean
      /** What the Agent and its private topics use, which Pi has to offer. */
      models: string[]
    }
  | {
      to: 'engine'
      fromRuntimeId: string
      runtimeId: string
      ready: boolean
      /** The Agent is already there; some of its topics are still on Pi. */
      unfinished?: true
    }

const store = {
  read: async (request: { sessionId: string; teamId: string; userId: string }) =>
    agentConversations().findOne(request),
  catalog: listRuntimeInstances,
  engineTopics,
  piTopics,
}

const passes = (check: () => unknown) => {
  try {
    check()

    return true
  } catch {
    return false
  }
}

/**
 * Whether topics stayed on Pi while the Agent is on the engine, and the way back is what ends it: they
 * were there before the Agent returned, or nothing takes it to them anymore. Otherwise it is the way
 * to Pi that was cut, and going there again ends it.
 */
async function leftOnPi(bot: AgentConversation, piId: string, deps: typeof store) {
  const { fromRuntimeId, movedAt } = bot.runtimeMigration ?? {}
  const topics = await deps.piTopics(bot, piId, bot.runtimeId ?? '')

  return topics.some(
    ({ runtimeMigration: went }) =>
      !piMoveOn(bot.teamId) ||
      (fromRuntimeId === piId && movedAt && went && went.movedAt < movedAt),
  )
}

async function fromEngine(
  bot: AgentConversation,
  source: RuntimeInstance,
  catalog: RuntimeInstance[],
  deps: typeof store,
): Promise<PiMoveOffer | null> {
  const here = parseLocalRuntimeId(source.id)

  if (!here) return null
  const { userId, deviceId } = here
  const runtimeId = localRuntimeId({ userId, deviceId, provider: 'pi' })

  if (await leftOnPi(bot, runtimeId, deps))
    return {
      to: 'engine',
      fromRuntimeId: runtimeId,
      runtimeId: source.id,
      ready: passes(() => requireEmbedded(source, bot.userId)),
      unfinished: true,
    }
  if (!piMoveOn(bot.teamId) || bot.workspace) return null
  if (!passes(() => requireEmbedded(source, bot.userId))) return null
  const engine = requireEmbedded(source, bot.userId)
  const target = catalog.find(({ id }) => id === runtimeId)
  const ownKey = engine.kind === 'card'
  const rows = [bot, ...(await deps.engineTopics(bot))]
  const models = rows.map((row) => picked(row).model ?? engineDefaultModel(engine))

  return {
    to: 'pi',
    fromRuntimeId: source.id,
    runtimeId,
    ownKey,
    ...(config.mexericaDirectSearch.enabled &&
      engine.publicSearchRevision && { publicSearch: true as const }),
    ready:
      Boolean(target && (ownKey ? engine.piConnection : target.local?.mexericaAi)) &&
      passes(() => requireLiveTarget(target!, bot.userId)),
    models: [...new Set(models.filter((id) => id !== undefined))],
  }
}

export async function piMoveOffer(
  request: { sessionId: string; teamId: string; userId: string },
  given: Omit<typeof store, 'piTopics'> & Partial<Pick<typeof store, 'piTopics'>> = store,
): Promise<PiMoveOffer | null> {
  const deps = { ...store, ...given }
  const { teamId, userId } = request
  const bot = await deps.read(request)

  if (!isLiveBotOf(bot, userId, teamId)) throw new AppError(404, 'not_found', 'Bot not found.')
  const back = bot.agentRuntime === 'pi' ? bot.mexericaPiMove?.runtimeId : undefined

  if (bot.agentRuntime !== ENGINE && !back) return null
  const catalog = await deps.catalog(teamId, userId, true)
  const source = catalog.find(({ id }) => id === (back ?? bot.runtimeId))

  // A connection removed from the computer leaves nowhere to go back to.
  if (!source || source.local?.engine?.profileMissing) return null

  return back
    ? {
        to: 'engine',
        fromRuntimeId: bot.runtimeId ?? '',
        runtimeId: back,
        ready: passes(() => requireEmbedded(source, userId)),
      }
    : fromEngine(bot, source, catalog, deps)
}
