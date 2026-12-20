import { config } from '@/config'
import { credentialSourceOf } from '@/lib/agent/db/credential-source'
import { agentConversations } from '@/lib/agent/db/shared'
import { listPendingUserMessages } from '@/lib/agent/pending-queue'
import { pendingKey } from '@/lib/agent/pending-messages'
import { agentRuns } from '@/lib/agent/run-admission'
import { activeRunKey } from '@/lib/agent/run-store/shared'
import { AppError } from '@/lib/errors'
import { withRedis } from '@/lib/redis'

import { refuseClosedEngine } from './engines'
import { markedAgain, voiceMarked, voiceOriginOf } from './origin'

/**
 * Settles whether a conversation is on a voice turn, once a turn's inputs are known: the message
 * that started it and what joined from the queue. Kept on the conversation itself, not on the
 * turn's context nor on a run, so it holds through a resumed turn, a run another replica adopted
 * and work the runtime goes on with by itself, with no time limit. A voice turn whose mark cannot
 * be written does not start.
 *
 * Only a request the owner typed in the signed-in app takes the marks away, and only once nothing
 * else runs in the conversation and no work from a live call waits in its queue, both known for
 * certain (a shared store that does not answer is not "nothing there"). A trigger, a Task's report
 * or a wakeup never does, and typing while what was said is still being worked on leaves it held.
 */
export async function settleVoiceTurn(
  turn: {
    sessionId: string
    userId: string
    streamId?: string
    typedByOwner: boolean
    /** The engine this turn really runs on. */
    engine?: string
    /** The turn takes up one that stopped: it starts no new request. */
    resumed?: boolean
    /** The turn starts a request that waited in the queue. */
    queued?: boolean
  },
  inputs: readonly { metadata?: unknown }[],
) {
  const said = inputs.flatMap((input) => voiceOriginOf(input.metadata) ?? [])
  const { sessionId } = turn

  // Before any mark is written: a turn that does not run leaves nothing behind.
  await refuseClosedEngine(
    turn,
    said.length > 0,
    !turn.resumed && !turn.queued && inputs.length === 1,
  )

  if (said.length > 0) {
    const voiceTurn = { proven: said.every((origin) => origin.proven) }
    const written = await agentConversations().updateOne({ sessionId }, markedAgain({ voiceTurn }))

    if (written.matchedCount !== 1)
      throw new AppError(409, 'voice_turn_unmarked', 'This request could not start; send it again')

    return true
  }
  const held = async () => voiceMarked(sessionId, (await credentialSourceOf(sessionId))?.sessionId)

  if (!turn.typedByOwner) return held()
  // Read before anything is checked: a mark written from here on has another count and stays.
  const doc = (await agentConversations().findOne(
    { sessionId },
    { projection: { voiceSeq: 1 } },
  )) as { voiceSeq?: number } | null
  const voiceSeq = doc?.voiceSeq ?? { $exists: false }

  if (await nothingElseHere(turn))
    await agentConversations().updateOne(
      { sessionId, voiceSeq },
      { $unset: { voiceTurn: '', voiceBorn: '' } },
    )

  return held()
}

/**
 * The inputs of the turn a resume takes up again: the last messages a person or another
 * conversation sent, whatever was stored after them. A resume starts no new request, but it goes on
 * with those, so one said in a live call makes the resumed turn a voice turn too, also when the
 * conversation's own mark is not there (a refusal whose closing entry could not be written).
 */
export function resumedInputs<M extends { role: string }>(messages: readonly M[]): M[] {
  let end = messages.length

  while (end > 0 && messages[end - 1]?.role !== 'user') end -= 1
  let start = end

  while (start > 0 && messages[start - 1]?.role === 'user') start -= 1

  return messages.slice(start, end)
}

type Turn = { sessionId: string; userId: string; streamId?: string }

/**
 * Whether it is known that nothing but this turn runs in the conversation and no work from a live
 * call waits in its queue. Known, not assumed: the store all replicas share is asked here, by
 * commands that always answer with a list, so one that did not answer (off line, timed out) is
 * told from one with nothing in it. Not answered is "not known", and the marks stay. Without that
 * store there is one process, and what it holds is all there is.
 */
export async function nothingElseHere(turn: Turn): Promise<boolean> {
  for (const run of agentRuns.values())
    if (run.sessionId === turn.sessionId && !run.done && run.streamId !== turn.streamId)
      return false
  const waiting = await listPendingUserMessages(turn.userId, turn.sessionId)

  if (waiting.some((message) => voiceOriginOf(message.metadata))) return false
  if (!config.redis.enabled) return true
  const [run, queue] = await Promise.all([
    withRedis((client) => client.hmget(activeRunKey(turn.userId, turn.sessionId), 'streamId')),
    withRedis((client) => client.lrange(pendingKey(turn.userId, turn.sessionId), 0, -1)),
  ])

  if (!Array.isArray(run) || !Array.isArray(queue)) return false
  const [streamId] = run

  return (!streamId || streamId === turn.streamId) && !queue.some(saidInQueue)
}

/** Whether a message as the shared queue keeps it carries the mark; one that cannot be read counts. */
function saidInQueue(raw: string) {
  try {
    return Boolean(voiceOriginOf((JSON.parse(raw) as { metadata?: unknown }).metadata))
  } catch {
    return true
  }
}
