// Once its team no longer has Pi, an Agent that came from Mexerica Engine goes back to it by itself.
// One in a turn is left to finish first; one the engine cannot take, or would take to another AI,
// keeps answering on Pi.
import { agentConversations } from '@/lib/agent/db/shared'
import { localRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'
import { outsideRequestReads } from '@/mexerica/request-reads/reads'

import { piMoveOffer } from './pi-offer'
import { piOn } from './pi-switch'
import { switchEngine } from './switch'

import type { LocalRuntimeStatus } from '@/lib/agent/devices/local-runtime/protocol'

const RETRY_MS = 30_000
const store = { offer: piMoveOffer, move: switchEngine, retryMs: RETRY_MS }
const returning = new Set<string>()

/** The Agents on this computer's Pi, or with a topic still there, whose team no longer has it. */
async function stranded(userId: string, runtimeId: string) {
  const rows = await agentConversations()
    .find(
      {
        userId,
        runtimeId,
        agentRuntime: 'pi',
        mexericaPiMove: { $exists: true },
        archivedAt: { $exists: false },
      },
      { projection: { sessionId: 1, teamId: 1, botTopicOf: 1 } },
    )
    .toArray()
  const bots = new Map(
    rows.flatMap(({ teamId, sessionId, botTopicOf }) =>
      teamId && !piOn(teamId) ? [[botTopicOf ?? sessionId, teamId] as const] : [],
    ),
  )

  return [...bots].map(([sessionId, teamId]) => ({ sessionId, teamId, userId }))
}

/** Whether some Agent is only waiting for its turn to end. */
async function bringBack(userId: string, runtimeId: string, deps: typeof store) {
  let waiting = false

  for (const bot of await stranded(userId, runtimeId))
    try {
      const offer = await deps.offer(bot)

      if (offer?.to !== 'engine' || !offer.ready) continue
      const { fromRuntimeId, runtimeId: engine } = offer

      await deps.move({ ...bot, fromRuntimeId, runtimeId: engine, sameModel: true })
    } catch (error) {
      const code = error instanceof AppError ? error.code : undefined

      if (code === 'conversation_busy') waiting = true
      else if (code !== 'model_not_offered')
        logError('mexerica.pi_return.failed', error, { session_id: bot.sessionId }, 'warn')
    }

  return waiting
}

/** Runs with each report of a computer that has both engines, so whatever failed is tried again. */
export async function returnFromPi(
  userId: string,
  deviceId: string,
  { agents, mexericaEngine }: Pick<LocalRuntimeStatus, 'agents' | 'mexericaEngine'>,
  deps = store,
): Promise<void> {
  const runtimeId = localRuntimeId({ userId, deviceId, provider: 'pi' })

  if (!agents.pi || !mexericaEngine?.profiles.length || returning.has(runtimeId)) return
  returning.add(runtimeId)
  try {
    while (await outsideRequestReads(() => bringBack(userId, runtimeId, deps)))
      await new Promise((resolve) => setTimeout(resolve, deps.retryMs).unref())
  } finally {
    returning.delete(runtimeId)
  }
}
