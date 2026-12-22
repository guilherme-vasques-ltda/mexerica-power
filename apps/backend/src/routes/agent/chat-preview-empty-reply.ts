// MEP-1739: where a turn ends, a Task that worked and wrote no answer is settled.
import { endedWell } from '@/mexerica/trigger-good-run'
import { settleEmptyReply } from '@/mexerica/empty-reply/settle'

import { finishPreviewTurn } from './chat-preview-finish'

import type { ClaudeCodeAutonomousContext } from '@/lib/claude-code-preview/agent-chat-runtime'
import type { EmptyReply } from '@/mexerica/empty-reply/settle'
import type { UIMessage } from 'ai'

type Emit = (frame: Record<string, unknown>) => void
type FinishArgs = Parameters<typeof finishPreviewTurn>[0] & {
  orderedParts: UIMessage['parts']
  /** Set when the turn ran to its end and a person reads it. */
  answersPerson?: { actorUserId: string }
}

function tell({ notice }: EmptyReply, emit: Emit): UIMessage['parts'] {
  if (!notice) return []
  emit(notice)

  return [notice as unknown as UIMessage['parts'][number]]
}

/** Stores the turn, with the notice when there is one, then queues the turn that writes the answer. */
export async function finishAnsweredTurn({ answersPerson, ...args }: FinishArgs): Promise<void> {
  const { sessionId, userId: ownerUserId, orderedParts, steered } = args
  const empty = answersPerson
    ? await settleEmptyReply({ sessionId, ownerUserId, ...answersPerson }, [
        ...steered.flatMap((message) => (message.role === 'assistant' ? message.parts : [])),
        ...orderedParts,
      ])
    : {}

  await finishPreviewTurn({ ...args, orderedParts: [...orderedParts, ...tell(empty, args.emit)] })
  await empty.ask?.()
}

/** The same for a person's turn that a restart handed on. Adds the notice to `parts`. */
export async function settleHandedOnTurn(
  { context, emit }: { context: ClaudeCodeAutonomousContext; emit: Emit },
  parts: UIMessage['parts'],
  outcome: unknown,
): Promise<EmptyReply> {
  if (!endedWell(outcome)) return {}
  const empty = await settleEmptyReply(
    {
      sessionId: context.conversationId,
      ownerUserId: context.conversationOwnerUserId,
      actorUserId: context.userId,
    },
    parts,
  )

  parts.push(...tell(empty, emit))

  return empty
}
