// Once its team no longer has Pi, an Agent goes back to Mexerica Engine by itself, on the very AI it is
// on. One in a turn is left to finish first. One on a model only Pi has takes no new message there:
// its owner chooses another (pi-switch.ts).
import { agentConversations } from '@/lib/agent/db/shared'
import { localRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { listRuntimeInstances } from '@/lib/claude-code-preview/runtime-catalog'
import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'
import { outsideRequestReads } from '@/mexerica/request-reads/reads'

import { allPiTopics, keepsModel } from './pi-move'
import { carriedPi, piOn } from './pi-switch'
import { ENGINE } from './report'
import { switchEngine } from './switch'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { LocalRuntimeStatus } from '@/lib/agent/devices/local-runtime/protocol'

const RETRY_MS = 10_000
const store = { catalog: listRuntimeInstances, move: switchEngine, retryMs: RETRY_MS }
const returning = new Set<string>()

type Pi = { userId: string; deviceId: string; runtimeId: string; carried: boolean }

/** The Agents on this computer's Pi, or with a topic still there, whose team no longer has it. */
async function stranded({ userId, runtimeId, carried }: Pi) {
  const rows = await agentConversations()
    .find(
      {
        userId,
        runtimeId,
        agentRuntime: 'pi',
        archivedAt: { $exists: false },
        $or: [
          { mexericaPiMove: { $exists: true } },
          // On a Pi the person installed, one that started there is theirs to keep.
          ...(carried
            ? [{ avatar: { $type: 'string' as const } }, { botTopicOf: { $exists: true } }]
            : []),
        ],
      },
      { projection: { sessionId: 1, teamId: 1, botTopicOf: 1 } },
    )
    .toArray()
  const ids = rows.flatMap(({ teamId, sessionId, botTopicOf }) =>
    teamId && !piOn(teamId) ? [botTopicOf ?? sessionId] : [],
  )

  return agentConversations()
    .find({ sessionId: { $in: [...new Set(ids)] }, userId, archivedAt: { $exists: false } })
    .toArray()
}

/** The one connection of the engine with the same AI and account, or none where it is not certain. */
async function destination(bot: AgentConversation, pi: Pi, deps: typeof store) {
  const engines = (await deps.catalog(bot.teamId ?? '', pi.userId, true)).filter(
    ({ provider, local }) => provider === ENGINE && local?.deviceId === pi.deviceId,
  )

  if (bot.runtimeId === pi.runtimeId) {
    const same = engines.filter((engine) => keepsModel(bot, engine))

    return (
      same.find(({ id }) => id === bot.mexericaPiMove?.runtimeId) ??
      (same.length === 1 ? same[0] : undefined)
    )
  }
  const engine = engines.find(({ id }) => id === bot.runtimeId)
  const left = engine ? await allPiTopics(bot, pi.runtimeId) : []

  return left.some((topic) => engine && keepsModel(topic, engine)) ? engine : undefined
}

/** Whether some Agent is only waiting for its turn to end. */
async function bringBack(pi: Pi, deps: typeof store) {
  let waiting = false

  for (const bot of await stranded(pi))
    try {
      const engine = await destination(bot, pi, deps)

      if (!engine) continue
      await deps.move({
        userId: pi.userId,
        teamId: bot.teamId ?? '',
        sessionId: bot.sessionId,
        fromRuntimeId: pi.runtimeId,
        runtimeId: engine.id,
        keep: true,
      })
    } catch (error) {
      if (error instanceof AppError && error.code === 'conversation_busy') waiting = true
      else logError('mexerica.pi_return.failed', error, { session_id: bot.sessionId }, 'warn')
    }

  return waiting
}

/** Runs with each report of a computer that has both engines, so whatever failed is tried again. */
export async function returnFromPi(
  userId: string,
  deviceId: string,
  status: Pick<LocalRuntimeStatus, 'agents' | 'instances' | 'mexericaEngine'>,
  deps = store,
): Promise<void> {
  const runtimeId = localRuntimeId({ userId, deviceId, provider: 'pi' })
  const pi = { userId, deviceId, runtimeId, carried: carriedPi(status, { provider: 'pi' }) }

  if (!status.agents.pi || !status.mexericaEngine?.profiles.length || returning.has(runtimeId))
    return
  returning.add(runtimeId)
  try {
    while (await outsideRequestReads(() => bringBack(pi, deps)))
      await new Promise((resolve) => setTimeout(resolve, deps.retryMs).unref())
  } finally {
    returning.delete(runtimeId)
  }
}
