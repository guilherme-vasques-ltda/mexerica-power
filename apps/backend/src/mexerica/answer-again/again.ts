// The computer or its agent can stop while an answer is being written. When the agent left proof that
// it had begun no tool (runtime/image/mexerica/pi-unstarted.mjs), the request is answered again by
// itself, once. Anything short of that proof is told to the person, who decides.
import { config } from '@/config'
import { channelIdOf } from '@/lib/agent/channel-wake'
import { takeUnstarted } from '@/lib/agent/lost-prompt'
import { requeueTurnQueue } from '@/lib/agent/session-released'
import { sessionsByConversation } from '@/lib/claude-code-preview/agent-chat-registry'
import { logError, logEvent } from '@/lib/observability'
import { continuesByItself, mayContinue } from '@/mexerica/limit-continuation/continue'
import { noteFor, REQUEST, timesCut } from '@/mexerica/limit-continuation/note'
import { pushTemplate, savedLanguage } from '@/mexerica/push-copy'

import { againId, isAgainNote, markAnswersAgain } from './marks'

import type { PendingUserMessage } from '@/lib/agent/pending-message-types'

const CRASHED =
  'You stopped before you finished the answer to the last request, because your computer or your own program closed. You had started no tool for it, so nothing was done. Please answer that request again, from the start.'

type Turn = {
  /** The conversation's owner, whose queue it is. */
  userId: string
  actorUserId: string
  teamId: string
  sessionId: string
  locale: string
}

/** What the turn is known to have done by the server: one that did anything is not answered again. */
export type Cut = {
  message: PendingUserMessage | undefined
  /** Messages it took besides that one. */
  others: number
  /** Tools it ran, or tried to. */
  tools: number
}

/**
 * How a turn ends when its agent is gone: in the runtime's words (openab-core/src/adapter.rs) or in
 * those of what runs Pi (runtime/image/process-death.mjs). Any other failure, as an AI that refused,
 * would only fail the same again, and Pi may have left its proof.
 */
const AGENT_GONE =
  /^(?:Internal error: )?(?:Agent process (?:exited unexpectedly|died)$|Pi (?:stopped unexpectedly \(|ran out of memory: ))/mu

/** What the person sent besides words does not go along, so they are asked instead. */
const hasFiles = (message: PendingUserMessage) =>
  Boolean(message.answerAttachments?.length) ||
  Boolean(message.chat?.message.parts.some((part) => part.type !== 'text'))

/** The message to answer again, when nothing the server knows speaks against it. */
function answerable({ message, others, tools }: Cut): PendingUserMessage | undefined {
  if (!config.mexericaAnswerAgain || !message || others || tools) return undefined
  if (isAgainNote(message.id) || timesCut(message.id) || hasFiles(message)) return undefined

  return mayContinue(message) ? message : undefined
}

/** The request goes to the head of the queue, in words the person sees as one line. */
async function ask(turn: Turn, cut: PendingUserMessage): Promise<boolean> {
  try {
    const language = (await savedLanguage(turn.actorUserId).catch(() => null)) ?? turn.locale

    await requeueTurnQueue(
      turn.userId,
      turn.sessionId,
      [],
      noteFor(
        { ...cut, actorUserId: cut.actorUserId ?? turn.actorUserId },
        againId(cut.id),
        (say) =>
          [
            pushTemplate(language, 'answerAgainAsk'),
            [CRASHED, say].filter(Boolean).join('\n'),
            `${REQUEST}${cut.renderedText}`,
          ].join('\n\n'),
      ),
    )
    logEvent('info', 'mexerica.answer_again.queued', { session_id: turn.sessionId })

    return true
  } catch (error) {
    logError('mexerica.answer_again.queue_failed', error, { session_id: turn.sessionId })

    return false
  }
}

/**
 * For a turn lost with its computer: asks for the answer again once the computer is back and gave
 * up the proof. Undefined when it never may. An agent's message and an outside app's were already
 * said to be uncertain to who sent them.
 */
export function askAgainLater(turn: Turn, cut: Cut): (() => Promise<boolean>) | undefined {
  const message = answerable(cut)

  if (!message) return undefined
  if (!message.chat && !channelIdOf(message) && /^(?:agent\.thread|mcp)$/u.test(message.source))
    return undefined

  return () => ask(turn, message)
}

/**
 * For a turn that failed with its computer still there, as when only the agent's program closed:
 * asks for the answer again and says so, in the person's language, under the cut reply.
 */
export async function answerAgain(
  turn: Turn & { turnKey: string; startedAt: Date },
  cut: Cut,
  error: unknown,
): Promise<string | undefined> {
  if (!(error instanceof Error) || !AGENT_GONE.test(error.message)) return undefined
  const message = answerable(cut)
  const session = sessionsByConversation.get(`${turn.teamId}:${turn.sessionId}`)

  if (!message || !session) return undefined
  const askAgain = () => ask(turn, message)
  const lost = { id: turn.turnKey, sentAt: turn.startedAt, askAgain }

  if (!(await takeUnstarted(session, turn.sessionId, lost)) || !(await askAgain())) return undefined
  markAnswersAgain(error)
  continuesByItself(error)
  const language = (await savedLanguage(turn.actorUserId).catch(() => null)) ?? turn.locale

  return pushTemplate(language, 'answerAgainNotice')
}
