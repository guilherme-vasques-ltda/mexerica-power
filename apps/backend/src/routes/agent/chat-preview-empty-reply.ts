// MEP-1739: where a turn ends, a Task that worked and wrote no answer is settled. A reply the model
// cut at its length limit says so there too (MEP-1781).
import { cutReplyNotice, handedOnCut, withoutCutLine } from '@/mexerica/cut-reply/cut'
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
  /** Set when the model cut the reply: the person whose language the notice is in. */
  cutFor?: string
}

async function tellCut(
  parts: UIMessage['parts'],
  ...[streamId, actorUserId, locale, emit]: [string, string, string, Emit]
): Promise<UIMessage['parts']> {
  const notice = await cutReplyNotice(streamId, actorUserId, locale)

  emit(notice)

  return [...withoutCutLine(parts), notice as unknown as UIMessage['parts'][number]]
}

function tell({ notice }: EmptyReply, emit: Emit): UIMessage['parts'] {
  if (!notice) return []
  emit(notice)

  return [notice as unknown as UIMessage['parts'][number]]
}

/** Stores the turn, with the notice when there is one, then queues the turn that writes the answer. */
export async function finishAnsweredTurn({
  answersPerson,
  cutFor,
  ...args
}: FinishArgs): Promise<void> {
  const { sessionId, userId: ownerUserId, orderedParts, steered } = args

  if (cutFor) {
    const { run, locale, emit } = args

    await finishPreviewTurn({
      ...args,
      orderedParts: await tellCut(orderedParts, run.streamId, cutFor, locale, emit),
    })

    return
  }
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
  {
    context,
    emit,
    messageId: streamId,
  }: { context: ClaudeCodeAutonomousContext; emit: Emit; messageId: string },
  parts: UIMessage['parts'],
  outcome: unknown,
): Promise<EmptyReply> {
  if (handedOnCut(parts, outcome)) {
    const { userId, locale } = context
    const told = await tellCut(parts, streamId, userId, locale, emit)

    parts.splice(0, parts.length, ...told)

    return {}
  }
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
