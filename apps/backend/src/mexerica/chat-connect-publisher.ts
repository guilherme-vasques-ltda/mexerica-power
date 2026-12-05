import { reopenInputRequest } from '@/lib/agent/db/pending-decision'
import { systemSender } from '@/lib/agent/message-system-sender'
import { buildPendingUserMessage } from '@/lib/agent/pending-messages'
import { keepWaitingAnswer } from '@/lib/agent/waiting-answers'
import { turnFailureCause } from '@/lib/claude-code-preview/openab-acp-errors'
import { AppError } from '@/lib/errors'

import type { ChatAnswerDeps } from './chat-connect-answer'
import type { AgentConversation } from '@/lib/agent/db'
import type { InputRequest } from '@/lib/agent/db/pending-decision'
import type { DecisionAnswer } from '@/lib/agent/decision-channel-reply'

type Publish = ChatAnswerDeps['publish']

let publisher: Publish | null = null

/**
 * Set where decisions are answered, so a Mexerica Plugins card's verified answer goes through the
 * same answer as any other card without these routes importing it.
 */
export function setChatConnectPublisher(publish: Publish | null): void {
  publisher = publish
}

export function chatConnectPublisher(): Publish | null {
  return publisher
}

/**
 * A Mexerica Plugins card takes words only from the server, once it checked them; an older app
 * still answers it by picking one of its options.
 */
export function chatConnectAnswerRefused(
  request: { mexericaConnect?: unknown; options?: string[] },
  answer: DecisionAnswer,
  verified?: unknown,
): boolean {
  if (request.mexericaConnect === undefined || verified) return false
  const picked = answer.choices ?? []

  return (
    answer.text !== undefined ||
    answer.questions !== undefined ||
    picked.length !== 1 ||
    !request.options?.includes(picked[0]!)
  )
}

/**
 * Closes an answered question. A Mexerica Plugins card answered by the server is closed by its own
 * conclusion, together with what it grants; any other, as before. Refused once it is not open.
 */
export async function closeAnswer(
  args: {
    conversation: AgentConversation
    requestId: string
    answer: DecisionAnswer
    verifiedChatConnect?: () => Promise<DecisionAnswer | null>
  },
  resolve: (sessionId: string, userId: string, id: string) => Promise<boolean>,
): Promise<DecisionAnswer> {
  const { sessionId, userId } = args.conversation
  const answer = args.verifiedChatConnect
    ? await args.verifiedChatConnect()
    : (await resolve(sessionId, userId, args.requestId)) && args.answer

  if (!answer)
    throw new AppError(409, 'decision_already_answered', 'This question is no longer open')

  return answer
}

/**
 * A Mexerica Plugins card whose bot cannot be woken never opens again: its answer waits for the
 * bot's next turn instead, so a concluded card takes no other answer. Any other question reopens.
 */
export async function keptForNextTurn(
  conversation: AgentConversation,
  request: InputRequest,
  notice: string,
  error: unknown,
): Promise<{ run: Promise<undefined> } | null> {
  if ((request as { mexericaConnect?: unknown }).mexericaConnect === undefined) {
    await reopenInputRequest(conversation.sessionId, conversation.userId, request)

    return null
  }
  const cause = turnFailureCause(error)
  const message = buildPendingUserMessage({
    renderedText: notice,
    source: 'agent.resource',
    metadata: systemSender('nuphos:decision', 'Nuphos'),
  })

  await keepWaitingAnswer(
    conversation.sessionId,
    { ...message, answers: request },
    cause === 'other' ? 'offline' : cause,
  )

  return { run: Promise.resolve(undefined) }
}
