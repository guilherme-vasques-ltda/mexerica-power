// Stops what a person has running: turns in their own conversations, and turns they started in
// someone else's, on every replica.
import { getConversationBySessionId } from '@/lib/agent/db'
import { agentRuns } from '@/lib/agent/run-admission'
import { getActiveAgentRunForSession } from '@/lib/agent/run-store'
import { ACTIVE_RUNS_KEY } from '@/lib/agent/run-store/shared'
import { logError } from '@/lib/observability'
import { redisEnabled, withRedis } from '@/lib/redis'

type OpenTurn = { ownerId: string; sessionId: string }

const keyOf = ({ ownerId, sessionId }: OpenTurn) => `${ownerId}:${sessionId}`

async function sharedTurnsOf(userId: string): Promise<OpenTurn[]> {
  if (!redisEnabled()) return []
  const members = (await withRedis((c) => c.smembers(ACTIVE_RUNS_KEY))) ?? []
  const turns: OpenTurn[] = []

  for (const member of members) {
    const [ownerId = '', ...rest] = member.split(':')
    const turn = { ownerId, sessionId: rest.join(':') }
    const mine =
      ownerId === userId ||
      (await getActiveAgentRunForSession(ownerId, turn.sessionId))?.actorUserId === userId

    if (mine) turns.push(turn)
  }

  return turns
}

export async function stopTurnsOf(userId: string): Promise<number> {
  // Lazy, so blocking an account does not pull in the route graph.
  const { stopConversationTurn } = await import('@/routes/agent/run-cancel')
  const open = new Map<string, OpenTurn>()

  for (const run of agentRuns.values()) {
    if (run.done || (run.userId !== userId && run.trace?.userId !== userId)) continue
    const turn = { ownerId: run.userId, sessionId: run.sessionId }

    // At once, whatever the shared store or the computer answers below.
    run.abortController.abort()
    open.set(keyOf(turn), turn)
  }
  for (const turn of await sharedTurnsOf(userId)) open.set(keyOf(turn), turn)
  await Promise.all(
    [...open.values()].map(async ({ sessionId }) => {
      try {
        const conversation = await getConversationBySessionId(sessionId)

        if (conversation) await stopConversationTurn(conversation, { human: false })
      } catch (error) {
        logError('account.block.stop_turn_failed', error, { session_id: sessionId })
      }
    }),
  )

  return open.size
}
