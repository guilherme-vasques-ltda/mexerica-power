import { executeConversationTurn, startConversationTurn } from '@/lib/agent/conversation-turn'
import { AppError } from '@/lib/errors'

import { holdAsVoiceBorn, passVoiceMark, voiceOriginOf } from './origin'

/**
 * Starts the turn for work one conversation hands to another, as `startConversationTurn` does, with
 * the voice mark passed on first: when its sender is on a turn started from a live call, the
 * conversation that receives it is marked and so is the message, before anything is claimed, queued
 * or run. A delivery whose sender cannot be told, or whose mark cannot be read or written, does not
 * start.
 */
export async function startHeldTurn(...args: Parameters<typeof startConversationTurn>) {
  return startConversationTurn(...(await held(args)))
}

/** The same for a delivery that is waited for to its end: a Task's report to the conversation above it. */
export async function executeHeldTurn(...args: Parameters<typeof executeConversationTurn>) {
  await executeConversationTurn(...(await held(args)))
}

async function held<T extends Parameters<typeof startConversationTurn>>(args: T): Promise<T> {
  const [data, target, text, source, metadata] = args
  const from = metadata.sourceSessionId

  if (!from) throw new AppError(409, 'voice_turn_unmarked', 'This request could not start')
  const to = { sessionId: data.targetSessionId }

  // Marked when it was recorded (a Task's report): held whatever its sender is by now.
  if (voiceOriginOf(metadata)) {
    await holdAsVoiceBorn(to.sessionId)

    return args
  }
  const { voice } = await passVoiceMark({ source: { sessionId: from }, target: to })

  return [data, target, text, source, { ...metadata, ...voice }] as T
}
