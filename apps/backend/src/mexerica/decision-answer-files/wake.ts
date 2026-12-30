// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { getTeamMembership } from '@/lib/identity'

import { privateAnswerConversation } from './scope'

import type { AnswerAttachment } from './validate'
import type { AgentConversation } from '@/lib/agent/db/shared'
import type { PendingUserMessage } from '@/lib/agent/pending-messages'
import type { UIMessage } from 'ai'

/** Run after dequeue, when the current conversation and execution principal are known. */
export async function decisionAnswerMessage(
  message: PendingUserMessage,
  conversation: AgentConversation,
  actor: string,
): Promise<UIMessage> {
  const files = message.answerAttachments ?? []
  const included =
    files.length > 0 &&
    message.actorUserId === actor &&
    message.answerSessionId === conversation.sessionId &&
    !!conversation.teamId &&
    privateAnswerConversation(conversation, actor) &&
    Boolean(await getTeamMembership(actor, conversation.teamId))
  const instruction = included
    ? attachmentInstructions(files)
    : files.length > 0
      ? 'The files offered with this answer are no longer available to this conversation.'
      : ''
  const history =
    included && message.metadata?.answeredCard
      ? {
          ...message.metadata,
          answeredCard: {
            ...message.metadata.answeredCard,
            files: files.flatMap(({ index, part }) =>
              part.files.map(({ fileName }) => ({ index, groupId: part.groupId, fileName })),
            ),
          },
        }
      : message.metadata

  return {
    id: message.id,
    role: 'user',
    metadata: history,
    // The last line of the notice is for the Agent. Its Desktop view draws the answer entries above.
    parts: [
      {
        type: 'text',
        text: instruction ? `${message.renderedText} ${instruction}` : message.renderedText,
      },
    ],
  }
}

// The desktop sends references in their written order, then any unmarked attachments.
export function attachmentInstructions(files: readonly AnswerAttachment[]) {
  const numbers = new Map<number, number>()

  return files
    .map(({ index, part }) => {
      const number = (numbers.get(index) ?? 0) + 1

      numbers.set(index, number)

      return `Question ${String(index + 1)} attachment ${String(number)} is in transfer group ${part.groupId}. If the answer uses [Image #${String(number)}], it refers to this attachment. Pull it with the file-transfer skill.`
    })
    .join(' ')
}
